import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

/**
 * Sending the sign-in email. One small function, three transports, chosen from the
 * environment:
 *
 *  - Resend (https://resend.com) when RESEND_API_KEY and MAIL_FROM are set. A plain HTTPS
 *    call, so there is no SMTP library to install and it works on serverless hosts.
 *  - A folder of .json files when MAIL_OUTBOX_DIR is set. For tests only: the browser
 *    tests read the sign-in link from there.
 *  - The server log, outside production only, so local development needs no account.
 *
 * In production with none of these set, nothing is sent and sign-in by email is reported
 * as not set up. The link itself is never logged in production.
 */

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type MailResult = { sent: true } | { sent: false; reason: string };

type Transport = "resend" | "outbox" | "console";

function transport(): Transport | null {
  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) return "resend";
  if (process.env.MAIL_OUTBOX_DIR) return "outbox";
  return process.env.NODE_ENV === "production" ? null : "console";
}

/** Can this deployment send the sign-in email at all? */
export function mailConfigured(): boolean {
  return transport() !== null;
}

export async function sendMail(mail: Mail): Promise<MailResult> {
  switch (transport()) {
    case "resend": {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            from: process.env.MAIL_FROM,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        return res.ok ? { sent: true } : { sent: false, reason: `resend answered ${res.status}` };
      } catch (e) {
        return { sent: false, reason: `resend request failed: ${(e as Error).name}` };
      }
    }
    case "outbox": {
      const dir = path.resolve(process.env.MAIL_OUTBOX_DIR!);
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${randomBytes(4).toString("hex")}.json`);
      // Write, then rename: a reader polling the folder never sees a half-written message.
      await writeFile(`${file}.tmp`, JSON.stringify(mail, null, 2), "utf8");
      await rename(`${file}.tmp`, file);
      return { sent: true };
    }
    case "console": {
      console.log(`[mail:dev] to ${mail.to}\n${mail.subject}\n${mail.text}`);
      return { sent: true };
    }
    default:
      return { sent: false, reason: "no mail transport configured" };
  }
}

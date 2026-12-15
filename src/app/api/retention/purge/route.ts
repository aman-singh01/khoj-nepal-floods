import { timingSafeEqual } from "node:crypto";
import { tokenValid, isModerator } from "@/lib/moderation-auth";
import { purgeExpired } from "@/lib/retention";

export const dynamic = "force-dynamic";

function secretMatches(header: string | null | undefined, secret: string | undefined): boolean {
  if (!header || !secret) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function authorised(req: Request): Promise<boolean> {
  const header =
    req.headers.get("x-khoj-token") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (tokenValid(header)) return true;
  if (secretMatches(header, process.env.CRON_SECRET)) return true; // Vercel Cron
  return isModerator();
}

/** Delete expired records. Moderator or cron only; POST only, so a stray GET cannot delete. */
export async function POST(req: Request) {
  if (!(await authorised(req))) {
    return Response.json({ error: "unauthorised" }, { status: 403 });
  }
  return Response.json(await purgeExpired());
}

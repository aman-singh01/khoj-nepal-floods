import type { Metadata } from "next";
import Link from "next/link";
import { peekLoginLink } from "@/lib/moderators";
import { ConfirmSignIn } from "@/components/ConfirmSignIn";
import { Callout } from "@/components/Callout";

export const dynamic = "force-dynamic";
// The link carries the one-time token: keep it out of any Referer header.
export const metadata: Metadata = {
  title: "Confirm sign-in",
  robots: { index: false },
  referrer: "no-referrer",
};

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  // Looking is not using: the link is only used up when the person confirms below.
  const valid = value !== "" && (await peekLoginLink(value));

  return (
    <div className="max-w-lg space-y-4">
      <h1 className="font-display text-2xl font-semibold">Confirm sign-in</h1>
      {valid ? (
        <>
          <p className="text-sm text-muted">
            You asked to sign in to Khoj moderation. Confirm to continue; if you did
            not ask for this, close the page.
          </p>
          <ConfirmSignIn token={value} />
        </>
      ) : (
        <Callout tone="warn" title="This link does not work">
          It has expired, was already used, or is not complete.{" "}
          <Link href="/moderation" className="underline underline-offset-2">
            Ask for a new one
          </Link>
          .
        </Callout>
      )}
    </div>
  );
}

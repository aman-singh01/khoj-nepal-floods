# 0008 — Moderator accounts: invite-only emailed links, built in, with an audit log

**Status:** Accepted (replaces the single shared moderator token for the web interface)

## Context

Moderation was protected by one shared secret, `MODERATION_TOKEN`, and the session cookie held that secret itself. So there was no way to tell moderators apart, no record of who hid or published what, and no way to remove one person without changing the secret for everyone. [`SECURITY.md`](../../SECURITY.md) listed this as a known gap, and [`INTEGRATIONS.md`](../INTEGRATIONS.md) said to replace the token before giving the import capability to anyone. Moderators are volunteers with unknown tooling, and the people who hold this power see contact details of families looking for relatives.

## Decision

1. **Accounts, invite-only.** A `moderators` table with two roles. A *moderator* works the queue. An *administrator* also invites people, changes roles and deactivates accounts. Nobody can sign up; an administrator invites an address. The last active administrator cannot be deactivated or demoted.
2. **Sign-in by an emailed one-time link.** No passwords to store, reset or leak. The link carries 256 random bits, is valid for 15 minutes and works once. Only its SHA-256 hash is stored. Opening the link shows a confirm page; the click consumes it with a single `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING`, so two requests cannot both succeed, and a mail scanner that opens the link in advance uses up nothing.
3. **Same answer for every address.** The form says "if that address belongs to a moderator, a link is on its way" whether or not it does, and the email is sent after the response so timing does not differ. Limits: 3 links per moderator and 10 per requester in 10 minutes.
4. **Sessions on the server.** A random 256-bit token in an `httpOnly`, `sameSite=lax` cookie (`Secure` when the site is served over https); the database stores its hash. Valid 8 hours, looked up on every request, so deactivating an account ends its sessions at once.
5. **Audit log.** Every queue action, sign-in, sign-out and team change is recorded with who did it. A failed attempt with the shared token is recorded against a salted hash of the address.
6. **The shared token is retired, not removed.** It keeps working as a header for the machine endpoints (feed refresh, import, purge). In the web interface it is offered only until an administrator has signed in with an account, or when `ALLOW_TOKEN_LOGIN=1` is set on purpose, as a break-glass way back in. A break-glass session is bound to the token's value and ends as soon as the token is changed or unset, or an administrator has signed in with an account, so rotating the token after a leak does not leave sessions open for hours. It is limited to 10 wrong guesses per address in 10 minutes.
7. **Email.** Resend over HTTPS when `RESEND_API_KEY` and `MAIL_FROM` are set; a folder of files for tests (`MAIL_OUTBOX_DIR`); the server log in development only. In production with none of these, email sign-in reports that it is not set up and the link is never logged. The link is built from `NEXT_PUBLIC_SITE_URL`, never from the request's `Host` header.
8. **Bootstrap.** Addresses in `ADMIN_EMAILS` become administrators the first time they ask for a link. A deactivated administrator stays deactivated.

## Alternatives considered

- **Keep the token, give each person their own.** Still a secret in a cookie and still hard to attribute or revoke cleanly.
- **Passwords.** Need hashing, reset flows and breach handling for a handful of volunteers; the emailed link needs none of that.
- **Google or GitHub sign-in.** Needs an app registration and assumes volunteers have that account. Could be added later next to the emailed link.
- **An authentication framework (Auth.js and similar).** Would bring a dependency, an adapter schema to keep in step with the hand-written, idempotent DDL ([0002](0002-dual-database-driver.md)), and a configuration surface, for one flow with a handful of invited users. The cost of not using one is below.

## Consequences

- Every moderation action is attributable, and one person can be removed without rotating anything.
- **We now own security-sensitive code.** It is one small module (`src/lib/moderators.ts`) with a unit test for each property above, including a test that the link cannot be used twice by simultaneous requests (checked by deliberately removing the condition and watching it fail), and an end-to-end test of the real flow in a browser. It has not had an independent security review.
- Sign-in is exactly as strong as the moderator's mailbox. There is no second factor of our own; an administrator should have mailbox two-factor on.
- A new operational dependency: an email provider. Resend's free sender address can only mail the account owner until a domain is verified, enough for the first administrator. If email is down, `ALLOW_TOKEN_LOGIN=1` is the way in.
- The link travels in a query string, so it can appear in the host's request logs. It is short-lived, single-use and needs a confirm click; anyone who can read those logs is already trusted with the database.
- One extra database read per moderation request. Fine at this scale.
- The machine endpoints still take a shared secret. Prefer `CRON_SECRET` for schedulers, and do not hand `MODERATION_TOKEN` to a partner you could not revoke. Per-partner API keys are not built.
- Not covered: two-factor of our own, device or address binding of sessions, a list of a person's open sessions, an alert when someone signs in, a retention period for the audit log.

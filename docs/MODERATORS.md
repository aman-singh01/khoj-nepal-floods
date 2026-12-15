# Moderator accounts

Moderators and administrators sign in at `/moderation` with an emailed one-time link. Why it is built this way, and what it does not cover: [ADR-0008](decisions/0008-moderator-accounts.md).

| Role | Can |
| --- | --- |
| Moderator | Work the queue: publish or hide held records and updates, resolve abuse reports, pin or hide news items. |
| Administrator | Everything a moderator can, plus `/moderation/team`: invite people, change roles, deactivate or reactivate accounts, and read the activity log. |

## Setting it up on a deployed site

1. **A way to send email.** Create an account at [resend.com](https://resend.com), make an API key, and set:
   - `RESEND_API_KEY` — the key.
   - `MAIL_FROM` — the sender, for example `Khoj <onboarding@resend.dev>`. Resend's free `onboarding@resend.dev` can only mail the address that owns the Resend account, which is enough for the first administrator. To mail other people, verify a domain in Resend and use an address on it.
2. **The first administrator.** Set `ADMIN_EMAILS` to your address (several, comma-separated, are fine). The first time that address asks for a link it becomes an administrator.
3. **The public address.** `NEXT_PUBLIC_SITE_URL` must be the real `https://` address of the site: the link in the email is built from it, and the session cookie is marked `Secure` when it starts with `https://`.
4. Redeploy. The new tables are created by the normal `npm run db:migrate` that runs in the build.
5. Open `/moderation`, enter your address, open the link in the email, and press **Sign in to moderation**.
6. Open **Team and activity** and invite the others. Inviting sends nothing; they ask for their own link at `/moderation`.

Until an administrator has signed in with an account, the sign-in page also offers the shared `MODERATION_TOKEN` (under "No account yet?"). After that it disappears, and any session opened with it ends. Changing `MODERATION_TOKEN` also ends sessions opened with the old value. If you ever lock yourself out (every administrator deactivated, or email not working), set `ALLOW_TOKEN_LOGIN=1` and redeploy to bring it back, sign in with the token, fix the team, then remove the variable.

Schedulers and partners that call the machine endpoints (`/api/updates/refresh`, `/api/feeds/refresh`, `/api/pfif/import`, `/api/retention/purge`) still send a secret in a header. Use `CRON_SECRET` for schedulers. If nothing needs `MODERATION_TOKEN` any more, unset it.

## Local development

Nothing to set up. Without a mail provider, in development the server prints the sign-in email, including the link, in the terminal where `npm run dev` runs. Put your address in `ADMIN_EMAILS` in `.env.local` to become an administrator, or use the shared token (`dev-moderator-token`) until an administrator has signed in.

## What it does and does not do

- A link works once, for 15 minutes. Requesting more than 3 in 10 minutes for the same address quietly sends nothing.
- A session lasts 8 hours. Deactivating an account ends its sessions at once.
- The form answers every address the same way, so it cannot be used to find out who is a moderator.
- The activity log (administrators only) shows sign-ins, queue actions, team changes and failed shared-token attempts.
- No second factor of its own: protect the moderators' mailboxes. No alert on sign-in.

## Settings

| Variable | Purpose |
| --- | --- |
| `ADMIN_EMAILS` | Addresses that become administrators on first request for a link. |
| `RESEND_API_KEY`, `MAIL_FROM` | Send the sign-in email through Resend. Both are needed. |
| `NEXT_PUBLIC_SITE_URL` | Public address the link and cookie settings are built from. |
| `MODERATION_TOKEN` | Shared secret: header for machine endpoints; web sign-in only until the first administrator signs in. |
| `ALLOW_TOKEN_LOGIN` | `1` keeps the shared token usable in the web sign-in page. Break-glass only. |
| `MAIL_OUTBOX_DIR` | Tests only: write emails to files in this folder instead of sending them. |

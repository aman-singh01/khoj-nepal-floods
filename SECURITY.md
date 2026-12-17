# Security and privacy

Khoj holds information about people who may be missing and about the families looking for them. This page says what is held, what protects it, what does not yet, and what an operator must do before running it. It describes the code in this repository; where something is not enforced it says so.

## Reporting a problem

Please do not post a vulnerability in a public issue. Use the repository's **Security** tab, then **Report a vulnerability**. If that option is not shown, open an issue that asks for a private channel and contains no details.

## What is stored

| Data | Where | Public? |
|---|---|---|
| Name, aliases, age, sex, nationality, home and last-seen place, last-seen date, description, status, photo link | `persons` | Yes, once published |
| Submitter's name and relationship | `persons`, `notes` | Name and relation are shown on the record; see the form text |
| Submitter's email and phone | `persons`, `notes` | **No.** Omitted from every public response (covered by a test and an end-to-end test) |
| Edit token (lets the submitter change or remove their own record) | `persons`, and a cookie | No |
| Hash of the submitter's IP address | all submit tables | No. Raw addresses are never stored |
| Moderators: email, role, last sign-in; hashes of sign-in links and sessions; an audit log of moderation actions | `moderators`, `moderator_login_tokens`, `moderator_sessions`, `moderation_actions` | No. Only administrators see the team and log pages. Link and session tokens are never stored, only their hashes |
| Photos | Vercel Blob (production) or `public/uploads` (local only) | Yes, by URL |

## What protects it

- **No raw IP addresses.** IPs are hashed with a salt (SHA-256, truncated) and used only for rate limiting and spotting abuse.
- **Contact details stay private.** They are not part of the public record type. Imported feed text has phone numbers, emails, ID numbers and birth dates scrubbed before it is stored.
- **Payment demands are held, not published.** Text that looks like a ransom or release fee ("Western Union", crypto, gift cards, "send money" and similar), or that has a phone number or email in the free text, goes to the moderation queue. A person decides. This is a coarse filter, not a judgement.
- **Bots and floods.** A hidden honeypot field, and per-IP-hash limits counted from rows already created: 6 records, 20 notes, 15 reports and 10 messages per 10 minutes.
- **Moderation accounts.** Moderators are invited by an administrator and sign in with an emailed one-time link (256 random bits, 15 minutes, single use, stored only as a hash; the link opens a confirm page so a mail scanner cannot use it up). Sessions are random tokens in an `httpOnly`, `sameSite=lax` cookie (`Secure` over https), stored as a hash, valid 8 hours, and ended at once when an account is deactivated. The sign-in form answers every address the same way and limits links per address and per requester. Every queue action and team change is written to an audit log with who did it; the last active administrator cannot be removed. Design and trade-offs: [ADR-0008](docs/decisions/0008-moderator-accounts.md); setup: [`docs/MODERATORS.md`](docs/MODERATORS.md).
- **The shared token.** `MODERATION_TOKEN` is compared in constant time and still authorizes the machine endpoints (feed refresh, import, retention purge) through a header, as does the cron secret. In the web interface it can sign in only until an administrator has signed in with an account (or when `ALLOW_TOKEN_LOGIN=1` is set deliberately), with wrong guesses limited per address. A session opened with it ends when the token is changed or unset, or when an administrator signs in, so rotating the token after a leak takes effect at once. Next.js Server Actions compare the request's Origin with the host.
- **Photos.** Up to 6 MB; JPEG, PNG or WebP only, decided from the file's first bytes, not from the type the browser claims. Metadata is removed before the file is stored: JPEG loses EXIF (GPS position, camera, owner), XMP, IPTC and comments, and keeps only the orientation so phone photos are not shown sideways; PNG loses text, EXIF and time chunks; WebP loses EXIF and XMP. The picture itself is not re-encoded. A file that cannot be parsed is refused, not stored as is.
- **Response headers.** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (no camera, microphone, geolocation, payment) and a Content-Security-Policy set per request in `src/middleware.ts`. Scripts run only with that request's random nonce (`'strict-dynamic'`), with no `'unsafe-inline'` or `'unsafe-eval'` in production, so injected markup such as `<img onerror=...>` cannot run code. The policy also blocks framing, `<object>`, foreign form targets and a changed `<base>`, and limits network calls to the same origin. A browser test checks every main page for violations and checks that an injected inline handler is refused.
- **Visit counting.** The live site (production only) counts page views with Vercel Web Analytics, which does not use cookies. Before an event is sent, `src/lib/analytics-url.ts` removes query strings and fragments (search terms, filters), replaces `/persons/<id>` with `/persons/[id]`, and drops moderator pages entirely, so the count cannot show whose record was viewed or what was searched for. The script is served from this site, so the Content-Security-Policy is unchanged. What is counted is stated on the About page.
- **Safe defaults in production.** If `MODERATION_TOKEN` is not set, the shared token is off (the development default only exists outside production). With no mail provider configured, email sign-in reports that it is not set up, and the link is never written to a production log. If `IP_HASH_SALT` is not set, a random per-process salt is used instead of the published one.
- **Checked by tests.** Unit tests for screening, validation and the production defaults; end-to-end tests (`npm run test:e2e`) for adding a record, search, hidden contact details, held payment demands, moderator sign-in by emailed link (including that a link works only once, that a deactivated moderator is signed out and cannot get a new link, and that a moderator cannot open the team page), refused anonymous calls, security headers, and an axe accessibility scan of six pages. Unit tests cover the account logic: hashed tokens, single use under simultaneous requests, expiry, rate limits and the last-administrator rule.

## What is not covered yet

- **The script policy has limits.** `'strict-dynamic'` trusts scripts created by an already-trusted script, so it stops injected markup but not a flaw in our own or Next.js's code. Styles still allow `'unsafe-inline'` (Next.js and fonts need it); style injection cannot run code but can restyle a page. Images may come from any https address (photos live in object storage whose address is configured at deploy time). Every page is now rendered per request instead of prerendered, because a prerendered page cannot carry a per-request nonce. Not tested in Safari or Firefox.
- **Photo metadata removal is a parser I wrote, tested on synthetic files and one generated JPEG, not on a collection of real phone photos.** Unusual files (for example a JPEG with metadata after the image data, or PNG/WebP orientation tags) may keep or lose more than intended. PNG and WebP orientation is dropped. The picture's content can still identify a place or person; that is for moderators to judge.
- **Retention is not enforced by default.** Records get an `expires_at` (180 days unless `RECORD_TTL_DAYS` says otherwise) and it appears in the PFIF export, but nothing deletes expired records unless the operator schedules `POST /api/retention/purge` (moderator token or cron secret). It is off by default because deleting a missing person's record is a policy decision. It deletes records, notes and reports, not photos in Blob storage.
- **Rate limiting is basic.** It counts created rows per IP hash and takes the client address from `X-Forwarded-For`, which a client can forge unless the platform overwrites it (Vercel does). Behind heavy load, move it to Redis or Upstash.
- **Moderator sign-in has no second factor of its own.** It is as strong as the moderator's mailbox. There is no alert on sign-in, no list of a person's open sessions, no retention period for the audit log, and the account code has not had an independent security review.
- **Machine endpoints still use a shared secret.** `MODERATION_TOKEN` or `CRON_SECRET` in a header authorizes feed refresh, import and purge, so do not give it to a partner you could not revoke. Per-partner keys are not built.
- **Public photos by URL.** Anyone with a photo's URL can fetch it, including after a record is hidden.
- **Children.** The form tells people to let a guardian or responder create records about a child; the software does not check.
- **Not measured:** load, concurrent users, a penetration test. None has been done.

## Before you deploy

1. Set `IP_HASH_SALT` to a long random value and `CRON_SECRET` if you use cron. Set `MODERATION_TOKEN` to another long random value only if something needs it (see 2).
2. Set up moderator accounts ([`docs/MODERATORS.md`](docs/MODERATORS.md)): `ADMIN_EMAILS`, a mail provider (`RESEND_API_KEY`, `MAIL_FROM`) and the real `https://` `NEXT_PUBLIC_SITE_URL`. Sign in with your own address, invite the others, and check that the shared-token box no longer appears on `/moderation`. Unset `MODERATION_TOKEN` if no scheduler or partner uses it.
3. Confirm that signing in at `/moderation` with `dev-moderator-token` is refused.
4. Decide how long to keep records, set `RECORD_TTL_DAYS`, and either schedule the purge or document that you purge by hand.
5. Use Vercel Blob (or other object storage) for photos, never the local `public/uploads` folder.
6. Run the database with backups and restricted access; this application has no field-level encryption.

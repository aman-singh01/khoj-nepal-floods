# Khoj: Missing-Persons Finder for the Nepal Floods

[![Live](https://img.shields.io/badge/live-khoj--nepal--floods.vercel.app-2dd4bf)](https://khoj-nepal-floods.vercel.app)
[![CI](https://github.com/aman-singh01/khoj-nepal-floods/actions/workflows/ci.yml/badge.svg)](https://github.com/aman-singh01/khoj-nepal-floods/actions/workflows/ci.yml)
![Next.js 15](https://img.shields.io/badge/Next.js-15-black)
![Tests](https://img.shields.io/badge/tests-174%20unit%20%2B%2040%20e2e-2dd4bf)
![License](https://img.shields.io/badge/license-MIT-blue)

Khoj (Nepali for "search") helps families find people separated by the August 2026 Bhotekoshi-Trishuli glacial flood. Users can report a missing person, post a sighting or status update, and search records by name in any spelling. It also lists official helplines and live news for the event, and exchanges records with other registries using the PFIF standard.

**Live:** https://khoj-nepal-floods.vercel.app

> **Note:** This is a portfolio project based on a real event, not an official service. For formal tracing, use the [ICRC Restoring Family Links](https://familylinks.icrc.org/) network and the Nepal Red Cross Society. Records in the screenshots are imported from a peer registry and marked unverified.

![Home page](docs/screenshots/home.png)

## Contents

- [Why it exists](#why-it-exists)
- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Design decisions](#design-decisions)
- [Tech stack](#tech-stack)
- [Running locally](#running-locally)
- [Scripts](#scripts)
- [Deployment](#deployment)
- [Roadmap](#roadmap)

## Why it exists

After a cross-border disaster, information about missing people is spread across government portals, Red Cross tracing, news reports and volunteer boards. None of them is complete, and boards that don't share data help fewer families. Khoj is built to share records with other registries while protecting the personal data of the people involved.

## Features

| Area | Details |
| --- | --- |
| Records | Two record types, "I'm looking for someone" and "I have information about someone", modelled on Google Person Finder. Status updates change the person's headline status and add to a sighting timeline. |
| Fuzzy search | Handles typos and transliteration, so "arati shresta" finds "Aarati Shrestha". Candidates come from SQL and are ranked in the app (spelling-variant folding, word-by-word matching), so no Postgres extension is needed. Measured on synthetic names: [how well it works and where it fails](docs/MATCHING_EVAL.md), and the [case study](docs/CASE_STUDY.md) ([ADR-0004](docs/decisions/0004-in-app-fuzzy-name-matching.md), [ADR-0007](docs/decisions/0007-measured-name-matching.md)). |
| Privacy | Submitter phone and email are never public or exported; contact goes through a moderator. IPs are stored as salted hashes. Imported text is scrubbed of phone numbers, emails, ID numbers and dates of birth. |
| Anti-abuse | Per-IP rate limits, a honeypot field, automatic hold for records mentioning money, a report button, and auto-hold after repeated reports. |
| Live updates | Pages poll a small `/api/live/*` version endpoint and re-render on change ([ADR-0003](docs/decisions/0003-polling-not-websockets.md)). |
| Official help | `/official` and a per-record panel filtered by nationality (Nepal, India, US). Helplines were checked against official sources and each shows the date it was verified. |
| News | `/updates` collects Google News and UN News RSS, removes duplicates, tags each item and links to the source. Moderators can pin or hide items. |
| PFIF exchange | `GET /api/pfif` exports Khoj records as [PFIF 1.4](https://zesty.ca/pfif/1.4/) with `?since=` deltas. `POST /api/pfif/import` accepts PFIF, CSV or JSON. Imported records keep their source and verification status and are never re-exported ([ADR-0001](docs/decisions/0001-pfif-as-interchange-format.md), [ADR-0005](docs/decisions/0005-importing-community-data-as-unverified.md)). |
| Feed reconciliation | If an imported record disappears from its source, it gets a grace period, is held for a moderator after 24 hours, and is restored if it comes back. A truncated or failed feed is skipped so it can't wipe records ([ADR-0006](docs/decisions/0006-feed-reconciliation.md)). |
| Moderation | `/moderation` queue for invited moderators to publish or hide records, resolve reports, manage news and review records that left a feed. Sign-in is an emailed one-time link; there are moderator and administrator roles, and an audit log of who did what ([setup](docs/MODERATORS.md), [ADR-0008](docs/decisions/0008-moderator-accounts.md)). |
| Retention | Records expire after 180 days by default and can be deleted from the device that created them. |
| Accessibility | Labelled controls, visible focus, reduced-motion support, light and dark themes, and search that works without JavaScript. |

## Screenshots

| Search | Record page |
| --- | --- |
| [![Search](docs/screenshots/search.png)](docs/screenshots/search.png) | [![Record](docs/screenshots/record.png)](docs/screenshots/record.png) |

| Official helplines | Live news |
| --- | --- |
| [![Official](docs/screenshots/official.png)](docs/screenshots/official.png) | [![Updates](docs/screenshots/updates.png)](docs/screenshots/updates.png) |

| Moderation queue | Home (dark) |
| --- | --- |
| [![Moderation](docs/screenshots/moderation.png)](docs/screenshots/moderation.png) | [![Home dark](docs/screenshots/home-dark.png)](docs/screenshots/home-dark.png) |

Screenshots can be regenerated with `npm run shots` while the app is running. The name-matching measurement is reproduced with `npm run eval:matching` (about 20 minutes).

## Architecture

```mermaid
flowchart TD
  subgraph Browser
    RSC["Server Components"]
    LR["LiveRefresh<br/>polls /api/live/*"]
  end

  subgraph "Next.js 15 (App Router)"
    RSC --> REPO
    SA["Server Actions<br/>report, note, report-abuse, moderate"] --> REPO
    API["Route handlers<br/>/api/pfif, /api/pfif/import<br/>/api/updates, /api/feeds/refresh<br/>/api/live/*"] --> REPO
    REPO["repo.ts (data layer)<br/>strips private fields"]
  end

  REPO --> DB[("Postgres<br/>postgres.js in prod, PGlite in dev/test")]

  subgraph "Scheduled jobs"
    FEEDS["Feeds pipeline<br/>fetch, parse, scrub, upsert, reconcile"]
    NEWS["News pipeline<br/>RSS/Atom, dedupe, store"]
  end
  EXT1["flood.sodhera.com export"] --> FEEDS --> REPO
  EXT2["Google News, UN News RSS"] --> NEWS --> REPO

  REPO --> PFIFOUT["GET /api/pfif<br/>(Khoj records only)"]
```

- **Server-first.** Pages use React Server Components and Server Actions. Client JavaScript is limited to the `<LiveRefresh>` poller and a few forms.
- **Single data layer.** All reads and writes go through `src/lib/repo.ts`. `toPublicPerson` and `toPublicNote` remove private fields before anything reaches a browser or an export.
- **Two database drivers.** `getDb()` uses postgres.js or PGlite based on `DATABASE_URL` and is never called at build time ([ADR-0002](docs/decisions/0002-dual-database-driver.md)).

## Design decisions

Each decision has a short ADR in [`docs/decisions/`](docs/decisions/).

| # | Decision | Reason |
| --- | --- | --- |
| 1 | [PFIF as the exchange format](docs/decisions/0001-pfif-as-interchange-format.md) | Standard format from Person Finder, so partners can consume `/api/pfif` without custom code. |
| 2 | [One data layer, two drivers](docs/decisions/0002-dual-database-driver.md) | PGlite for zero-setup local runs and tests on real Postgres behaviour; postgres.js in production. |
| 3 | [Polling instead of WebSockets](docs/decisions/0003-polling-not-websockets.md) | Works on Vercel serverless and locally; can move to push later without page changes. |
| 4 | [Fuzzy matching in the app](docs/decisions/0004-in-app-fuzzy-name-matching.md) | No `pg_trgm` dependency and the ranking is easy to test. |
| 5 | [Imported data stays unverified](docs/decisions/0005-importing-community-data-as-unverified.md) | Clear provenance, PII scrubbing and no export loops. |
| 6 | [Grace period for feed changes](docs/decisions/0006-feed-reconciliation.md) | A human confirms removals, and a broken feed can't delete records. |
| 7 | [Measured name matching](docs/decisions/0007-measured-name-matching.md) | Folding, candidate ordering and threshold chosen from a measurement ([results](docs/MATCHING_EVAL.md)). |
| 8 | [Moderator accounts](docs/decisions/0008-moderator-accounts.md) | Invite-only emailed links and an audit log instead of one shared token; what it costs and what it does not cover. |

## Languages

English and Nepali (नेपाली), chosen with the buttons in the top bar. The Nepali text is AI-assisted and has not been reviewed by a native speaker: see [docs/I18N.md](docs/I18N.md) for how it works, what is and is not translated, and what to check.

## Security and privacy

What is stored, what protects it, what does not yet, and a pre-deploy checklist: [SECURITY.md](SECURITY.md). Tests: `npm test` (unit) and `npm run test:e2e` (browser: flows, headers, axe accessibility scan; uses installed Chrome).

## Tech stack

| Area | Tools |
| --- | --- |
| Framework | Next.js 15 (App Router, Server Actions), React 19, TypeScript |
| Styling | Tailwind CSS v4, Inter and Fraunces via `next/font` |
| Data | Drizzle ORM, Postgres (PGlite locally; Neon, Supabase or RDS in production) |
| Libraries | Zod, fast-xml-parser, Vercel Blob for photos |
| Testing and CI | Vitest (unit and integration on PGlite), Playwright for screenshots, GitHub Actions |

## Running locally

```bash
npm install
cp .env.example .env.local     # defaults use the embedded database
npm run db:migrate             # create the schema
npm run dev                    # http://localhost:3000
```

The moderation page is at `/moderation`. Locally, put your address in `ADMIN_EMAILS` in `.env.local` and the sign-in link is printed in the terminal; or use the shared token `dev-moderator-token` until an administrator has signed in ([details](docs/MODERATORS.md)). To pull live data once, run `npm run feeds:pull && npm run updates:pull`.

## Scripts

| Command | Description |
| --- | --- |
| `dev` / `build` / `start` | Next.js |
| `db:migrate` | Apply the schema (safe to re-run) |
| `db:seed` | Insert fictional sample records (dev only) |
| `feeds:pull` / `updates:pull` | Pull person-record feeds or news once |
| `data:watch` | Run both on an interval (`INTERVAL_HOURS`, default 6) |
| `shots` | Regenerate screenshots (app must be running) |
| `test` / `test:watch` | Run Vitest |
| `typecheck` | `tsc --noEmit` |

## Deployment

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Faman-singh01%2Fkhoj-nepal-floods&project-name=khoj&repository-name=khoj-nepal-floods&env=DATABASE_URL,IP_HASH_SALT,MODERATION_TOKEN,CRON_SECRET,NEXT_PUBLIC_SITE_URL,BLOB_READ_WRITE_TOKEN&envDescription=Postgres%20URL%20%2B%20secrets%20%2B%20site%20URL&envLink=https%3A%2F%2Fgithub.com%2Faman-singh01%2Fkhoj-nepal-floods%2Fblob%2Fmain%2Fdocs%2FDEPLOY.md)

The button imports the repo and asks for the environment variables. You also need a Postgres database (Vercel Storage with Neon sets `DATABASE_URL` for you) and one run of `npm run db:migrate` against it. Full steps are in [`docs/DEPLOY.md`](docs/DEPLOY.md).

`vercel.json` sets up two daily cron jobs (`/api/updates/refresh` and `/api/feeds/refresh`). The Vercel Hobby plan allows cron only once a day, so a GitHub Action runs the same jobs every 6 hours.

## Operations

- [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md): operator runbook covering which agencies to contact, PFIF exchange, feed setup and a data-protection checklist.
- [`docs/outreach-sodhera.md`](docs/outreach-sodhera.md): draft email proposing two-way sync with the registry currently imported one way.

Running this as a real service would also need a legal and privacy review in each country involved, a takedown process and coordination with the authorities and the Red Cross.

## Roadmap

- Email or SMS alerts when a watched record gets a new sighting
- Map of last-seen locations grouped by district
- Outcomes dashboard: records over time, sources, and missing to safe progression

## License

[MIT](LICENSE)

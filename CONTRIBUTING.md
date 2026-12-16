# Contributing to Khoj

Khoj holds information about people who may be missing, so changes here are held to a careful standard. I review when I can and do not promise a timeline.

**Never put real people's details in an issue, a pull request, a test or a screenshot.** Names, photos, phone numbers and places of real missing people do not belong in this repository. Use made-up names. To report a security or privacy problem, use the Security tab as described in [SECURITY.md](SECURITY.md), not a public issue.

## Set up

Use the Node version in `.nvmrc`.

```bash
git clone https://github.com/aman-singh01/khoj-nepal-floods.git
cd khoj-nepal-floods
npm ci
cp .env.example .env.local   # then read the comments in the file
```

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The first time, run `npx playwright install chromium` so the end-to-end tests have a browser. CI runs the same four steps. `npm run eval:matching` re-measures the name matching on made-up names; run it if you change how names are matched, and update `docs/MATCHING_EVAL.md` if the numbers move.

## What a good change looks like

- One topic per pull request, with a test.
- User-facing text exists in both English and Nepali, with the same numbers in each (see `docs/I18N.md`). The Nepali text is AI-assisted, so a correction from a Nepali speaker is welcome.
- Say what a change does not do. The docs state limits plainly, and changes should keep that habit.

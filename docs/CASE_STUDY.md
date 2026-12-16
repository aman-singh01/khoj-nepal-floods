# Khoj: measuring whether a missing-persons search actually finds people

*Every number here comes from [MATCHING_EVAL.md](MATCHING_EVAL.md) and can be reproduced with `npm run eval:matching`.*

## The problem

After floods, families search a public board for relatives. Names are written in Devanagari or Latin letters, and the Latin spelling varies: "Arati Shresta" and "Aarati Shrestha" are the same person. A search that misses a person because of spelling does real harm, and a search that shows 60 loosely related people for someone who is not there hides the answer "not here".

I built Khoj as a volunteer board (Next.js, Postgres, deployed on Vercel). Its core claim was fuzzy name search. I had never measured it.

## What I did first: measure

I wrote an evaluation that runs the real search code (including the database step) against an in-memory Postgres:

- **Data:** made-up names only (59 given names × 48 surnames, some with a middle name). No real people and no data from the live site.
- **Queries:** generated misspellings by rule (vowel variants, `sh`/`s`, one-letter slips, two changes per word, swapped word order), plus 109 hand-written variants of 34 common names, plus queries for people who are not in the database.
- **Sizes:** 500, 5,000 and 20,000 records, because a board during a disaster grows.
- **Baseline:** "every typed word must appear in the stored name", what a plain database filter does.

## What the measurement found

The matching logic was fine. The problem was the step before it. The database first picks a short list of candidates, and that step quietly dropped the right person once the board grew:

- At 500 records, 97% of misspelt names were in the top 10.
- At 5,000 records that fell to 69.5%, and 21% were not found at all.
- At 20,000 records, even a correctly spelt full name was found only 36.7% of the time.
- For someone not in the database, the search always returned the maximum 60 results.

Ranking every record directly (skipping the candidate step) scored 100% on vowel, aspiration, one-letter and word-order variants at 5,000 records. That pointed at the candidate step, not the ranking.

## What I changed

1. A broader candidate step that matches on word fragments and orders candidates by how many fragments match.
2. A spelling-independent key for words (`sh`/`s`, `ph`/`f`, `v`/`b`, doubled vowels and letters) and a token-aligned score.
3. A stricter cut-off (0.3 → 0.6), chosen from a threshold sweep rather than by feel.
4. A Latin-letter form of each name stored with the record, so a Devanagari query finds a Latin-stored name and the reverse.
5. A cheaper SQL substring test after my first version made search about four times slower.

## Results

| Measure | Before | After |
|---|---|---|
| Correctly spelt full name in top 10, 20,000 records | 36.7% | 100% |
| Hand-written variants, top 10, 20,000 records | 89.0% | 100% |
| Hand-written variants, top 1, 20,000 records | 84.4% | 94.5% |
| Misspelt names in top 10, 5,000 records (all kinds) | 69.5% | 81.7% |
| Vowel, aspiration, one-letter edit and swapped-order full names, top 10, 20,000 records | 17% to 57% by kind | 100% for each kind |
| Results shown for a person not in the database, 5,000 records | 60 every time | 3.7 on average |
| Devanagari query for a Latin-stored name | 0 of 10 | 10 of 10 |
| Median search time, 5,000 records (embedded Postgres) | 43 ms | 96 ms |
| Median search time, 20,000 records | 204 ms | 184 ms |

## What it does not show

- **The remaining misses are mostly ambiguous.** The 81.7% at 5,000 records includes queries with only a surname or only a given name, where many people legitimately match. Two changes per word are also hard.
- **Searching for someone absent is not solved.** At 5,000 records, 80% of absent-person searches still show at least one result, and the best result scored 0.9 or more for 8% of them: a different person with a near-identical name. A searcher still has to check.
- **No real users yet, and no native-speaker review.** The 34 name variants and the Devanagari transliteration are AI-assisted and were not checked by a native speaker. Ten Devanagari queries show that the idea works, not how well.
- **Speed was measured on an embedded database on a laptop**, not a real Postgres server. Past tens of thousands of records the candidate step needs an index.

## What I would say I learned

Measure the whole path a user touches, not just the clever part. The ranking looked good in isolation; the loss was in a database query nobody had tested at size. The second lesson was smaller: a "fix" that improved accuracy made search four times slower, and I only knew because I measured speed too.

## Links

- Live app: https://khoj-nepal-floods.vercel.app
- Evaluation write-up with full tables: [MATCHING_EVAL.md](MATCHING_EVAL.md)
- Decision record: [ADR-0007](decisions/0007-measured-name-matching.md)
- Security and privacy notes: [SECURITY.md](../SECURITY.md) (added in a separate pull request)

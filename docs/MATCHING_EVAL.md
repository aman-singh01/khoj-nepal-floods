# How well does name search work? A measurement

Khoj's core claim is that a family can find a missing person even when the name is spelt differently from how it was recorded ("Arati Shresta" for "Aarati Shrestha"). This page measures that claim, with its limits. Reproduce it with `npm run eval:matching` (about 20 minutes; it writes `docs/matching-eval-results.md`).

## What was measured, and how

- **The real search path.** `searchPersons`, including the database candidate step, against an in-memory Postgres (PGlite), so the numbers are what a searcher gets.
- **No real people.** Names are combinations of common Nepali given names and surnames (59 given names, 48 surnames, some with a middle name). Nothing here comes from the live database.
- **Three kinds of query.**
  1. *Generated misspellings* of a record's own name, by rule: vowel variants (`aa`/`a`, `ee`/`i`), aspirated consonants (`sh`/`s`, `th`/`t`, `bh`/`b`), a one-letter slip, two changes per word, and swapped word order. Also a surname-only and a given-name-only query.
  2. *Hand-written variants* of 34 real-looking common names (109 queries), such as `Kamla Khatiwoda` for `Kamala Khatiwada`. I wrote these from general knowledge of how Nepali names are romanised; no native speaker has checked them.
  3. *Absent people*: names that are not in the database, to see what a search shows when the answer is "not here".
- **Sizes.** 500, 5,000 and 20,000 records.
- **Measures.** Top 1, top 5 and top 10 (is the right person among the first N results?), "not found", and how many results the searcher has to read.
- **A baseline.** "Every typed word must appear inside the stored name", the kind of search a plain database filter gives.

## What I found, and what changed

**Before the change** (the matcher as first built):
- At 500 records it worked well: 97% of misspelt names were in the top 10.
- At 5,000 records it did not: 69.5% in the top 10, and 21% not found at all. The ranking was fine (ranking every record, 100% of vowel, aspiration, one-letter and word-order misspellings were in the top 10); the loss was in the database step that picks candidates, which only matches words that appear inside the stored name, so misspelt words found nothing.
- At 20,000 records, even a correctly spelt full name was found only 37% of the time, and 71% of misspelt names were not found.
- The result list was flooded: for someone who was not in the database, a search returned the maximum 60 results every time, so a searcher could not tell "not here" from "here, among many".

**Changes** (branch `improve-name-matching`):
1. **Candidate step.** Candidates are now pulled with the first and last three letters of each word as well as the whole words, and ordered by how many terms they match (then recency), so the right person is not cut off by the row cap.
2. **Matcher.** Words are folded to a spelling-independent key (`sh`/`s`, `ph`/`f`, `v`/`b`, `aa`/`a`, doubled letters ...), each typed word is paired with its best-matching word of the candidate, and the score is half the weakest pair plus half the average. One misspelt word still matches; a different person who only shares a first name does not.
3. **Threshold.** The cut-off moved from 0.3 to 0.6, chosen from the threshold table below.

**After the change:**

| | Before | After |
|---|---|---|
| 500 records, misspelt full names: top 10 | 97% | 97% |
| 5,000 records, misspelt names: top 10 | 69.5% | 81.7% |
| 5,000 records, vowel / aspiration / one-letter / word-order misspellings: top 10 | not measured separately | 100% / 100% / 100% / 100% |
| 20,000 records, correctly spelt name: top 10 | 36.7% | 100% |
| 20,000 records, misspelt full names (vowel, aspiration, edit, swapped): top 10 | 17% to 57% by kind | 100% for each kind |
| Hand-written variants, 5,000 records: top 1 / top 10 | 89.0% / 97.2% | 94.5% / 100% |
| Hand-written variants, 20,000 records: top 1 / top 10 | 84.4% / 89.0% | 94.5% / 100% |
| Absent person, 5,000 records: results shown | 60 (always) | 3.7 on average; at least one result for 80% |

The rows labelled "all misspellings" in the full tables below include surname-only and given-name-only queries. Those are ambiguous by nature (about 100 people share a surname at 5,000 records), so they are reported but are not a matching failure.

## Limits, stated plainly

- **Synthetic data.** The misspellings are rule-generated and the matcher's spelling folding was designed with the same rules in mind, so the generated numbers are optimistic. The hand-written set is a check against that, but it is small and written by the same person. Real data from real searches is the missing test.
- **Different people with almost the same name are indistinguishable.** In the 5,000-record run, 8% of absent-person queries still returned a person whose name scored 0.9 or more. A name alone cannot separate them; age, place and photo have to.
- **Searching an absent person still shows something for most queries** (80% at 5,000 records, 99% at 20,000) because the pool of Nepali names is small and shared. The list is short (about 4 results at 5,000) rather than complete, so it is readable, but it is not a "no match" answer.
- **Devanagari is not supported.** A Devanagari query for a name stored in Latin letters (or the other way round) found 0 of 10 before and after. The design record (0004) already lists this as a follow-up.
- **Speed cost.** On the embedded in-memory Postgres on my laptop, a search took 43 ms (median) at 5,000 records and 204 ms at 20,000 before the change, and 200 ms and 444 ms after (`src/eval/latency.eval.ts`). A real Postgres server should be faster, but I did not measure one. Reducing the candidate cap did not recover the time and lost recall, so I kept the cap.
- **Large databases need an index.** The candidate step is still a table scan with `ILIKE`. Past tens of thousands of records, add `pg_trgm` or an in-memory trigram index; I have not measured that.
- **Not measured:** a second similar data set, real misspellings from real families, Nepali-language names written in other scripts, concurrent load.

## Full results

### 20,000 records, 240 queries (30 per kind)

**Search as deployed (`searchPersons`)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 30 | 36.7% | 36.7% | 36.7% | 63.3% | 60.0 |
| vowel | 30 | 23.3% | 23.3% | 23.3% | 76.7% | 60.0 |
| aspiration | 30 | 56.7% | 56.7% | 56.7% | 43.3% | 60.0 |
| one-letter edit | 30 | 50.0% | 53.3% | 56.7% | 43.3% | 60.0 |
| two changes per name | 30 | 13.3% | 13.3% | 16.7% | 83.3% | 25.5 |
| surname only | 30 | 0.0% | 3.3% | 3.3% | 93.3% | 60.0 |
| given name only | 30 | 3.3% | 13.3% | 16.7% | 80.0% | 60.0 |
| order swapped | 30 | 16.7% | 20.0% | 23.3% | 76.7% | 60.0 |
| **all misspellings (not "exact")** | 210 | 23.3% | 26.2% | 28.1% | 71.0% | 55.1 |

**Someone who is not in the database (300 queries):** the search shows at least one result for 100.0% of them (mean 60.0 results, at most 60 are shown).

**Hand-written spelling variants (109 queries):** top 1 84.4%, top 10 89.0%, not found 11.0%.


# How well does name search work? A measurement

Khoj's core claim is that a family can find a missing person even when the name is spelt differently from how it was recorded ("Arati Shresta" for "Aarati Shrestha"). This page measures that claim, with its limits. Reproduce it with `npm run eval:matching` (about 20 minutes; it writes `docs/matching-eval-results.md`).

## What was measured, and how

- **The real search path.** `searchPersons`, including the database candidate step, against an in-memory Postgres (PGlite), so the numbers are what a searcher gets.
- **No real people.** Names are combinations of common Nepali given names and surnames (59 given names, 48 surnames, some with a middle name). Nothing here comes from the live database.
- **Three kinds of query.**
  1. *Generated misspellings* of a record's own name, by rule: vowel variants (`aa`/`a`, `ee`/`i`), aspirated consonants (`sh`/`s`, `th`/`t`, `bh`/`b`), a one-letter slip, two changes per word, and swapped word order. Also a surname-only and a given-name-only query.
  2. *Hand-written variants* of 34 real-looking common names (109 queries), such as `Kamla Khatiwoda` for `Kamala Khatiwada`. They are AI-assisted, written from general knowledge of how Nepali names are romanised; no native speaker has checked them.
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
4. **Devanagari.** Every record stores a Latin-letter form of its name (`name_latin`, transliterated for Devanagari names). Candidates are found and scored in that column using the Latin form of the query, so a query in either script finds a name stored in either script.
5. **Cheaper candidate SQL.** `strpos` instead of `ILIKE` (names are stored lower-case): this cut the search time by about half.

**After the change:**

| | Before | After |
|---|---|---|
| 500 records, misspelt full names: top 10 | 97% | 97% |
| 5,000 records, misspelt names: top 10 | 69.5% | 81.7% |
| 5,000 records, vowel / aspiration / one-letter / word-order misspellings: top 10 | not measured separately | 100% / 100% / 100% / 100% |
| 20,000 records, correctly spelt name: top 10 | 36.7% | 100% |
| 20,000 records, misspelt full names (vowel, aspiration, edit, swapped): top 10 | 17% to 57% by kind | 100% for each kind |
| Devanagari query for a Latin-stored name (10 queries) | 0 of 10 | 10 of 10 |
| Hand-written variants, 5,000 records: top 1 / top 10 | 89.0% / 97.2% | 94.5% / 100% |
| Hand-written variants, 20,000 records: top 1 / top 10 | 84.4% / 89.0% | 94.5% / 100% |
| Absent person, 5,000 records: results shown | 60 (always) | 3.7 on average; at least one result for 80% |

The rows labelled "all misspellings" in the full tables below include surname-only and given-name-only queries. Those are ambiguous by nature (about 100 people share a surname at 5,000 records), so they are reported but are not a matching failure.

## Limits, stated plainly

- **Synthetic data.** The misspellings are rule-generated and the matcher's spelling folding was designed with the same rules in mind, so the generated numbers are optimistic. The hand-written set is a check against that, but it is small and written by the same person. Real data from real searches is the missing test.
- **Different people with almost the same name are indistinguishable.** In the 5,000-record run, 8% of absent-person queries still returned a person whose name scored 0.9 or more. A name alone cannot separate them; age, place and photo have to.
- **Searching an absent person still shows something for most queries** (80% at 5,000 records, 99% at 20,000) because the pool of Nepali names is small and shared. The list is short (about 4 results at 5,000) rather than complete, so it is readable, but it is not a "no match" answer.
- **Devanagari works, tested on a small set only.** 10 of 10 Devanagari queries found the Latin-stored name (before: 0 of 10), and a unit test checks that a Latin query finds a Devanagari-stored name when 800 newer records exist. The ten names are AI-assisted and were not reviewed by a native speaker. The transliteration is rough (it drops the final inherent "a" and ignores some conjuncts); the matcher tolerates small differences, but unusual names may fail. Existing databases need `npm run db:migrate` once to fill the new column; until then unfilled rows are still found, but more slowly.
- **Speed cost.** On the embedded in-memory Postgres on my laptop, a search took a median of 43 ms at 5,000 records and 204 ms at 20,000 before the change, and 96 ms and 184 ms after (`src/eval/latency.eval.ts`): slower at 5,000 records, no slower at 20,000. A real Postgres server should be faster, but I did not measure one. Lowering the candidate cap from 1,000 to 300 did not recover time and lost recall, so the cap stays.
- **Large databases need an index.** The candidate step is still a table scan with `strpos`. Past tens of thousands of records, add `pg_trgm` or an in-memory trigram index; I have not measured that.
- **Not measured:** a second similar data set, real misspellings from real families, Nepali-language names written in other scripts, concurrent load.

## Full results

These tables were produced again after the `name_latin` column was added (a full re-run, about 18 minutes) and came out identical, so the column changes where the search looks, not what it returns for Latin-letter names.

### 500 records, 1200 queries (150 per kind)

**Search as deployed (`searchPersons`)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.8 |
| vowel | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.8 |
| aspiration | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.8 |
| one-letter edit | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.5 |
| two changes per name | 150 | 97.3% | 98.7% | 98.7% | 1.3% | 1.6 |
| surname only | 150 | 8.0% | 44.7% | 88.7% | 0.0% | 12.3 |
| given name only | 150 | 30.7% | 68.0% | 94.7% | 0.0% | 10.8 |
| order swapped | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.7 |
| **all misspellings (not "exact")** | 1050 | 76.6% | 87.3% | 97.4% | 0.2% | 4.5 |

**Ranking only, over every record (no candidate step)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.9 |
| vowel | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.8 |
| aspiration | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.9 |
| one-letter edit | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.5 |
| two changes per name | 150 | 97.3% | 98.7% | 98.7% | 1.3% | 1.6 |
| surname only | 150 | 9.3% | 49.3% | 90.7% | 0.0% | 16.5 |
| given name only | 150 | 32.0% | 68.0% | 96.0% | 0.0% | 13.3 |
| order swapped | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.8 |
| **all misspellings (not "exact")** | 1050 | 77.0% | 88.0% | 97.9% | 0.2% | 5.5 |

**Baseline: every typed word must appear inside the name**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 150 | 97.3% | 100.0% | 100.0% | 0.0% | 1.1 |
| vowel | 150 | 1.3% | 1.3% | 1.3% | 98.7% | 0.0 |
| aspiration | 150 | 1.3% | 1.3% | 1.3% | 98.7% | 0.0 |
| one-letter edit | 150 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| two changes per name | 150 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| surname only | 150 | 10.7% | 50.0% | 89.3% | 0.0% | 11.3 |
| given name only | 150 | 29.3% | 64.7% | 94.0% | 0.0% | 8.1 |
| order swapped | 150 | 100.0% | 100.0% | 100.0% | 0.0% | 1.1 |
| **all misspellings (not "exact")** | 1050 | 20.4% | 31.0% | 40.9% | 56.8% | 2.9 |

**Someone who is not in the database (299 queries):** the search shows at least one result for 48.8% of them (mean 0.8 results, at most 60 are shown). The best result scores 0.9 or more for 2.0%: a different person whose name is almost identical.

**Match threshold, ranking over every record** (current value 0.6):

| Threshold | Found in top 10 | Mean results for a present person | Absent person: mean results | Absent person: shows at least one |
|---|---|---|---|---|
| 0.2 | 98.1% | 239.1 | 217.1 | 100.0% |
| 0.3 | 98.1% | 114.2 | 80.2 | 100.0% |
| 0.4 | 98.1% | 30.0 | 20.1 | 99.7% |
| 0.5 | 98.1% | 11.1 | 4.8 | 86.6% |
| 0.6 | 97.9% | 5.5 | 0.9 | 49.2% |
| 0.7 | 97.1% | 3.8 | 0.2 | 19.4% |

**Hand-written spelling variants of 34 common names (109 queries):** top 1 98.2%, top 5 100.0%, top 10 100.0%, not found 0.0%.

**Devanagari query for a name stored in Latin letters (10 queries):** found 10.


### 5,000 records, 600 queries (75 per kind)

**Search as deployed (`searchPersons`)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 8.9 |
| vowel | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 7.7 |
| aspiration | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 8.0 |
| one-letter edit | 75 | 98.7% | 100.0% | 100.0% | 0.0% | 5.7 |
| two changes per name | 75 | 96.0% | 98.7% | 98.7% | 1.3% | 5.4 |
| surname only | 75 | 0.0% | 9.3% | 13.3% | 45.3% | 60.0 |
| given name only | 75 | 13.3% | 42.7% | 60.0% | 17.3% | 41.4 |
| order swapped | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 7.3 |
| **all misspellings (not "exact")** | 525 | 72.6% | 78.7% | 81.7% | 9.1% | 19.4 |

**Ranking only, over every record (no candidate step)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 9.2 |
| vowel | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 8.1 |
| aspiration | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 8.2 |
| one-letter edit | 75 | 96.0% | 100.0% | 100.0% | 0.0% | 5.8 |
| two changes per name | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 6.3 |
| surname only | 75 | 0.0% | 2.7% | 13.3% | 0.0% | 157.5 |
| given name only | 75 | 18.7% | 50.7% | 62.7% | 0.0% | 117.0 |
| order swapped | 75 | 100.0% | 100.0% | 100.0% | 0.0% | 7.5 |
| **all misspellings (not "exact")** | 525 | 73.5% | 79.0% | 82.3% | 0.0% | 44.4 |

**Baseline: every typed word must appear inside the name**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 75 | 84.0% | 100.0% | 100.0% | 0.0% | 1.6 |
| vowel | 75 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| aspiration | 75 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| one-letter edit | 75 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| two changes per name | 75 | 0.0% | 0.0% | 0.0% | 100.0% | 0.0 |
| surname only | 75 | 0.0% | 5.3% | 14.7% | 0.0% | 109.1 |
| given name only | 75 | 14.7% | 46.7% | 57.3% | 0.0% | 51.5 |
| order swapped | 75 | 89.3% | 100.0% | 100.0% | 0.0% | 1.6 |
| **all misspellings (not "exact")** | 525 | 14.9% | 21.7% | 24.6% | 57.1% | 23.2 |

**Someone who is not in the database (300 queries):** the search shows at least one result for 79.7% of them (mean 3.7 results, at most 60 are shown). The best result scores 0.9 or more for 8.0%: a different person whose name is almost identical.

**Match threshold, ranking over every record** (current value 0.6):

| Threshold | Found in top 10 | Mean results for a present person | Absent person: mean results | Absent person: shows at least one |
|---|---|---|---|---|
| 0.2 | 82.3% | 2428.5 | 1754.0 | 100.0% |
| 0.3 | 82.3% | 1162.1 | 570.9 | 100.0% |
| 0.4 | 82.3% | 303.7 | 125.9 | 100.0% |
| 0.5 | 82.3% | 100.9 | 23.8 | 100.0% |
| 0.6 | 82.3% | 44.4 | 4.0 | 80.0% |
| 0.7 | 81.9% | 25.6 | 0.8 | 29.7% |

**Hand-written spelling variants of 34 common names (109 queries):** top 1 94.5%, top 5 100.0%, top 10 100.0%, not found 0.0%.

**Devanagari query for a name stored in Latin letters (10 queries):** found 10.


### 20,000 records, 240 queries (30 per kind)

**Search as deployed (`searchPersons`)**

| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |
|---|---|---|---|---|---|---|
| exact | 30 | 100.0% | 100.0% | 100.0% | 0.0% | 17.0 |
| vowel | 30 | 100.0% | 100.0% | 100.0% | 0.0% | 17.3 |
| aspiration | 30 | 100.0% | 100.0% | 100.0% | 0.0% | 18.8 |
| one-letter edit | 30 | 100.0% | 100.0% | 100.0% | 0.0% | 10.9 |
| two changes per name | 30 | 96.7% | 96.7% | 96.7% | 3.3% | 14.6 |
| surname only | 30 | 0.0% | 3.3% | 3.3% | 86.7% | 60.0 |
| given name only | 30 | 0.0% | 10.0% | 20.0% | 10.0% | 56.5 |
| order swapped | 30 | 100.0% | 100.0% | 100.0% | 0.0% | 15.0 |
| **all misspellings (not "exact")** | 210 | 71.0% | 72.9% | 74.3% | 14.3% | 27.6 |

**Someone who is not in the database (300 queries):** the search shows at least one result for 99.3% of them (mean 12.2 results, at most 60 are shown).

**Hand-written spelling variants (109 queries):** top 1 94.5%, top 10 100.0%, not found 0.0%.


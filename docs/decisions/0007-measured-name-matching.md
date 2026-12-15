# 0007 — Measured name matching: folding, candidate ordering, threshold

**Status:** Accepted (supersedes the ranking and candidate details of [0004](0004-in-app-fuzzy-name-matching.md))

## Context

[0004](0004-in-app-fuzzy-name-matching.md) chose to rank in the application. Measuring it ([MATCHING_EVAL.md](../MATCHING_EVAL.md)) showed three problems: at 5,000 records 21% of misspelt names were not found (the candidate step only matched words that occur inside the stored name); at 20,000 records a correctly spelt name was found only 37% of the time (the candidate cap cut the right person off); and a search for someone who was not in the database returned the maximum 60 results every time (threshold 0.3).

## Decision

1. Candidates come from `ILIKE` on the whole query, each word, and the first and last three letters of each word, ordered by number of terms matched and then recency, capped at 1,000.
2. Ranking folds transliteration variants to a key (`phoneticKey`), pairs each typed word with its best candidate word, and scores half weakest pair, half average, plus a small whole-name tie-break.
3. `MATCH_THRESHOLD` is 0.6, chosen from the threshold table in the evaluation.
4. A Devanagari query is also searched as its Latin transliteration (`transliterateDevanagari`), and Devanagari-stored names are compared in transliteration.
5. The candidate SQL uses `strpos`, not `ILIKE`.

## Consequences

- 100% of generated vowel, aspiration, one-letter and word-order misspellings are in the top 10 at 5,000 and 20,000 records; 100% of hand-written variants are in the top 10; an absent person shows about 4 results at 5,000 records, not 60.
- Search is slower on the embedded database at 5,000 records (about 96 ms against 43 ms) and no slower at 20,000 (184 ms against 204 ms).
- Still a table scan; past tens of thousands of records add `pg_trgm` or an in-memory trigram index.
- Devanagari queries find Latin-stored names (10 of 10 on a small test). Latin queries for Devanagari-stored names are found only among the 500 most recent records. Not fixed: different people with near-identical names.
- The matcher's folding rules and the generated misspellings share assumptions, so the generated numbers are optimistic; the hand-written set and, eventually, real searches are the check.

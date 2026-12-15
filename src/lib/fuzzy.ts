/**
 * Name matching that runs in the application, not the database.
 *
 * We deliberately do NOT depend on the Postgres `pg_trgm` extension: it isn't
 * available on every host (or in the embedded PGlite used for dev/tests). Instead
 * the query pulls a candidate set with plain `ILIKE` (see `candidateTerms`), and we
 * rank here.
 *
 * Measured behaviour and its limits: docs/MATCHING_EVAL.md (`npm run eval:matching`).
 */

function trigrams(s: string): Set<string> {
  const padded = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

function bigrams(s: string): Set<string> {
  const padded = ` ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 1; i++) out.add(padded.slice(i, i + 2));
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const g of a) if (b.has(g)) inter++;
  return (2 * inter) / (a.size + b.size);
}

/** Sørensen–Dice coefficient over trigram sets. 0..1 */
export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return dice(trigrams(a), trigrams(b));
}

export function tokenize(s: string): string[] {
  return s.split(/\s+/).filter((t) => t.length >= 2);
}

/**
 * Fold the many Latin spellings of a Nepali/Indian name to one key, so that
 * "Shrestha" / "Sresta", "Poudel" / "Paudel", "Vishnu" / "Bishnu" and
 * "Geeta" / "Gita" compare as equal. Only for comparison, never shown.
 */
export function phoneticKey(token: string): string {
  let s = token.toLowerCase();
  s = s
    .replace(/ksh/g, "x").replace(/chh/g, "c").replace(/sh/g, "s").replace(/ch/g, "c")
    .replace(/ph/g, "f").replace(/th/g, "t").replace(/dh/g, "d").replace(/bh/g, "b")
    .replace(/kh/g, "k").replace(/gh/g, "g").replace(/jh/g, "j");
  s = s.replace(/[wv]/g, "b").replace(/z/g, "j").replace(/q/g, "k").replace(/x/g, "ks");
  s = s
    .replace(/ee/g, "i").replace(/oo/g, "u").replace(/ou/g, "u").replace(/aa/g, "a")
    .replace(/ai/g, "e").replace(/au/g, "o").replace(/y(?=[aeiou])/g, "i").replace(/y$/g, "i");
  s = s.replace(/(.)\1+/g, "$1"); // doubled letters
  s = s.replace(/[eo]/g, (m) => (m === "e" ? "i" : "u")); // e~i, o~u
  return s.replace(/h$/, "");
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

/** Similarity of two (already folded) words, 0..1. */
function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (Math.abs(a.length - b.length) > 4) return 0;
  const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const grams = 0.6 * dice(trigrams(a), trigrams(b)) + 0.4 * dice(bigrams(a), bigrams(b));
  return Math.max(lev, grams);
}

/**
 * Score how well a normalised query matches a normalised candidate name, 0..1.
 *
 * Each typed word is paired with its best-matching word of the candidate (each
 * candidate word used once), after folding spelling variants. The score is half
 * the weakest pair plus half the average, so one badly matching word (a different
 * person who shares a first name) pulls the score down, while one misspelt word
 * does not. A small whole-name term breaks ties toward the closest name. A typed
 * word that starts a candidate word (at least 3 letters) counts as 0.9.
 */
export function scoreName(queryNorm: string, candidateNorm: string): number {
  const qt = tokenize(queryNorm).map(phoneticKey);
  const ct = tokenize(candidateNorm).map(phoneticKey);
  if (qt.length === 0 || ct.length === 0) return 0;

  const used = new Set<number>();
  const sims: number[] = [];
  for (const q of qt) {
    let best = 0;
    let at = -1;
    for (let i = 0; i < ct.length; i++) {
      if (used.has(i)) continue;
      let s = wordSimilarity(q, ct[i]!);
      if (q.length >= 3 && ct[i]!.startsWith(q)) s = Math.max(s, 0.9);
      if (s > best) { best = s; at = i; }
    }
    if (at >= 0) used.add(at);
    sims.push(best);
  }
  const mean = sims.reduce((a, b) => a + b, 0) / sims.length;
  const weakest = Math.min(...sims);
  const whole = wordSimilarity(qt.join(" "), ct.join(" "));
  return 0.9 * (0.5 * weakest + 0.5 * mean) + 0.1 * whole;
}

/**
 * Results scoring below this are not shown. 0.6 was chosen from the threshold
 * table in docs/MATCHING_EVAL.md: at the old 0.3 a search showed about 60 results
 * whether or not the person was in the database.
 */
export const MATCH_THRESHOLD = 0.6;

/**
 * ILIKE terms used to pull candidates before ranking. Misspelt words rarely appear
 * inside the stored name, so besides the words themselves we also match on the first
 * 3 and last 3 letters of each word (typos are mostly in the middle).
 */
export function candidateTerms(norm: string, wide: boolean): string[] {
  const words = tokenize(norm).filter((t) => t.length >= 3);
  const terms = [norm, ...words];
  if (wide) {
    for (const w of words) {
      terms.push(w.slice(0, 3));
      if (w.length >= 4) terms.push(w.slice(-3));
    }
  }
  return [...new Set(terms)];
}

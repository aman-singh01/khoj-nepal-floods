/**
 * Name normalisation for fuzzy search.
 *
 * Families spell transliterated names many ways ("Shrestha" / "Shreshtha",
 * "Gurung" / "Gurun"). We fold case and Latin diacritics and collapse spacing so
 * the matcher compares like with like. Non-Latin scripts (Devanagari, etc.) are
 * left intact - still searchable - since stripping their combining vowel signs
 * would change the word.
 */
const LATIN_DIACRITICS = /[̀-ͯ]/g;

export function normalizeName(input: string): string {
  return input
    .normalize("NFKD")
    .replace(LATIN_DIACRITICS, "")
    .toLowerCase()
    // drop punctuation but keep letters, digits, and combining marks (e.g.
    // Devanagari vowel signs, which are marks, not letters)
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Collapse and trim arbitrary user text; returns undefined for blank input. */
export function cleanText(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const v = input.replace(/\s+/g, " ").trim();
  return v.length ? v : undefined;
}

/** Multi-line user text: trim, cap blank runs, drop trailing whitespace. */
export function cleanMultiline(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const v = input
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return v.length ? v : undefined;
}

/**
 * Rough Devanagari -> Latin transliteration, for matching only (never shown).
 * "आरती श्रेष्ठ" -> "aarati shresth". The inherent "a" at the end of a word is
 * dropped, as in speech; the matcher tolerates the remaining small differences.
 */
const DEV_VOWEL: Record<string, string> = { "अ": "a", "आ": "aa", "इ": "i", "ई": "ii", "उ": "u", "ऊ": "uu", "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au" };
const DEV_MATRA: Record<string, string> = { "ा": "aa", "ि": "i", "ी": "ii", "ु": "u", "ू": "uu", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au" };
const DEV_CONS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh",
  "स": "s", "ह": "h", "ळ": "l",
};

export const DEVANAGARI = /[\u0900-\u097F]/;

export function transliterateDevanagari(input: string): string {
  const chars = [...input.normalize("NFC").replace(/\u093C/g, "")]; // drop nukta
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (DEV_CONS[c] !== undefined) {
      out += DEV_CONS[c];
      const n = chars[i + 1];
      if (n === "\u094D") { i++; continue; } // virama: no vowel
      if (n !== undefined && DEV_MATRA[n] !== undefined) continue; // the vowel sign follows
      const atWordEnd = n === undefined || !(DEV_CONS[n] !== undefined || DEV_VOWEL[n] !== undefined);
      if (!atWordEnd) out += "a"; // inherent vowel inside a word
    } else if (DEV_MATRA[c] !== undefined) out += DEV_MATRA[c];
    else if (DEV_VOWEL[c] !== undefined) out += DEV_VOWEL[c];
    else if (c === "ं" || c === "ँ") out += "n";
    else if (c === "ः") out += "h";
    else if (c === "\u094D") continue;
    else if (/[\u0966-\u096F]/.test(c)) continue; // Devanagari digits
    else out += c;
  }
  return out;
}

/**
 * The two search keys stored with every record: the normalized name as typed, and a
 * Latin-letter form of it (the same text for Latin names; transliterated for Devanagari).
 * Searching the Latin form lets one query find a name in either script.
 */
export function nameKeys(...parts: (string | null | undefined)[]): { nameNormalized: string; nameLatin: string } {
  const nameNormalized = normalizeName(parts.filter(Boolean).join(" "));
  const nameLatin = DEVANAGARI.test(nameNormalized)
    ? normalizeName(transliterateDevanagari(nameNormalized))
    : nameNormalized;
  return { nameNormalized, nameLatin };
}

/**
 * Evaluation data for name matching. NO real people: names are built by combining
 * common given names and surnames, and the "variants" are spelling changes.
 */

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GIVEN = ["Aarati","Anil","Anita","Bikash","Bimala","Binod","Bishnu","Deepak","Dhan","Dipesh","Ganesh","Gita","Hari","Indira","Kamal","Kamala","Kiran","Krishna","Laxmi","Madan","Manoj","Maya","Mina","Nabin","Nirmala","Pooja","Prakash","Rabin","Rajesh","Ramesh","Rita","Sabina","Sanjay","Sarita","Shanti","Sita","Sunita","Suman","Sushil","Tara","Uma","Yubaraj","Pemba","Dawa","Nima","Lhakpa","Tenzing","Pasang","Sabitri","Rajendra","Santosh","Radha","Tulsi","Narayan","Kabita","Roshan","Ishwor","Prem","Chandra"];
export const SURNAME = ["Shrestha","Gurung","Tamang","Sherpa","Magar","Rai","Limbu","Thapa","Karki","Adhikari","Poudel","Bhandari","Khadka","Basnet","Aryal","Dahal","Koirala","Pandey","Subedi","Neupane","Bhattarai","Khatiwada","Chaudhary","Ghimire","Pokharel","Upreti","Dhakal","Regmi","Acharya","Bista","Joshi","Oli","Giri","Timilsina","Bhusal","Lama","Kafle","Rana","Sharma","Paudyal","Ojha","Khanal","Gautam","Mishra","Yadav","Mahato","Thakuri","Budhathoki"];

const VOWEL: [string, string][] = [["aa","a"],["a","aa"],["ee","i"],["i","ee"],["oo","u"],["u","oo"],["ou","au"],["ai","ei"],["e","i"],["i","e"],["o","u"],["ya","a"]];
const ASPIRATION: [string, string][] = [["sh","s"],["s","sh"],["th","t"],["t","th"],["dh","d"],["d","dh"],["bh","b"],["b","bh"],["kh","k"],["k","kh"],["gh","g"],["g","gh"],["ph","f"],["f","ph"],["ch","c"],["v","b"],["b","v"],["w","v"],["j","z"],["ksh","chh"]];

function applyRule(tok: string, rules: [string, string][], r: () => number): string {
  const order = rules.map((x, i) => ({ x, k: r(), i })).sort((a, b) => a.k - b.k);
  for (const { x } of order) {
    const at = tok.indexOf(x[0]);
    if (at >= 0) return tok.slice(0, at) + x[1] + tok.slice(at + x[0].length);
  }
  return tok;
}

export function vowelVariant(tok: string, r: () => number) { return applyRule(tok.toLowerCase(), VOWEL, r); }
export function aspirationVariant(tok: string, r: () => number) { return applyRule(tok.toLowerCase(), ASPIRATION, r); }

/** One-letter edit: delete, double, substitute (neighbouring key), or transpose. */
export function editVariant(tok: string, r: () => number): string {
  const s = tok.toLowerCase();
  if (s.length < 4) return s;
  const i = 1 + Math.floor(r() * (s.length - 2));
  const op = Math.floor(r() * 4);
  if (op === 0) return s.slice(0, i) + s.slice(i + 1);
  if (op === 1) return s.slice(0, i) + s[i] + s.slice(i);
  if (op === 2) { const abc = "aeioutnrsmkhdlg"; return s.slice(0, i) + abc[Math.floor(r() * abc.length)] + s.slice(i + 1); }
  return s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2);
}

export type VariantKind = "exact" | "vowel" | "aspiration" | "one-letter edit" | "two changes per name" | "surname only" | "given name only" | "order swapped";
export const KINDS: VariantKind[] = ["exact","vowel","aspiration","one-letter edit","two changes per name","surname only","given name only","order swapped"];

/** Build a query for a record name using one kind of variation. Returns null if no change was possible. */
export function makeQuery(full: string, kind: VariantKind, r: () => number): string | null {
  const toks = full.split(" ");
  const given = toks.slice(0, -1).join(" ") || toks[0];
  const sur = toks[toks.length - 1]!;
  const pick = () => Math.floor(r() * toks.length);
  const change = (fn: (t: string, r: () => number) => string): string | null => {
    for (let n = 0; n < 12; n++) {
      const k = pick(); const out = [...toks]; out[k] = fn(toks[k]!, r);
      const q = out.join(" ").toLowerCase();
      if (q !== full.toLowerCase()) return q;
    }
    return null;
  };
  switch (kind) {
    case "exact": return full.toLowerCase();
    case "vowel": return change(vowelVariant);
    case "aspiration": return change(aspirationVariant);
    case "one-letter edit": return change(editVariant);
    case "two changes per name": {
      for (let n = 0; n < 12; n++) {
        const out = toks.map((t) => { const fns = [vowelVariant, aspirationVariant, editVariant]; return fns[Math.floor(r() * 3)]!(t, r); });
        const q = out.join(" ").toLowerCase();
        if (q !== full.toLowerCase()) return q;
      }
      return null;
    }
    case "surname only": return sur.toLowerCase();
    case "given name only": return given.toLowerCase();
    case "order swapped": return toks.length > 1 ? `${sur} ${given}`.toLowerCase() : null;
  }
}

/** Hand-written spelling variants of common Nepali names (written by the author; not checked by a native speaker). */
export const HAND: { canonical: string; variants: string[] }[] = [
  { canonical: "Aarati Shrestha", variants: ["Arati Shresta", "Aarti Shrestha", "Arati Sresta", "Aarati Shreshtha"] },
  { canonical: "Bishnu Bhattarai", variants: ["Bisnu Bhattarai", "Bishnu Bhatarai", "Bishnu Bhattrai", "Vishnu Bhattarai"] },
  { canonical: "Dhan Bahadur Gurung", variants: ["Dhan Bahadur Gurun", "Dhanbahadur Gurung", "Dan Bahadur Gurung"] },
  { canonical: "Kamala Khatiwada", variants: ["Kamala Katiwada", "Kamla Khatiwoda", "Kamala Khatiwara"] },
  { canonical: "Pemba Sherpa", variants: ["Pemba Serpa", "Pemva Sherpa", "Pemba Sherpha"] },
  { canonical: "Laxmi Chaudhary", variants: ["Lakshmi Chaudhary", "Laxmi Chaudhari", "Laxmi Choudhary", "Laxmi Chaudhry"] },
  { canonical: "Ramesh Poudel", variants: ["Ramesh Paudel", "Ramesh Poudyal", "Ramesh Pauddel"] },
  { canonical: "Sunita Pokharel", variants: ["Sunita Pokhrel", "Sunita Pokhral", "Sunitaa Pokharel"] },
  { canonical: "Krishna Adhikari", variants: ["Krishna Adhikary", "Krishn Adhikari", "Krisna Adhikari", "Kreeshna Adhikari"] },
  { canonical: "Gita Ghimire", variants: ["Geeta Ghimire", "Gita Ghimirey", "Gita Ghimiray"] },
  { canonical: "Hari Kafle", variants: ["Hari Kaphle", "Hari Kaphley", "Hari Kafley"] },
  { canonical: "Nirmala Upreti", variants: ["Nirmala Uprety", "Nirmala Oupreti", "Nirmala Upretti"] },
  { canonical: "Tenzing Tamang", variants: ["Tenzin Tamang", "Tenjing Tamang", "Tenzing Tamung"] },
  { canonical: "Mina Dhakal", variants: ["Meena Dhakal", "Mina Dhakhal", "Minaa Dhakal"] },
  { canonical: "Santosh Neupane", variants: ["Santosh Nepane", "Santosh Newpane", "Santosh Neupani"] },
  { canonical: "Yubaraj Subedi", variants: ["Yuvraj Subedi", "Yubraj Subedi", "Yuvaraj Subedy"] },
  { canonical: "Sabitri Koirala", variants: ["Savitri Koirala", "Sabitri Koirla", "Sabitri Koyrala"] },
  { canonical: "Bimal Limbu", variants: ["Bimal Limboo", "Bimal Limbhu", "Bimal Limbo"] },
  { canonical: "Ang Dawa Sherpa", variants: ["Angdawa Sherpa", "Ang Dawa Serpa", "Ang Dawaa Sherpa"] },
  { canonical: "Rajendra Bhandari", variants: ["Rajendra Bhandary", "Rajendra Bhandri", "Rajindra Bhandari"] },
  { canonical: "Sanjaya Thapa", variants: ["Sanjay Thapa", "Sanjaya Thappa", "Sanjay Tapa"] },
  { canonical: "Anju Magar", variants: ["Anju Maggar", "Anjoo Magar", "Anju Mager"] },
  { canonical: "Dipak Karki", variants: ["Deepak Karki", "Dipak Karkee", "Deepak Karky"] },
  { canonical: "Manju Basnet", variants: ["Manju Basnyat", "Manju Basnett", "Manju Basnat"] },
  { canonical: "Sarita Khadka", variants: ["Sarita Khatka", "Sarita Khadga", "Sharita Khadka"] },
  { canonical: "Dilip Regmi", variants: ["Dileep Regmi", "Dilip Regmee", "Dilip Raegmi"] },
  { canonical: "Binita Acharya", variants: ["Binita Acharyaa", "Benita Acharya", "Binita Aacharya", "Binita Achariya"] },
  { canonical: "Tulsi Pandey", variants: ["Tulasi Pandey", "Tulsi Pande", "Tulsi Panday"] },
  { canonical: "Prem Bista", variants: ["Prem Bishta", "Prem Bisht", "Prem Bhista"] },
  { canonical: "Chandra Joshi", variants: ["Chandra Joshee", "Chandra Joshy", "Chandara Joshi", "Candra Joshi"] },
  { canonical: "Roshan Oli", variants: ["Roshan Olee", "Roshan Ole", "Roshan Oly"] },
  { canonical: "Kabita Giri", variants: ["Kavita Giri", "Kabita Giree", "Kabeeta Giri"] },
  { canonical: "Narayan Timilsina", variants: ["Narayan Timalsina", "Narayan Timilsena", "Narayan Timelsina"] },
  { canonical: "Ishwor Bhusal", variants: ["Ishwar Bhusal", "Eshwor Bhusal", "Ishwor Bhusaal", "Ishor Bhusal"] },
];

/** Devanagari queries for names that are stored in Latin letters (a known gap, see decision 0004). */
export const DEVANAGARI: { canonical: string; query: string }[] = [
  { canonical: "Aarati Shrestha", query: "आरती श्रेष्ठ" },
  { canonical: "Dhan Bahadur Gurung", query: "धन बहादुर गुरुङ" },
  { canonical: "Tenzing Tamang", query: "तेन्जिङ तामाङ" },
  { canonical: "Sanjaya Thapa", query: "सञ्जय थापा" },
  { canonical: "Ramesh Poudel", query: "रमेश पौडेल" },
  { canonical: "Sunita Pokharel", query: "सुनिता पोखरेल" },
  { canonical: "Krishna Adhikari", query: "कृष्ण अधिकारी" },
  { canonical: "Hari Kafle", query: "हरि काफ्ले" },
  { canonical: "Pemba Sherpa", query: "पेम्बा शेर्पा" },
  { canonical: "Mina Dhakal", query: "मीना ढकाल" },
];

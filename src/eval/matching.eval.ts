/**
 * Measures how well name search finds a person from a misspelt query.
 * Run: npm run eval:matching   (writes docs/MATCHING_EVAL.md)
 *
 * Uses the real search path (`searchPersons`, including its ILIKE candidate step and
 * its fallback) against an in-memory Postgres, so it measures what a user gets.
 * Data is synthetic: no real people.
 */
import { it } from "vitest";
import { writeFileSync } from "node:fs";
import { getDb } from "@/db";
import { persons } from "@/db/schema";
import { searchPersons } from "@/lib/repo";
import { normalizeName } from "@/lib/text";
import { scoreName, MATCH_THRESHOLD } from "@/lib/fuzzy";
import { GIVEN, SURNAME, KINDS, HAND, DEVANAGARI, rng, makeQuery, vowelVariant, aspirationVariant, editVariant, type VariantKind } from "./names";

const MIDDLE = ["Bahadur", "Kumar", "Prasad", "Maya", "Devi", "Raj", "Man", "Bir", "Kumari"];

function universe(r: () => number, n: number, avoid: Set<string>): string[] {
  const out = new Set<string>();
  let guard = 0;
  while (out.size < n && guard++ < n * 50) {
    const g = GIVEN[Math.floor(r() * GIVEN.length)]!;
    const s = SURNAME[Math.floor(r() * SURNAME.length)]!;
    const name = r() < 0.7 ? `${g} ${s}` : `${g} ${MIDDLE[Math.floor(r() * MIDDLE.length)]} ${s}`;
    if (!avoid.has(name)) out.add(name);
  }
  return [...out];
}

async function load(names: string[]) {
  const db = await getDb();
  await db.delete(persons);
  const exp = new Date(Date.now() + 30 * 864e5);
  for (let i = 0; i < names.length; i += 500) {
    await db.insert(persons).values(
      names.slice(i, i + 500).map((n) => ({
        fullName: n, nameNormalized: normalizeName(n), editToken: "x", expiresAt: exp, moderationState: "published" as const,
      })),
    );
  }
}

interface Q { target: string; q: string; kind: string }
interface Stat { n: number; h1: number; h5: number; h10: number; found: number; rr: number; listLen: number }
const blank = (): Stat => ({ n: 0, h1: 0, h5: 0, h10: 0, found: 0, rr: 0, listLen: 0 });
function add(s: Stat, rank: number, len: number) {
  s.n++; s.listLen += len;
  if (rank >= 1) { s.found++; s.rr += 1 / rank; if (rank <= 1) s.h1++; if (rank <= 5) s.h5++; if (rank <= 10) s.h10++; }
}
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");

async function pipelineRank(q: string, target: string): Promise<{ rank: number; len: number }> {
  const res = await searchPersons({ q });
  const i = res.findIndex((p) => p.fullName === target);
  return { rank: i < 0 ? -1 : i + 1, len: res.length };
}
function bruteScores(q: string, names: string[], norms: string[]): { name: string; s: number }[] {
  const nq = normalizeName(q);
  return names.map((name, i) => ({ name, s: scoreName(nq, norms[i]!) })).sort((a, b) => b.s - a.s);
}
function bruteRank(scores: { name: string; s: number }[], target: string, th: number) {
  const kept = scores.filter((x) => x.s >= th);
  const i = kept.findIndex((x) => x.name === target);
  return { rank: i < 0 ? -1 : i + 1, len: kept.length };
}
function substringRank(q: string, names: string[], target: string) {
  const toks = normalizeName(q).split(" ").filter((t) => t.length >= 2);
  const kept = names.filter((n) => { const nn = normalizeName(n); return toks.length > 0 && toks.every((t) => nn.includes(t)); });
  const i = kept.findIndex((n) => n === target);
  return { rank: i < 0 ? -1 : i + 1, len: kept.length };
}

const lines: string[] = [];
const out = (s = "") => { lines.push(s); console.log(s); };

it("measures name matching", async () => {
  const r = rng(20260501);
  const handNames = HAND.map((h) => h.canonical);
  const handSet = new Set(handNames);
  const tableHeader = "| Kind of misspelling | Queries | Top 1 | Top 5 | Top 10 | Not found | Mean results shown |\n|---|---|---|---|---|---|---|";

  const SIZES: readonly (readonly [number, number, boolean])[] = process.env.EVAL_SIZES
    ? process.env.EVAL_SIZES.split(",").map((x) => [Number(x), 30, false] as const)
    : [[500, 150, true], [5000, 75, true], [20000, 30, false]];
  for (const [size, perKind, full] of SIZES) {
    const names = [...handNames, ...universe(r, size - handNames.length, handSet)];
    const norms = names.map(normalizeName);
    await load(names);
    const absentPool = universe(r, 400, new Set(names));

    const queries: Q[] = [];
    for (const kind of KINDS) {
      let made = 0, tries = 0;
      while (made < perKind && tries++ < perKind * 20) {
        const target = names[Math.floor(r() * names.length)]!;
        const q = makeQuery(target, kind, r);
        if (q) { queries.push({ target, q, kind }); made++; }
      }
    }

    const byKind: Record<string, { pipe: Stat; brute: Stat; sub: Stat }> = {};
    const bruteAll: { scores: { name: string; s: number }[]; target: string; kind: string }[] = [];
    for (const k of KINDS) byKind[k] = { pipe: blank(), brute: blank(), sub: blank() };
    for (const { target, q, kind } of queries) {
      const p = await pipelineRank(q, target);
      add(byKind[kind]!.pipe, p.rank, p.len);
      if (!full) continue;
      const sc = bruteScores(q, names, norms);
      bruteAll.push({ scores: sc, target, kind });
      const b = bruteRank(sc, target, MATCH_THRESHOLD);
      add(byKind[kind]!.brute, b.rank, b.len);
      const s = substringRank(q, names, target);
      add(byKind[kind]!.sub, s.rank, s.len);
    }

    out(`\n## ${size.toLocaleString()} records, ${queries.length} queries (${perKind} per kind)\n`);
    const views = full
      ? ([["Search as deployed (`searchPersons`)", "pipe"], ["Ranking only, over every record (no candidate step)", "brute"], ["Baseline: every typed word must appear inside the name", "sub"]] as const)
      : ([["Search as deployed (`searchPersons`)", "pipe"]] as const);
    for (const [label, key] of views) {
      out(`**${label}**\n`); out(tableHeader);
      const all = blank();
      for (const k of KINDS) {
        const s = byKind[k]![key];
        out(`| ${k} | ${s.n} | ${pct(s.h1, s.n)} | ${pct(s.h5, s.n)} | ${pct(s.h10, s.n)} | ${pct(s.n - s.found, s.n)} | ${(s.listLen / Math.max(1, s.n)).toFixed(1)} |`);
        if (k !== "exact") { all.n += s.n; all.h1 += s.h1; all.h5 += s.h5; all.h10 += s.h10; all.found += s.found; all.listLen += s.listLen; }
      }
      out(`| **all misspellings (not "exact")** | ${all.n} | ${pct(all.h1, all.n)} | ${pct(all.h5, all.n)} | ${pct(all.h10, all.n)} | ${pct(all.n - all.found, all.n)} | ${(all.listLen / Math.max(1, all.n)).toFixed(1)} |\n`);
    }

    // Absent people: what does the search return for someone who is NOT in the database?
    const absentQ: string[] = [];
    for (const nme of absentPool.slice(0, 300)) {
      const kinds: VariantKind[] = ["exact", "vowel", "aspiration", "one-letter edit"];
      const q = makeQuery(nme, kinds[Math.floor(r() * kinds.length)]!, r); if (q) absentQ.push(q);
    }
    let any = 0, len = 0, confident = 0; const topScores: number[] = [];
    for (const q of absentQ) {
      const res = await searchPersons({ q }); len += res.length; if (res.length) any++;
      if (full) { const top = bruteScores(q, names, norms)[0]!.s; topScores.push(top); if (top >= 0.9) confident++; }
    }
    out(`**Someone who is not in the database (${absentQ.length} queries):** the search shows at least one result for ${pct(any, absentQ.length)} of them (mean ${(len / absentQ.length).toFixed(1)} results, at most 60 are shown).${full ? ` The best result scores 0.9 or more for ${pct(confident, absentQ.length)}: a different person whose name is almost identical.` : ""}\n`);
    if (!full) {
      const hs0 = blank(); for (const h of HAND) for (const v of h.variants) { const p = await pipelineRank(v, h.canonical); add(hs0, p.rank, p.len); }
      out(`**Hand-written spelling variants (${hs0.n} queries):** top 1 ${pct(hs0.h1, hs0.n)}, top 10 ${pct(hs0.h10, hs0.n)}, not found ${pct(hs0.n - hs0.found, hs0.n)}.\n`);
      continue;
    }

    // Threshold sweep (ranking only, all records), non-exact queries.
    const non = bruteAll.filter((x) => x.kind !== "exact");
    out(`**Match threshold, ranking over every record** (current value ${MATCH_THRESHOLD}):\n`);
    out("| Threshold | Found in top 10 | Mean results for a present person | Absent person: mean results | Absent person: shows at least one |\n|---|---|---|---|---|");
    const absentScores = absentQ.map((q) => bruteScores(q, names, norms));
    for (const th of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7]) {
      let h10 = 0, l = 0; for (const x of non) { const b = bruteRank(x.scores, x.target, th); if (b.rank >= 1 && b.rank <= 10) h10++; l += b.len; }
      let al = 0, aany = 0; for (const sc of absentScores) { const n = sc.filter((x) => x.s >= th).length; al += n; if (n) aany++; }
      out(`| ${th} | ${pct(h10, non.length)} | ${(l / non.length).toFixed(1)} | ${(al / absentScores.length).toFixed(1)} | ${pct(aany, absentScores.length)} |`);
    }
    out();

    // Hand-written variants
    const hs = blank(); const miss: string[] = [];
    for (const h of HAND) for (const v of h.variants) {
      const p = await pipelineRank(v, h.canonical); add(hs, p.rank, p.len);
      if (p.rank < 0 || p.rank > 10) miss.push(`${v} -> ${h.canonical} (${p.rank < 0 ? "not found" : "rank " + p.rank})`);
    }
    out(`**Hand-written spelling variants of ${HAND.length} common names (${hs.n} queries):** top 1 ${pct(hs.h1, hs.n)}, top 5 ${pct(hs.h5, hs.n)}, top 10 ${pct(hs.h10, hs.n)}, not found ${pct(hs.n - hs.found, hs.n)}.`);
    if (miss.length) out(`Missed or below rank 10: ${miss.join("; ")}.`);
    out();

    // Devanagari queries against Latin records
    let dev = 0; for (const d of DEVANAGARI) { const p = await pipelineRank(d.query, d.canonical); if (p.rank >= 1) dev++; }
    out(`**Devanagari query for a name stored in Latin letters (${DEVANAGARI.length} queries):** found ${dev}.\n`);
  }

  writeFileSync("docs/matching-eval-results.md", lines.join("\n"));
});

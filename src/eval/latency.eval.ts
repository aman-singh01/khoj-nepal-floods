import { it } from "vitest";
import { getDb } from "@/db";
import { persons } from "@/db/schema";
import { searchPersons } from "@/lib/repo";
import { normalizeName } from "@/lib/text";
import { GIVEN, SURNAME, rng } from "./names";
it("latency", async () => {
  const db = await getDb(); const r = rng(5); const exp = new Date(Date.now() + 864e6);
  for (const size of [5000, 20000]) {
    await db.delete(persons); const seen = new Set<string>(); const rows: string[] = [];
    while (rows.length < size) { const n = `${GIVEN[Math.floor(r()*GIVEN.length)]} ${["Bahadur","Kumar","Prasad"][Math.floor(r()*3)]} ${SURNAME[Math.floor(r()*SURNAME.length)]}`; const k = n + rows.length; if (!seen.has(k)) { seen.add(k); rows.push(n + " " + String.fromCharCode(97 + (rows.length % 26)).repeat(1)); } }
    for (let i = 0; i < rows.length; i += 500) await db.insert(persons).values(rows.slice(i, i + 500).map((n) => ({ fullName: n, nameNormalized: normalizeName(n), editToken: "x", expiresAt: exp, moderationState: "published" as const })));
    const qs = ["arati shresta", "ramesh paudel", "sunita gurun", "bisnu bhatarai", "kamla khatiwoda", "pemba serpa"]; const t: number[] = [];
    for (let i = 0; i < 30; i++) { const q = qs[i % qs.length]!; const s = performance.now(); await searchPersons({ q }); t.push(performance.now() - s); }
    t.sort((a, b) => a - b); console.log(`LATENCY ${size} records: median ${t[15]!.toFixed(0)} ms, p90 ${t[27]!.toFixed(0)} ms, max ${t[29]!.toFixed(0)} ms`);
  }
}, 600000);

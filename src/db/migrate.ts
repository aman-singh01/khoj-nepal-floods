/**
 * Apply the schema to the configured database.
 *
 *   npm run db:migrate
 *
 * Safe to run repeatedly - every statement in ddl.ts is idempotent.
 */
import "./load-env";
import { DDL } from "./ddl";
import { nameKeys } from "../lib/text";

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  const usePglite = !url || url === "pglite" || url.startsWith("pglite:");

  if (usePglite) {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir =
      url && url.startsWith("pglite:") ? url.slice("pglite:".length) : "./.pglite";
    const pg = new PGlite(dir === "memory" ? undefined : dir);
    await pg.exec(DDL);
    const todo = await pg.query<{ id: string; name_normalized: string }>(
      "SELECT id, name_normalized FROM persons WHERE name_latin = '' AND name_normalized <> ''",
    );
    for (const r of todo.rows) {
      await pg.query("UPDATE persons SET name_latin = $1 WHERE id = $2", [nameKeys(r.name_normalized).nameLatin, r.id]);
    }
    if (todo.rows.length) console.log(`Filled name_latin for ${todo.rows.length} records.`);
    await pg.close();
    console.log(`Schema applied to embedded PGlite (${dir}).`);
    return;
  }

  const postgres = (await import("postgres")).default;
  const sql = postgres(url!, { max: 1 });
  await sql.unsafe(DDL);
  const todo = await sql<{ id: string; name_normalized: string }[]>`
    SELECT id, name_normalized FROM persons WHERE name_latin = '' AND name_normalized <> ''`;
  for (const r of todo) {
    await sql`UPDATE persons SET name_latin = ${nameKeys(r.name_normalized).nameLatin} WHERE id = ${r.id}`;
  }
  if (todo.length) console.log(`Filled name_latin for ${todo.length} records.`);
  await sql.end();
  console.log("Schema applied to Postgres.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

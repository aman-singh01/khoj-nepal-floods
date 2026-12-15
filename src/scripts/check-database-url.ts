/**
 * Check that DATABASE_URL is usable, without printing it. The scheduled pull runs this first so
 * a bad secret fails loudly with a reason, instead of every write failing later:
 *
 *   npm run db:check-url
 */
import "@/db/load-env";
import { databaseUrlProblems } from "@/lib/db-url";

const problems = databaseUrlProblems(process.env.DATABASE_URL);
if (problems.length > 0) {
  console.error(`DATABASE_URL ${problems.join("; ")}.`);
  process.exit(1);
}
console.log("DATABASE_URL looks like a valid Postgres URL.");

/**
 * What is wrong with a DATABASE_URL value, described without ever repeating the value (it holds
 * a password, and the logs of a public repository are public). Empty means it looks usable.
 */
export function databaseUrlProblems(raw: string | undefined | null): string[] {
  const value = (raw ?? "").trim();
  if (!value) {
    return ["is empty or not set, so a pull would quietly use a throwaway embedded database"];
  }
  if (value === "pglite" || value.startsWith("pglite:")) {
    return ["points at the embedded test database, not a hosted Postgres"];
  }

  const problems: string[] = [];
  if (/^["']/.test(value) || /["']$/.test(value)) {
    problems.push("is wrapped in quote characters; paste only the value, without quotes");
  }
  if (/^DATABASE_URL\s*=/i.test(value)) {
    problems.push('starts with "DATABASE_URL="; paste only the value');
  }
  if (/\s/.test(value)) problems.push("contains spaces or line breaks");
  if (problems.length > 0) return problems;

  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
      problems.push(`uses "${url.protocol}" but must start with postgres:// or postgresql://`);
    }
  } catch {
    problems.push("is not a valid URL");
  }
  return problems;
}

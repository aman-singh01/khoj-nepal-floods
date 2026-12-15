import { lt } from "drizzle-orm";
import { getDb } from "@/db";
import { persons } from "@/db/schema";

/**
 * Delete records whose `expires_at` has passed (RECORD_TTL_DAYS after creation).
 * Notes, reports and the like are removed with them (ON DELETE CASCADE).
 *
 * Opt-in: nothing calls this unless the operator schedules `/api/retention/purge`,
 * because deleting a missing person's record is a policy decision (see SECURITY.md).
 * Photos stored in object storage are not deleted by this function.
 */
export async function purgeExpired(now: Date = new Date()): Promise<{ deleted: number }> {
  const db = await getDb();
  const rows = await db.delete(persons).where(lt(persons.expiresAt, now)).returning({ id: persons.id });
  return { deleted: rows.length };
}

/**
 * ACHIEVEMENT DUPLICATE KEY — SHARED, DETERMINISTIC
 * ---------------------------------------------------------------------------
 * The write path (POST /api/achievements) already refuses an exact duplicate
 * with 409: same student + same category + case/space-insensitive-equal
 * title, eventName and eventDate (see findDuplicate in
 * modules/achievements/achievement.controller.ts).
 *
 * The leaderboard applies the SAME rule again at aggregation time as a
 * belt-and-braces guard: if two identical Approved rows ever exist in the
 * store (legacy import, manual seed, migration bug), the points are counted
 * exactly ONCE. The earliest-verified row wins; later duplicates are skipped.
 *
 * This util deliberately replicates the controller's normalisation instead of
 * importing from the controller so the write path stays byte-for-byte
 * unchanged; the two rules are asserted equal by
 * src/tests/leaderboard-step6.test.ts.
 */

/** Case-insensitive, whitespace-collapsed comparison form of one field. */
export function normalizeAchievementField(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Stable dedupe key for one achievement row, scoped to its student. */
export function achievementDedupeKey(row: {
  student?: unknown;
  category?: unknown;
  title?: unknown;
  eventName?: unknown;
  eventDate?: unknown;
}): string {
  return [
    String(row.student ?? ''),
    String(row.category ?? ''),
    normalizeAchievementField(row.title),
    normalizeAchievementField(row.eventName),
    normalizeAchievementField(row.eventDate),
  ].join('|');
}

/**
 * From a list of rows belonging to ONE student, keep the FIRST occurrence of
 * each dedupe key. Callers must pass rows in a deterministic order (the
 * leaderboard sorts by verifiedAt ASC, then _id ASC) so the surviving row is
 * always the same one across requests and processes.
 */
export function dedupeAchievementRows<T extends { student?: unknown; category?: unknown; title?: unknown; eventName?: unknown; eventDate?: unknown }>(
  rows: T[]
): T[] {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const row of rows) {
    const key = achievementDedupeKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(row);
  }
  return kept;
}

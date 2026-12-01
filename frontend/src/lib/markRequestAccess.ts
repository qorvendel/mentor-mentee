/**
 * UI-side reflection of the server's mark update-request policy.
 *
 * Backend `internal-marks.routes.ts` allows only FACULTY, HOD and ADMIN to
 * list or raise correction requests; the controller additionally refuses
 * STUDENT callers explicitly. Students see marks read-only and must ask their
 * mentor/HOD to raise a correction. Keeping this rule in a tiny pure helper
 * lets the UI respect the existing authorization without changing the API.
 */
export function canManageMarkUpdateRequests(viewOnly: boolean, role?: string | null): boolean {
  return !viewOnly && role !== 'STUDENT';
}

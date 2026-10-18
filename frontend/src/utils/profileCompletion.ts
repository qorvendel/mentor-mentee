/**
 * Profile-completion truth helpers for a student record.
 *
 * The backend is the single source of truth for completion
 * (`backend/src/utils/profile-completion.util.ts`). The student detail endpoint
 * `GET /api/students/:id` reports it with these keys:
 *
 *   - `profile_completed`              0 | 1   — the stored onboarding-wizard flag
 *   - `profile_completion_percentage`  0..100  — the shared four-bucket calculation
 *   - `profile_completion_missing`     string[]— the bucket labels still outstanding
 *
 * It does **not** return a camelCase `profileCompleted` key. Reading
 * `profile.profileCompleted` here is exactly the bug that made a completed
 * profile render "Incomplete" (regressed once before — see PROJECT_PROGRESS.md).
 * `profileCompleted` is still accepted as a fallback for the `/auth/me` shape
 * (that payload *is* camelCase), so both shapes resolve through one function.
 *
 * No percentage is ever invented: when the server supplies no number (older
 * payloads) only the Complete / Incomplete state is exposed via `hasPercent`.
 */
export interface ProfileCompletionView {
  /** True when every required bucket is satisfied (or the wizard flag is set). */
  complete: boolean;
  /** 0..100. Forced to 100 when the flag is set; 0 when nothing is known. */
  percent: number;
  /** False when the payload carried no numeric percentage (state-only display). */
  hasPercent: boolean;
  /** Server-provided bucket labels still outstanding (empty when complete). */
  missing: string[];
}

export const getProfileCompletion = (
  profile: any | null | undefined
): ProfileCompletionView => {
  const flag =
    profile?.profile_completed === 1 ||
    profile?.profile_completed === true ||
    profile?.profileCompleted === true;

  const raw = profile?.profile_completion_percentage;
  const hasRaw = typeof raw === 'number' && !Number.isNaN(raw);
  const percent = flag ? 100 : hasRaw ? Math.max(0, Math.min(100, raw)) : 0;
  const complete = flag || percent >= 100;
  const missing: string[] = Array.isArray(profile?.profile_completion_missing)
    ? profile.profile_completion_missing.filter((m: unknown) => typeof m === 'string')
    : [];

  return { complete, percent, hasPercent: hasRaw || flag, missing };
};

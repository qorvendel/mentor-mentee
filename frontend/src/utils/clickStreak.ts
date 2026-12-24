/**
 * Framework-agnostic tracker for "N clicks within a sliding time window"
 * gestures, e.g. the hidden Profile icon -> About Us shortcut.
 *
 * Time is injected into `click()` so the behaviour can be unit tested without
 * a DOM, a router, timers or fake clocks. Keeping the gesture state here also
 * means the Navbar only needs a single ref plus explicit resets; there are no
 * component timers to leak under React StrictMode.
 */
export const PROFILE_GESTURE_CLICKS = 4;
export const PROFILE_GESTURE_WINDOW_MS = 2_000;

export interface ClickStreakTracker {
  /** Registers a click; returns true only when the streak just completed. */
  click(now?: number): boolean;
  /** Discards a partial streak (unrelated interaction, route change, ...). */
  reset(): void;
}

export function createClickStreakTracker(
  requiredClicks: number = PROFILE_GESTURE_CLICKS,
  windowMs: number = PROFILE_GESTURE_WINDOW_MS
): ClickStreakTracker {
  let clicks: number[] = [];

  return {
    click(now: number = Date.now()): boolean {
      // A clock moving backwards (suspended device, manual clock change) must
      // invalidate the streak rather than silently extending the window.
      if (clicks.length && now < clicks[clicks.length - 1]) {
        clicks = [];
      } else if (clicks.length && now - clicks[0] > windowMs) {
        // The window is measured from the FIRST click of the streak, so four
        // clicks spread over more than two seconds can never complete it.
        clicks = [];
      }

      clicks.push(now);

      if (clicks.length >= requiredClicks) {
        // Consume the streak immediately. A fifth or sixth rapid click starts
        // a fresh streak instead of re-firing the gesture.
        clicks = [];
        return true;
      }
      return false;
    },

    reset(): void {
      clicks = [];
    },
  };
}

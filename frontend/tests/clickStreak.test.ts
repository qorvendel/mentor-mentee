import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILE_GESTURE_CLICKS,
  PROFILE_GESTURE_WINDOW_MS,
  createClickStreakTracker,
} from '../src/utils/clickStreak.js';

describe('Profile icon -> About Us gesture', () => {
  it('is defined as four clicks within two seconds', () => {
    assert.equal(PROFILE_GESTURE_CLICKS, 4);
    assert.equal(PROFILE_GESTURE_WINDOW_MS, 2_000);
  });

  it('fires only on the fourth consecutive click', () => {
    const streak = createClickStreakTracker();

    assert.equal(streak.click(0), false);
    assert.equal(streak.click(100), false);
    assert.equal(streak.click(200), false);
    assert.equal(streak.click(300), true);
  });

  it('does not re-fire on a fifth or sixth rapid click', () => {
    const streak = createClickStreakTracker();

    [0, 100, 200, 300].forEach((time) => streak.click(time));
    assert.equal(streak.click(400), false);
    assert.equal(streak.click(500), false);
    assert.equal(streak.click(600), false);
    assert.equal(streak.click(700), true, 'a fresh four-click streak still works');
  });

  it('resets when the window expires from the first click', () => {
    const streak = createClickStreakTracker();

    assert.equal(streak.click(0), false);
    assert.equal(streak.click(900), false);
    assert.equal(streak.click(1_700), false);
    // 2_100 - 0 = 2_100ms > 2_000ms, so this click starts a new streak.
    assert.equal(streak.click(2_100), false);
    assert.equal(streak.click(2_200), false);
    assert.equal(streak.click(2_300), false);
    assert.equal(streak.click(2_400), true);
  });

  it('accepts a streak that completes exactly at the window boundary', () => {
    const streak = createClickStreakTracker();

    assert.equal(streak.click(0), false);
    assert.equal(streak.click(500), false);
    assert.equal(streak.click(1_000), false);
    assert.equal(streak.click(2_000), true);
  });

  it('discards a partial streak on an unrelated interaction', () => {
    const streak = createClickStreakTracker();

    assert.equal(streak.click(0), false);
    assert.equal(streak.click(100), false);
    streak.reset(); // unrelated click / keydown / route change
    assert.equal(streak.click(200), false);
    assert.equal(streak.click(300), false);
    assert.equal(streak.click(400), false);
    assert.equal(streak.click(500), true);
  });

  it('discards a streak when the clock moves backwards', () => {
    const streak = createClickStreakTracker();

    assert.equal(streak.click(1_000), false);
    assert.equal(streak.click(1_100), false);
    assert.equal(streak.click(900), false); // clock jump invalidates the streak
    assert.equal(streak.click(1_000), false);
    assert.equal(streak.click(1_100), false);
    assert.equal(streak.click(1_200), true);
  });
});

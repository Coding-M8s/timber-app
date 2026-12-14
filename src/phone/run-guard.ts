/**
 * A sheet that replaces another in place (the pull request sheet over the Branch sheet) can land its Run button under
 * a finger that is still tapping, such as the second half of a double tap (issue 807). Run ignores a press this soon
 * after the sheet first drew.
 */
export const RUN_GUARD_MS = 400;

/** Whether a press of Run at `now` is too soon after the sheet drew at `drawnAt` (both from `performance.now()`). */
export const runTooSoon = (drawnAt: number, now: number): boolean => now - drawnAt < RUN_GUARD_MS;

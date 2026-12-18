# Two flaky browser tests: the commit box in a short window, and a Board card's "+7 more" (issue 1026)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, Google Chrome 157.0.8103.78, and WebKitGTK through `WebKitWebDriver` on an Xvnc display (`xvfb-run` is not installed here; Xvnc was started for the WebKit runs and stopped after).

Both tests failed in CI run 50382518597, first attempt, and passed on rerun. Both passed locally before this change, so 20 passes in a row alone prove nothing here. The proof is the forced orders below, which fail before the change and pass after. No failing CI-like run was reproduced locally for either test; each cause is shown by forcing the order of events that CI's slowness can produce.

## Shared shape

`page.click` in `tests/support/browser.ts` measures the element, scrolls it into view, sleeps 30 ms, then presses at the measured point, in separate round trips. When the element moves in between, the press lands elsewhere, no click happens, and the next `until` gives up after about 5 seconds. `tests/support/browser.ts` is not changed: each test's cause is fixed where it is.

## Cause 1: the commit box (`tests/commit-box-browser.test.ts`, "in a short window the box stops at its limit...")

`fit()` in `src/mainview/components/fitted-message-box.ts` sets the message box to `height: auto` and reads `scrollHeight`. While it is collapsed, the part it is pinned in (`.side-panel-pinned`, which scrolls in a 480 px window) is shorter, so the browser clamps its `scrollTop` to 0. The box's ResizeObserver calls `fit()` in the first frame after the message is set (the scrollbar that appears narrows the box). If the click's `scrollIntoView` ran before that frame, the scroll was undone, the Commit button moved from y=340 back to y=435, and the press missed. The same loss happens to a person typing in a short window. The fix: `fit()` keeps the `scrollTop` of the box's scrolled ancestors across its measure.

- New test "in a short window, changing the message leaves the pinned part scrolled where it was", added before the change to `fit()`: `bun run test tests/commit-box-browser.test.ts --parallel=1` printed `Expected: 104`, `Received: 0` and `1 fail` (7 pass). After the change: 8 pass, 0 fail.
- Forced order, a temporary probe (not committed): in one evaluate, set the message with `setCommitMessage`, await a microtask so the render has run, `scrollIntoView({ block: "nearest" })` the Commit button, measure it; then `clickAt` that point and wait for `.commit-box [role=alert]`. Without the change to `fit()`: 0 of 20 passed (every one "Never happened", pinned `scrollTop` 0 at the end). With it: 20 of 20 passed.
- A first version of the probe did not await the render, so it measured the button before the message had changed the layout; it failed 20 of 20 with and without the fix and is not evidence. Only the version above is.

## Cause 2: the Board card (`tests/issue-labels-more-browser.test.ts`, "a Board card with ten labels shows three and "+7 more"...", WebKit job)

`.issue-card` has `content-visibility: auto; contain-intrinsic-size: auto 96px` (`src/mainview/components/IssueViews.css`). Right after the Board shows (here, after the List was shown first), each card is 117 px high (96 plus padding and border). About 70 to 170 ms later each grows to its own height (143 px, 120 px without a milestone), and the cards below move down. The test's first wait ends on that first draw, so a press at the measured point can land after the move. The fix is in the test only: after marking the cards, `showView` for the Board scrolls #41's button into view and waits for the cards in view to be drawn in full (the last child of each ends inside its card). A card out of view stays at 117 px, so only cards in view count.

- Frame log (WebKit, the real test order, a temporary probe): card heights 117,117,117,117,117, button top 544; then heights 143,120,143,143,143, button top 573 (29 px). No DOM node, class, or store state changed between.
- Control: with `content-visibility: visible !important` injected, the heights were 143,120,143,143,143 from the first frame and nothing moved.
- Settled condition, in the same probe: false on the first draw, true after the cards grew.
- Forced order on WebKit (temporary probe, not committed): show the List, then the Board; record #41's button position in the first frame it exists; wait until the cards are settled; then `clickAt` the recorded point. 4 of 4 runs: the settled condition was false at the first frame, the point had moved 29 px, the element at it was `issue-card-title`, and the wait for ten labels failed with "Never happened: ten", the same error as CI. A first probe that took its measure after a WebDriver round trip found the cards already settled and did not fail; it is not counted.
- With the change, `showView` ends only after the cards in view are settled and the click's own scroll is a no-op, so the press lands where the button is.

## Runs, one after the other, one worker, nothing else running

- `bun run test tests/commit-box-browser.test.ts --parallel=1` in Chrome, 20 times: 20 runs passed, 0 failed (8 tests each).
- `bun run test tests/issue-labels-more-browser.test.ts --parallel=1` in Chrome, 20 times: 20 passed, 0 failed (3 tests each).
- `DISPLAY=:97 bun run test:webkit tests/issue-labels-more-browser.test.ts` on WebKit, 20 times: 20 passed, 0 failed.
- `bun run test tests/webkit-tests.test.ts --parallel=1`: 2 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no issues in 3 changed files.

## Not run

The full suite (CI runs it), the desktop app, Windows, macOS, and the other 70 or so test files that use `page.click`.

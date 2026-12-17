# The phone's Workspace list in full color (issue 912)

Run on Linux x64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, Timber 0.5.2, and
Playwright's headless Chromium 1248, one test worker at a time:

- `bun run test tests/phone-colors-browser.test.ts tests/phone-action-params.test.ts tests/phone-bridge.test.ts tests/phone-rows.test.tsx tests/phone-appearance.test.ts --parallel=1`:
  201 pass, 0 fail.
- `bun run test tests/phone-commit-screens.test.tsx tests/phone-socket-engine.test.ts --parallel=1`:
  68 pass, 0 fail.
- `bun run test tests/phone-live-changes-browser.test.ts --parallel=1`: 6 pass,
  0 fail. A header color set on the desktop showed on the phone page 85 ms
  later, and one picked on the phone reached the window.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed
  files.
- The changed lines hold no em dash (searched the diff for U+2014).

`tests/phone-colors-browser.test.ts` was then changed to wait for the sheet and
not for a fixed time, and passed alone: 13 pass, 0 fail.

`tests/phone-socket-engine.test.ts` failed once with four workers, in "sending
files is a write with a short wait", which this change did not touch. The cause:
connecting had the same time limit as a request, so a test that gave a request
100 ms gave the connection 100 ms too. Connecting had its own limit for a
while (`connectTimeoutMs`), and the file passed: 53 pass, 0 fail. The rebase
onto `main` dropped it: `main` now runs these tests on a clock of their own
(`ManualClock`), which fixes the same failure.

After the review (the back gesture and the swallowed click tested, a repository's
color read out, a tag or color saved within 15 seconds), with `bun run typecheck`
and the Fallow audit clean again:

- `bun run test tests/phone-colors-browser.test.ts tests/phone-color-sheet.test.tsx tests/phone-socket-engine.test.ts tests/phone-handlers.test.ts tests/phone-protocol.test.ts --parallel=1`:
  104 pass, 0 fail.
- `bun run test tests/phone-colors-browser.test.ts tests/phone-press.test.ts tests/phone-worktree-colors.test.ts tests/phone-demo-engine.test.ts tests/phone-action-screens.test.tsx --parallel=1`:
  54 pass, 0 fail.

After the rebase onto `main` at b3929463 (the issues board, workflows, Chops,
reopening where you left off, and the other phone work since), on the same
machine with Chrome 157, one worker:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-action-params.test.ts tests/phone-bridge.test.ts tests/phone-handlers.test.ts tests/phone-demo-engine.test.ts --parallel=1`:
  273 pass, 0 fail.
- `bun run test tests/phone-rows.test.tsx tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx tests/webkit-tests.test.ts tests/phone-screens-browser.test.ts --parallel=1`:
  74 pass, 0 fail.
- `bun run test tests/phone-color-sheet.test.tsx tests/phone-appearance.test.ts tests/phone-protocol.test.ts tests/desktop-requests.test.ts tests/phone-colors-browser.test.ts --parallel=1`:
  64 pass, 1 fail: `main` now says "the repository, group, arena, or tag is
  no longer there" (issue 891), and the sheet uses those words. With the test
  following them, `tests/phone-color-sheet.test.tsx` alone: 10 pass, 0 fail.
- `bun run test tests/phone-colors-browser.test.ts --parallel=1`, twice more:
  18 pass, 0 fail each time.
- `bun run test tests/phone-actions-browser.test.ts --parallel=1`: 23 pass,
  0 fail. `bun run test tests/phone-commit-browser.test.ts --parallel=1`: 5
  pass, 0 fail. The demo now lists api-server, in the group Clients, before
  timber, as the sidebar does, so these find timber's header and the new
  worktree's row by path.
- `bunx --no-install fallow audit --base origin/main --format json` first
  failed on cognitive complexity 16 in `App` and `WorkspaceScreen` (one hook
  and one `&&` more than `main`). The theme and the colors now come from one
  hook (`usePhoneLooks`), and the sheet from `ColorSheetHost`. The press's
  start rule (`startsPress`) and a save's outcome (`saveOutcome`) moved into
  plain functions with unit tests, so no new function of 5 or more branches is
  run only by a browser test. Then:
  `bun run test tests/phone-color-sheet.test.tsx tests/phone-press.test.ts tests/phone-colors-browser.test.ts --parallel=1`:
  34 pass, 0 fail; `bun run check:fallow:quick`: no issues; the audit: verdict
  pass, no complexity, dead code, or duplication introduced.
- CI's screenshot of the demo's Workspace (Chrome 158) changed as meant: the
  group Clients and api-server first, the timber header and the rows tinted,
  each repository's Issues row untinted under its header.
  `tests/screens/phone-workspace.png` is CI's `phone-workspace.now.png` from
  run 50440635121.

- Not tried: a real iPhone or Android phone (the press and hold, the
  browser's own long press, TalkBack, and VoiceOver), WebKit, Windows, macOS,
  and the full suite, which is left to CI.

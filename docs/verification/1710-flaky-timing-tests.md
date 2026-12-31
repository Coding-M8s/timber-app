# Flaky timing tests on CI (issues 1710 and 1712)

Run on Windows 11 Home x64 (10.0.26300, 8 cores) with Bun 1.4.5 and Git 2.50.1.windows.1, and for the phone test in
WSL Ubuntu on the same machine with the pinned Chrome for Testing 159.0.8154.112 (`bun scripts/fetch-chrome.ts`,
`CHROME_BIN` set to it). "Under load" means 10 busy-looping `bun -e` processes on Windows, or 8 busy shell loops in
WSL, while the tests ran.

## mergeLines, "agrees with git merge-file on small random texts"

- Before: `bun test tests/structural-merge-lines.test.ts` took 9.3 s for this test on an idle machine (CI's
  `test-windows` saw 31 to 32 s). Almost all of it is the 400 `git merge-file` processes, one after another.
- After: the 400 cases are made first, the same ones from the same seed, and Git runs 8 at a time.
  `bun test --timeout=30000 tests/structural-merge-lines.test.ts`: 7 pass, 0 fail, in 2.2 s, three runs.

## The mock engine's change reports, "reports a change of the repository at the set rate, and stops when asked"

- Reproduced: a 50 ms block of the event loop 2 ms after the reports start (a `setTimeout` busy loop added to a copy
  of the old test) fails it with `Expected: >= 2, Received: 1` at 56 ms, as CI's 57 ms failure did.
- After: the test waits for two reports, checks they took at least 15 ms (two 10 ms steps, with room for an early
  timer), and that none come after the stop. The same injected block: 3 pass, 0 fail. The next test in the file
  waits the same way.

## Clean up merged, "a session started after the preview does not stop its removal, ..."

- CI's failure was at line 429: the first worktree was not removed, because its preview had expired too. The test
  gave previews 150 ms and the first removal 100 ms, so a pause of 50 ms anywhere before the first check failed it.
- Reproduced: `await Bun.sleep(60)` before `cleanUpMerged` in the old test fails it.
- After: previews keep their ten minutes, and the clock is moved an hour on (`setSystemTime`) when the second
  removal starts, so the first is checked in time and the other two expire. With `await Bun.sleep(300)` injected at
  the same place: pass. `bun test tests/clean-up-merged.test.tsx`: 34 pass, 0 fail, three runs.

## ConPTY, "close ends the shell and what it started"

- The test read the process table with Windows PowerShell's `Get-CimInstance Win32_Process`: about 0.35 s idle
  here, a second or more on a cold runner, and on CI's failing run the `killAll` twin took 9.7 s with one or two
  such reads. The close test reads it in a loop of up to 15 s, after up to 16 s of waits for output, inside a 30 s
  limit.
- After: the table is read in this process with `windowsProcesses()` (src/bun/windows-processes.ts), in
  milliseconds. With JUnit timings, `close` went from 0.92 s to 0.35 s and `killAll` from 0.79 s to 0.17 s.
- Found on the way: with the fast table, under load, the close came while the ping was still starting, and 4 of 6
  runs left `PING.EXE` running after `close` (its `cmd.exe` ended; the process tree can no longer be followed from
  it). The old test never got there that soon. The test now waits for the ping's own output (127.0.0.1 shown three
  times: the echo, then the ping's first lines) before it closes. The app's side, a child left running when a
  terminal is closed while that child starts, is not fixed here; its follow-up issue is named in the pull request.
- The old test under the same load: the close and killAll tests took 34.4 s together, against 30 s for each.
- A child is matched to its shell as `processTree` does: one that started before the process whose id it names as
  parent is not its child. Without that, a ping left by an earlier run, whose parent id a new cmd.exe had been
  given, was counted once.
- Under load: `bun test --timeout=30000 tests/terminals-windows.test.ts -t "ends the shell"`, 10 runs: 10 pass.
  The whole file, 10 runs under load: the close and killAll tests passed every time; one run failed
  "on Windows' own ConPTY, PowerShell keeps non-ASCII text that it captures or pipes from Git (issue 1371)" at 14.9 s,
  a test this change does not touch.

## The four Windows tests together

- `bun test --timeout=30000 tests/structural-merge-lines.test.ts tests/mock-announce-changes.test.ts
  tests/clean-up-merged.test.tsx tests/terminals-windows.test.ts`, 10 runs with the final tests, while the phone
  runs below loaded WSL: the tests of this change passed in every run. One run failed two other tests of
  tests/terminals-windows.test.ts, "on node-pty's ConPTY, PowerShell keeps non-ASCII text that it captures or pipes
  from Git (issue 1371)" at 10.4 s and "the PowerShell that takes over from an ended agent starts with UTF-8
  encodings too (issue 1371)" at 10.9 s, which this change does not touch.

## Phone arena, "a press and hold on an attempt opens its tag sheet, whose moves are off and say why" (issue 1712)

- It skips on Windows here (no Chrome found), so it was run in WSL Ubuntu.
- `middleOf` in tests/support/phone-press.ts scrolls the row into view and the finger goes down at once. A press
  ends on any scroll of the list (`pressed` in src/phone/move-drag.ts), and the scroll's event comes with a later
  frame. Logging the page's events showed that scroll on every hold of the arena tests, just before `pointerdown`.
- Reproduced: dispatching a `scroll` event on `.workspace-list` right after the finger goes down fails both
  orientations with "Never happened: the press and hold was heard" after 6.0 and 6.2 s, as CI's `test (3/8)` did
  after 6.6 s.
- Not reproduced naturally: the old helper, with the event log, 30 runs of the three files that press and hold
  under load: 30 pass, and in all 510 holds the scroll came before `pointerdown`. The cause above is the one that
  gives CI's failure exactly; a row drawn again or moved under the point would give the same failure, so the fix
  covers both.
- After: the point is read after two animation frames, as `middle` in tests/support/browser.ts does for the desktop
  page, again until two readings agree and `elementFromPoint` is inside the element.
  `bun test --timeout=90000 tests/phone-arena-browser.test.ts tests/phone-color-sheet-browser.test.ts
  tests/phone-live-changes-browser.test.ts`, 30 runs under load: 30 pass, 0 fail (31 tests each). The two-frame
  version alone had passed 30 of 30 the same way.
- CI: the reruns of the `test` shard that runs this file are recorded in the pull request.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 5 changed files.
- After rebasing on origin/main (5cae22cc): the four Windows test files together, 64 pass, 0 fail; `bun run
  typecheck`: no errors.
- Not tried: the full suite, macOS, CI's runners (see the pull request's checks).

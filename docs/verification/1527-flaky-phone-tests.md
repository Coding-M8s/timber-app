# Six flaky phone browser tests (issue 1527)

Run on GitHub's `ubuntu-24.04` runners with Bun 1.4.4 and Chrome for Testing 159.0.8154.112, and on a Linux x64
laptop with Bun 1.4.5 and Git 2.43. Repeated runs were on the runners only, at most four jobs at once, from temporary
branches that are deleted.

## Causes

| Failure | Cause | Could a person meet it |
| --- | --- | --- |
| Terminal, "the newest line went out of view" | After the keyboard made the screen shorter, xterm's own text field stayed on the row the cursor was at, 280px under the screen. The swipe scrolled that blank room and never reached the history. | Yes. Fixed in the app (`.terminal-host` clips what hangs under the screen). |
| Terminal, "the newest line came back with the taller pane" (found here, the same test) | The test could start its swipe on the screen from before the keyboard: that screen stands over the keys too. The first move then went into the history, and the taller pane rightly kept the line read. | Only as designed: a swipe made while the keyboard is still coming up keeps the line it reached. Fixed in the test. |
| Dictation, "the line over the keys showed again" | The test fired words after a tap on the microphone without waiting for it to listen. A start waits for the last recognition to end, so the words went to the stopped one. | No. The screen says "Starting the microphone." then. Fixed in the test. |
| Screens, "Timber Light: System follows the phone..." | Disconnect loads the page again on an iPhone tab. The test read styles of Welcome while the new page had drawn nothing. | No. Fixed in the test. |
| History, "a page that fails keeps the list..." | Chrome said the end of the list was in view after its watch was let go, so the failed page was asked again by itself. | Yes. Fixed in the app (`src/phone/use-commit-history.ts`). |
| Swipe, after a pinch the line read had moved by 32 lines | The redraw is long enough to yield between its writes. A resize heard then read the reset, half-written screen as the place the person was at, and took them to the newest lines. | Yes. Fixed in the app (`src/phone/mirror.ts`, `src/phone/terminal-wrapped.ts`). |
| Select, "bravo-charlie is not on the screen" | The test waited for words the screen already showed, so it looked for them while the new output was still being drawn. | No. Fixed in the test. |

Neither of the last two comes from pull request 1525's change to the test server (kept build files): both causes are
shown without it.

The recording of issue 1506 names the screens test (run 52413744517, line 411, in its shard's log).

## Before the fix

Temporary tracing in the page, on the ten files of issue 1507's comparison (run 52420602688), 72 runs, 14 failed:

- "newest line went out of view": 8. In the three traces read, `scrollHeight` stayed 664 over a 24-row screen.
- "line over the keys showed again": 3. Both traces read show the start waiting for the last end.
- "newest line came back with the taller pane": 1.
- `phone-terminal-select-browser`, "bravo-charlie is not on the screen": 2.

The history file's failing test alone, 150 times in a row, twelve times over (run 52424835425): 3 of 1800 failed,
each trace with a notice for a removed end of list right before the second request.

The pinch test alone, repeated (run 52440667018), half with pull request 1525's change: of the 500 repeats whose
counts were printed, 1 failed, with `Received: 32`. Its trace shows the second redraw starting on an empty screen.

With the first four causes fixed, the ten files 103 times with tracing (run 52431184600): one failure, "newest line
came back with the taller pane", whose trace gave its cause.

## Without the fix

- `the keyboard leaves nothing to scroll to under a screen it made shorter (issue 1527)`, new: without the CSS change,
  "Never happened: the pane ended where the screen does".
- `a page that fails keeps the list, says why, and works after Try again`, with a late notice added: without the hook's
  change, the failed page's message is gone.
- The dictation test as it was, with the last recognition's end held back: "Never happened: the line over the keys
  showed again". As it is now: passes.
- The swipe test with the keyboard put up after the second move: "Never happened: the newest line came back with the
  taller pane".
- `a pinch keeps the place also where its redraw takes long enough ... (issue 1527)`, new, with xterm made to yield
  between its writes: without the fix, `Expected: <= 1`, `Received: 97`.
- The select test with its new output held back 200ms: the old wait passes on the old screen and the test fails
  further on; the new wait passes.
- Disconnect on an iPhone tab, the page read in a loop: there is a state with the new page and no `.welcome`.

## After the fix

- First four causes fixed: #1507's ten files with the screens and history files, 50 runs in a row (run 52436395147),
  each 113 pass, 0 fail.
- All six fixed: those twelve files and the swipe file, 50 runs in a row (run 52443551901), each run twice, as the branch is
  and with pull request 1525's change: 50 of 50, 117 pass, 0 fail both times.
- Laptop: `bun run test` on the terminal, swipe, pinch, sideways, tap, kept-typing, direct-typing, theme, appearance,
  and stylesheet test files: 211 pass, 0 fail. Screens, dictation, files-search, home-screen, places-return, and page
  files: 50 pass, 0 fail. History browser and screens files: 15 pass, 0 fail. The terminal file after the last
  change: 20 pass, 0 fail. After the swipe and select changes, the swipe, pinch, terminal, sideways, tap, typing,
  wrap, and mirror test files: 415 pass, 0 fail (31 files).
- `bun run typecheck`: no errors.
- `bun run check:build`, after the rebase onto `origin/main` (9d87fd6f): builds, no Vite warning.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed files.

## Not tried

The full suite on the laptop, WebKit, macOS, Windows, and an iPhone.

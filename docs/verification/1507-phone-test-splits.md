# Phone browser tests: the same checks in less time (issue 1507)

Run on Linux x64 with Bun 1.4.5 on the laptop, and on GitHub's `ubuntu-24.04` runners with `google-chrome`.

## What changed

- The six slowest phone browser files with independent parts are 13 files, so a change can run one part.
- `phone-orchestration-plan-browser.test.ts` no longer sleeps 700 ms before each of its 18 presses. Only Approve and
  Send back have a press guard, and it reads `performance.now()`, so those move the page's clock past it.
- No app source changed. No test was removed or skipped, and every check still runs in the browser.
- Test bodies are otherwise the same, but for helpers where an imported `let` cannot be assigned (`holdParts`,
  `usePhone`, `hideInput`) and `decide` in the plan file.

## Tests and assertions

Counted from JUnit reports of CI runs, before and after. Test names match one for one.

| Before | Tests / assertions | After |
| --- | --- | --- |
| direct-typing | 25 / 91 | direct-typing 14 / 42, kept-typing 5 / 16, key-row 6 / 33 |
| terminal-input | 21 / 128 | terminal-input 12 / 87, terminal-microphone 9 / 41 |
| colors | 18 / 112 | colors 3 / 27, color-sheet 15 / 85 |
| sideways | 13 / 106 | sideways 7 / 95, sideways-terminal 6 / 11 |
| places | 13 / 48 | places 5 / 14, places-return 8 / 34 |
| pinch | 6 / 56 | pinch 3 / 28, swipe 3 / 28 |
| orchestration-plan | 11 / 32 | unchanged |

## Where the time went

A temporary, instrumented CI run of the 61 phone browser files on `main` (run 52407025052, 1201 s of wall time). The
figures are time summed inside each operation, across tests that run at once.

| Operation | Time | Calls |
| --- | --- | --- |
| waiting for the page to show something | 315 s | 4681 |
| taps, most of it waiting for frames | 230 s | 2629 |
| page loads | 158 s | 481 |
| fixed sleeps | 100 s | |
| opening tabs, emulating a phone, closing tabs | 157 s | |
| building the page, stopping Chrome | 29 s | |

Tried in the shared harness and not kept, so `tests/support/browser.ts` is unchanged:

- A tab prepared ahead of the next test: about 3% slower in an A/B on the same runner. The runner is short of CPU.
- Faster polling: about 1.4% faster, and one local run showed a race in a reconnect test.
- Chrome flags and a lower device scale, tried on the laptop: differences were within the noise.
- The kept tab of issue 1480 was not spread further, as [its record](1480-kept-phone-page.md) advises.

## Commands

- `bun run test <21 files: the changed test files, every test that imports tests/support/phone-terminal.ts, and
  tests/webkit-tests.test.ts>`: 174 pass, 0 fail.
- `bun run test tests/phone-orchestration-plan-browser.test.ts`, three times: 11 pass, 0 fail each.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no dead code, complexity, or duplication.

## Repeated CI runs, from a temporary workflow

- The 15 phone browser files changed by the splits, ten runs (run 52412336042): 127 tests each. Eight runs passed. Two
  failed "swiping back shows the history, and the keyboard closing there follows new output again".
- `phone-orchestration-plan-browser.test.ts`, ten runs (run 52413223893): all passed.
- The eight old files and terminal-dictation on `main`, ten runs (run 52413767574): nine passed with 130 tests each.
  The tenth did not start its tests, because downloading Timber answered 403.
- terminal, terminal-dictation, terminal-size, and desktop-size on this branch, ten runs (run 52412996235): nine
  passed. One failed "dictation: Enter, a key of the row, Stop, and typing by hand end listening".
- To compare the two with the same neighbors, ten files that are the same on both sides but for comments and shared
  setup (terminal, terminal-dictation, terminal-links, terminal-select, edit, changes, files-search, tap-choice, diff,
  actions), 15 runs each (run 52415284215):

| Failing test | `main` | this branch |
| --- | --- | --- |
| swiping back shows the history (issue 1191) | 1 of 15 | 1 of 15 |
| dictation: Enter, a key of the row, Stop, and typing by hand | 2 of 15 | 0 of 15 |

Both tests also fail on `main`. This change does not fix them.

After a rebase onto `c4232195` (issue 1506), the first command above, with the test files the rebase brought in among
the importers: 185 pass, 0 fail. `bun run typecheck`, `bun run check:fallow:quick`, and the fallow audit: clean.

## Not tried

The full suite on the laptop, WebKit, macOS, Windows, and an iPhone.

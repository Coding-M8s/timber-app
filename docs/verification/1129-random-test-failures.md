# Tests that failed at random (issue 1129)

Run on Fedora 44, Bun 1.4.5, headless Chrome, on 2026-12-21. Nothing here was tried on Windows or macOS.

## Causes and how each was reproduced

| Test | Cause | Reproduced |
|---|---|---|
| `dialog-window-browser` "with remembering off, a dialog put aside..." | `page.resize` answered once `innerHeight` had the new size, before the frame in which the app hears `resize`. The dialog was measured at its old height, and the press missed its edge | A probe that resized, measured, and pressed 80 times measured a stale edge (480, then 493) 3 times and its press landed on the footer. The event had not come yet in 21 of 60 resizes. After the fix: 0 of 80. The test itself was not made to fail here |
| `sync-action-browser` "the control stays where it is drawn..." | The page was measured before Geist Mono had loaded, with a stand-in font | With the fonts held back 700 ms and DejaVu Sans Mono as the stand-in, the control's middle goes from 204.1875 to 204.1953125, the two numbers of the CI failures |
| `settings-timber-browser` "Settings... in a repository's menu..." | The same: the rows move when the fonts come, so the click missed the button | In that probe the button moves up 33 pixels, from 702 to 669. The test itself was not made to fail here |
| `phone-removal` "discarding ... files through the phone's handler..." | The two sample repositories' commits hold the second they were made in, and their hashes are compared | Follows from the code: a commit's hash holds its date. Not forced here |
| `phone-terminal-browser` "a second tap..." and "Smaller stops at 8..." | xterm is loaded after the screen shows, and the row says the chosen size without it, so the test read rows that were not there | Follows from the code and the CI error. Not made to fail here |
| `terminal-wrapped-path-browser` "a path the terminal wrapped..." | A terminal that shows is fitted twice (70 columns, then 79 about 90 ms later), so a line typed between wraps elsewhere. And xterm looks for links only when the pointer enters a row, while the test's pointer stayed on it | The test as it was at 806b09a0 failed 2 of 16 runs, at the line CI failed at. The 300 ms wait main had since then passed 16 of 16, but guessed when the last fit was |
| `text-editor-keyboard-browser` "types quickly..." | It asserted a time | By reading it |
| `phone-places-browser` "is on the file it was on..." | A defect in the app: the file shows while it is read a second time, with the strip above it. When the strip goes, the browser moves the place by the strip's height, and that wrong place is kept | A new case holds the second read: it failed 2 of 2 before the fix in `FileScreen.tsx` |

## Commands and results

`bun run typecheck`: passed.

Each fixed test, alone, one worker, 20 times: `bun run test <file> --parallel=1 --rerun-each=20 -t "<name>"`

| File | Result |
|---|---|
| `tests/dialog-window-browser.test.ts` | 20 pass, 0 fail |
| `tests/sync-action-browser.test.ts` | 20 pass, 0 fail |
| `tests/settings-timber-browser.test.ts` (Escape and Close) | 40 pass, 0 fail |
| `tests/phone-removal.test.ts` (unstaged, staged, untracked) | 60 pass, 0 fail |
| `tests/text-editor-keyboard-browser.test.ts` | 20 pass, 0 fail |
| `tests/terminal-wrapped-path-browser.test.ts` (both cases) | 40 pass, 0 fail |
| `tests/phone-terminal-browser.test.ts` (both cases) | 40 pass, 0 fail |
| `tests/phone-places-browser.test.ts` (the case and the new one) | 40 pass, 0 fail |

Also run, each once:

- `bun run test tests/phone-places-browser.test.ts tests/phone-files-screens.test.tsx tests/webkit-tests.test.ts tests/webkit-driver.test.ts --parallel=1`: 46 pass, 0 fail.
- `bun run test tests/dialog-window-browser.test.ts --parallel=1`: 33 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: no issues in the changed files.

Not run here: the other browser tests, which all use the changed `tests/support/browser.ts`, and the tests in WebKit. CI runs them.

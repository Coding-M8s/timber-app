# The other tests that failed at random (issue 1130)

Run on Fedora 44, Bun 1.4.5, headless Chrome 157.0.8103.78, on 2026-12-21. Nothing here was tried on Windows or macOS.

## Causes and how each was reproduced

| Test | Cause | Reproduced |
|---|---|---|
| `phone-tap-browser` "a tap that keeps landing elsewhere..." | Bun's `expect(promise).rejects` runs the event loop inside itself. The test went on inside the callback of the browser's socket, so the next bytes were read while a message was half read, and an answer was lost or cut. Fixed in `tests/support/browser.ts`: an answer is handed over after the callback | A small server that sends half a message: through `.rejects` the third message was lost, awaited as usual it came. With the answer handed over by `setImmediate`, both get all three. The test itself passed 30 of 30 here before the fix |
| `text-editor-navigation-browser` "Shift+F12 searches..." | A defect in the app: search in files put the highlight back on the first row in an effect, which runs after the new rows show, so an arrow key pressed by then was undone | The new case in `search-files-browser` presses the key as the rows change. A probe doing the same showed the first row highlighted before the fix |
| `phone-history-browser` "a page problem goes when the list is replaced" | A defect in the app: pull to refresh read how far it was pulled from the last drawing, so a quick pull on a busy phone that had not drawn it yet did nothing | The new case sends every touch in one task. A probe doing the same did not refresh before the fix |
| `commit-graph-browser` "...scrolling reads the next page..." | When the Changes view's read with a spinner ends, the graph reads its first page again. The test counted the requests before that | From the code and the CI error. Not made to fail here |
| `phone-live-changes-browser` "a write in an ignored folder..." | The phone reads the list as the tab opens, and again once the desktop watches. The test counted before the second read | From the code and the CI error. Not made to fail here |
| `shown-files` "a folder above renamed away..." | The clock is a pretend one, but the check made as a watch starts reads the real file, and could see what the test wrote next | From the code and the CI error. Not made to fail here |
| `shown-files`, the phone's save | It waited for exactly one more change, where two are right. It now waits for more than before, as the file's other cases do | From the code. It failed in CI on another pull request |
| `terminals` "numbered parts" | Reading a snapshot first sends what still waited. The test had noted the parts before that | From the code and the CI error. Not made to fail here |
| `session-layout` "200 worktrees... under 100 ms" and "...under 500 ms" | They asserted a time. They now check the size and that every worktree is saved | By reading them |
| `screens-desktop` "the sidebar", "Changes", "Chops" | Chrome chose the thickness of the dotted line under the ports button now one way, now another, for the same text, depending on whether its font came before or after the first drawing. `PortsItem.css` now says 1 pixel, which is what a drawing with the font there gives. The kept images of Changes, a diff, and Files held the other line and were taken again | A page whose fonts are never cached drew the thick line in 4 of 4 loads. With the thickness said, 4 of 4 drew the thin one |
| `phone-screens-browser` "Timber Light..." | The status bar's color is set in an effect, and was read once | From the code. The CI run's line is no longer in the file |
| `terminal-lent-browser` "lent columns draw wide..." (not in the issue: it failed in this pull request's own CI) | A terminal that shows is fitted twice, as #1129 found. The test read the size after the first fit, and the second came before its next look | From the code and the CI error: 122 columns, then 136. Not made to fail here |
| `terminals-windows` "a Program Status report..." | Typed before PowerShell showed its prompt. It now waits for the prompt | Windows only: not run here |
| `terminals-windows` "killAll ends the shell..." | Any child of the test process that had a child was counted as the shell. It is now `cmd.exe` with a `ping.exe` | Windows only: not run here |

## Not reproduced, and left as they are

| Test | What is known |
|---|---|
| `screens-settings` "Settings, about" and "Settings, repository" | The list of sections is scrolled one pixel less. 25 openings with fonts held back or missing and a slowed processor never did it. The failures are from before #1129 made the page wait for its fonts, which may have been the cause |
| `phone-files-search-browser`, sideways | It ran to its time limit without saying where. Before #1129, `turn` did not wait for the page to be drawn at its new size, so a tap could miss. That is likely, not shown |
| `desktop-restart` "opens a terminal in a real repository..." | The app did not get past its start: the log ends after Electrobun's `GlobalShortcut event loop failed to initialize`, and has no line saying that GTK started. The first call that waits for GTK has no time limit. This points to Electrobun's native start, not to the test |
| `generate-box-browser` in WebKit | One WebDriver call was never answered, a different one in each of two runs. The refused connections after it only follow from the driver being stopped |

`diff-search-browser` "the bar opens with the text selected" and `arena-dashboard-browser` had their causes fixed since (commits 64899d19 and 464d46a9). One case of the dashboard still leaned on the case before it, and now waits for the changes itself.

## Commands and results

`bun run typecheck`: passed.

Each fixed test, alone, one worker, 20 times: `bun run test <file> --parallel=1 --rerun-each=20 -t "<name>"`

| File | Result |
|---|---|
| `tests/phone-tap-browser.test.ts` | 20 pass, 0 fail |
| `tests/text-editor-navigation-browser.test.ts` | 20 pass, 0 fail |
| `tests/search-files-browser.test.ts` (the new case) | 20 pass, 0 fail |
| `tests/phone-history-browser.test.ts` (the case and the new one) | 40 pass, 0 fail |
| `tests/commit-graph-browser.test.ts` | 20 pass, 0 fail |
| `tests/phone-live-changes-browser.test.ts` | 20 pass, 0 fail |
| `tests/shown-files.test.ts` (the whole file) | 300 pass, 0 fail |
| `tests/terminals.test.ts` | 20 pass, 0 fail |
| `tests/session-layout.test.ts` (both cases) | 40 pass, 0 fail |
| `tests/screens-desktop-browser.test.ts` (the sidebar and the three others whose names match) | 80 pass, 0 fail |
| `tests/phone-screens-browser.test.ts` | 20 pass, 0 fail |
| `tests/terminal-lent-browser.test.ts` (the whole file) | 60 pass, 0 fail |
| `tests/diff-search-browser.test.ts` (unchanged) | 20 pass, 0 fail |
| `tests/phone-files-search-browser.test.ts`, sideways (unchanged) | 20 pass, 0 fail |
| `tests/arena-dashboard-browser.test.ts` (the whole file) | 240 pass, 0 fail |

Also run, each once: `tests/screens-settings-browser.test.ts` 20 pass, 0 fail. `bun run check:fallow:quick`: no issues.

`tests/terminals.test.ts` "one whose subfolder is gone" fails every time on this machine: its `sh` is Bash 5.3, which prints a control code before the path. This change does not touch it.

The Windows cases do not run here. In CI, `test-windows` passed with both on the first push.

Not run here: the tests in WebKit, and the other browser tests, which all use the changed `tests/support/browser.ts`. CI runs them.

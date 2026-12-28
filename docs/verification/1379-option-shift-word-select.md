# Option+Shift+Left and Right select by word when no pane is that way (issue 1379)

Run on macOS 26.6.2 (25G83) arm64 with Bun 1.4.4, Git 2.56.0, and Timber 0.5.7.

## Rule

Alt+Shift+Arrow, Option+Shift+Arrow on macOS, focuses the pane that way only when there is one. With no pane in that direction the key is left alone. On macOS, Option+Shift+Left and Option+Shift+Right then select by word in the terminal. When a pane is that way, the chord still focuses it, including from a terminal.

## What macOS itself did

The same synthesized Option+Shift+Left was sent to TextEdit and to Terminal.app.

- In TextEdit, after typing `electme`, the chord selected the word. Cmd+C copied `electme`.
- In Terminal.app, the word stayed unselected and Cmd+C copied nothing. Terminal.app on this Mac does not select by word with that chord.

## Commands

- `bun run test tests/tiling-keys.test.ts tests/terminal-word-select.test.ts`: 12 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warned about complexity, including a CRAP estimate on the new word-selection handler. The gate reported no new failure.
- `bun run build`: `build/stable-macos-arm64/Timber.app`.

## In the built app

The rebuilt app was opened with `HOME` set to `/tmp/timber-1379-home` and the repository `/private/tmp/timber-1379-repo`. A terminal was opened, then Cmd+D opened a pane to the right.

In the left pane, which has no pane to its left, `electme` was typed and Option+Shift+Left was pressed. The word was highlighted, and Cmd+C copied `electme`. Typing `z` then cleared the highlight and the line became `electmez`. The shell cursor does not move with the selection, so the typed letter is added at the cursor, as in a terminal. It does not replace the selected word the way typing does in TextEdit.

Option+Shift+Right from that left pane focused the pane on the right.

In the right pane, which has no pane to its right, the cursor was moved to the start of `electme` and Option+Shift+Right was pressed. The word was highlighted, and Cmd+C copied `electme`.

Option+Shift+Left from the right pane focused the pane on the left.

## The phone workflows test that failed in CI

CI failed on this pull request in `tests/phone-workflows-browser.test.ts`, "setup that does not start still opens the agent", with `Nothing matches [data-workflow=review] [data-action=start-here]`. The same test failed at the same line on main (runs 52203936426 and 52205779489), so the word selection did not cause it. A worktree opened again from Workspace reads its workflows again, and the test tapped the row before it was there. `startHere` now waits for the list first.

Run on Windows 11 with Bun 1.4.5 and the installed Chrome, named by `CHROME_BIN`:

- With `listWorkflows` made to answer 300 ms late in a temporary copy, the test failed with the error above before the change, and passed after it.
- `bun run test tests/phone-workflows-browser.test.ts`: 7 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with complexity warnings.

## Not tried

- Linux and Windows. The neighbour rule is in the shared key handler, and the word selection runs only on macOS.
- A word that wraps onto the next terminal row. The selection stays on the cursor's line.
- The full suite. CI runs it.
- The installed stable build.

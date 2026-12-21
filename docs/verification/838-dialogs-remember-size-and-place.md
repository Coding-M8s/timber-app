# Dialogs remember their size and place (issue 838)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, and Google Chrome 157.0.8103.78, on the branch's work tree before its first commit (base 7a8ee438). Every command ran alone, with one worker, through the machine's one-check queue.

- `bun run typecheck`: no errors, after the last code change.
- `bun run check:fallow:quick`: "No issues found". `bunx --no-install fallow audit --base origin/main`: "No introduced issues in 65 changed files".
- `gates.sh` of timber-implement-to-green: exit 0, no SPLIT line. Its lines on new code are `keepDialogFrame` in the store and `readFrame`, `salvageDialogFrames`, and `sameFrame`, whose branches tests/dialog-frames.test.ts runs, and `frameToKeep`, which tests/dialog-frame.test.ts runs. The others are dialogs that only gained their `kind`. No new function in `dialog-window.ts` or `dialog-dismiss.ts`, which only a browser test runs, has a cyclomatic complexity above 4.
- `bun run test tests/dialog-window-browser.test.ts --parallel=1`: 29 pass, 0 fail. With the switch off: the case "it opens again at its default size, centered" is as it was on main, a double-click resets nothing, and nothing is saved. With it on: each kind opens where it was left, a place from a larger window opens whole inside a smaller one and is there again once there is room, a double-click on the title resets, a click followed by a drag does not, content that grows after the opening stays inside, and moving a dialog in a small window keeps the size it had. One case flips the switch in Settings itself.
- This file found a fault while it was written: in React's strict mode, which the app uses, a dialog opened at its remembered place stopped following its content. Fixed.
- `bun run test tests/preferences.test.ts tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/feedback.test.tsx --parallel=1`: 157 pass, 0 fail.
- `bun run test tests/dialog-frames.test.ts tests/dialog-frame.test.ts tests/dialog-dismiss.test.ts tests/new-worktree-dialog.test.tsx tests/app-shell.test.tsx --parallel=1`: 133 pass, 1 fail, the list of Layout's groups in app-shell, which did not name the new one. With it named there and in the Layout browser test, `bun run test tests/app-shell.test.tsx tests/settings-layout-browser.test.ts --parallel=1`: 47 pass, 0 fail.
- `tests/settings-search-browser.test.ts`: 10 pass. `tests/dialog-dismiss-browser.test.ts`: 8 pass. One run each, 0 fail.
- `bun run test tests/screens-settings-browser.test.ts --parallel=1`: 19 pass, 0 fail, so no kept Settings image changed.

Not tried yet: the built desktop app, so WebKitGTK, and a real restart of it. The restart is tested as a second store over the same engine, and as the preferences written and read back. Windows and macOS. The full suite, which CI runs.

After the review and the first CI run (run 50747162560):

- CI failed on one test, tests/phone-removal.test.ts:216, "discarding staged files". Its two sample repositories differ only in their commit hashes. It is on the list of tests that fail at random, fails so on main too, and this change does not touch it. The job was run again.
- The review found that, with the switch off, a dialog put aside while the window changed size lost its least size, and that with it on, a move could bring back a size from an earlier time. Both are fixed, with a browser test each. With the first fix taken out, its test fails as the review said: expected 493, received 432.
- Also after the review: a size that rounds to 0 is refused, and three browser cases were added: a restored dialog follows the window, one put aside and shown again keeps its place, and a double-click on a dialog over Settings leaves Settings alone.
- `bun run typecheck`, `bun run check:fallow:quick`, `gates.sh`: exit 0, with no new line about these files.
- `bun run test tests/dialog-frames.test.ts tests/dialog-frame.test.ts tests/dialog-window-browser.test.ts --parallel=1`: 85 pass, 0 fail.

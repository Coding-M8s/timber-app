# Move and resize dialogs (issue 837)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, and Google Chrome 157.0.8103.78, on the branch's work tree before its first commit (base 0314de86). Every command ran alone, with one worker, through the machine's one-check queue.

- `bun run typecheck`: no errors (run several times, last after the last code change).
- `bash ~/.claude-personal/skills/timber-implement-to-green/scripts/gates.sh`: exit 0; three LOOK lines, all in `src/mainview/components/dialog-frame.ts`: `sidesOf`, `bandAt`, `edgeAt`. tests/dialog-frame.test.ts runs every branch of each ("the edge a press takes", "resizing").
- `bun run check:fallow:quick`: "No issues found".
- `bunx --no-install fallow audit --base origin/main`: exit 0; one complexity warning, on a test function in tests/dialog-window-browser.test.ts (a test file, not gated), and advisory CSS notes.
- `bun run test tests/dialog-frame.test.ts tests/dialog-dismiss.test.ts tests/webkit-tests.test.ts tests/desktop-stylesheets.test.ts tests/dialog-containers.test.tsx --parallel=1`: 45 pass, 0 fail.
- `bun run test tests/app-shell.test.tsx tests/app-identity.test.tsx tests/new-worktree-dialog.test.tsx tests/done-dialog.test.tsx --parallel=1`: 159 pass, 0 fail.
- `bun run test tests/dialog-window-browser.test.ts --parallel=1`: 14 pass, 0 fail.
- One run each, `--parallel=1`: tests/dialog-dismiss-browser.test.ts 8 pass; tests/dialog-footer-browser.test.ts 12 pass; tests/done-dialog-browser.test.ts 4 pass; tests/wheel-routing-browser.test.ts 9 pass; tests/mode-switch-focus-browser.test.ts 7 pass; tests/status-hook-dialog-browser.test.ts 8 pass; tests/arena-form-width-browser.test.ts 7 pass. All 0 fail.
- `bun run test tests/screens-settings-browser.test.ts --parallel=1`: 17 pass, 2 fail: "Settings, tags" (10 pixels changed) and "Settings, editor" (1 pixel changed), both against the kept images. The difference images show the changed pixels only on the tag color swatches and the select arrow, not on any title, edge, or text. The cause is this change: Settings is now `position: fixed`, which moves its anti-aliasing. CI showed the same pixels, and its images are the kept ones now (below).
- `bun run test:webkit tests/dialog-window-browser.test.ts`: failed before any test, "The page was never 1300 by 900; the screen may be too small." So the new browser test has not run on WebKit, and its entry in `tests/support/webkit-tests.ts` says so.
- By hand: screenshots, taken with a throwaway browser test that was deleted, of Settings and New worktree at 1280 by 820, as before, and after a move and a drag of the bottom right corner. At the default size they look as they did; after the resize the content reflowed, scrolled inside, and the footer stayed at the bottom.
- Not tried: Windows, macOS, WebKitGTK, a real window of the desktop app, the cursor over the dimmed backdrop in a real window (the test checks the computed cursor in Chrome), a press on a dialog's own scroll bar, a release outside the window, screens-desktop, the full suite.

After reading the diff again, five fixes: a changed window pulls the whole dialog inside, a click on the title that moves nothing changes no style, a tall dialog keeps its height while it is moved, the top edge of a hanging dialog keeps the title within reach, and the container rule covers only the theme maker's panel. Then:

- `bun run typecheck`, `bun run check:fallow:quick`, `bunx --no-install fallow audit --base origin/main`, and `gates.sh`: all exit 0, with the same one warning and three LOOK lines.
- `bun run test tests/dialog-frame.test.ts tests/dialog-dismiss.test.ts tests/dialog-window-browser.test.ts --parallel=1`: 48 pass, 0 fail.

After the review and the first CI run (run 50711676047):

- CI failed on the two Settings images above and on tests/text-editor-navigation-browser.test.ts ("Shift+F12 ... a picked line is a jump to come back from"), which is on the list of tests that fail at random and which this change does not touch. `tests/screens/settings-tags.png` and `settings-editor.png` are now the images from CI's `screen-diffs-3` artifact.
- The review found that in a window of 720 pixels or less Settings could be dragged until its only title area was below the window, that a size cut by a small window stayed below the least size, and that a dialog capped at the window's bottom grew past it on the next drag. All three are fixed, each with a browser or unit test.
- `bun run typecheck`, `bun run check:fallow:quick`, `bunx --no-install fallow audit --base origin/main`, `gates.sh`: exit 0.
- `bun run test tests/dialog-frame.test.ts tests/dialog-window-browser.test.ts --parallel=1`: 50 pass, 0 fail.

After the reviewer checked those fixes: the point a dialog is moved by now stays in the window, in place of a fixed 44 pixels of its top; the top edge of a dialog that hangs below the window only goes up; and a dialog capped at the window's bottom keeps that cap when the window changes size. Then:

- `bun run typecheck`, `gates.sh` (LOOK lines only, all in dialog-frame.ts), `bun run check:fallow:quick`: exit 0.
- `bun run test tests/dialog-frame.test.ts tests/dialog-window-browser.test.ts --parallel=1`: 49 pass, 0 fail.

The reviewer's last finding, an edge stuck when rounding put a dialog one pixel past the window, is fixed as it asked, with a unit test: `bun run typecheck` exit 0; `bun run test tests/dialog-frame.test.ts tests/dialog-window-browser.test.ts --parallel=1`: 50 pass, 0 fail.

CI's Fallow job refused the test of every edge and corner for its branches (CRAP 31.6). Its drags are now a table, with the same checks: `bun run typecheck` exit 0; `bun run test tests/dialog-window-browser.test.ts --parallel=1`: 19 pass, 0 fail; `bunx --no-install fallow health --changed-since origin/main`: no function above a threshold.

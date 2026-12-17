# Phone: Done and Discard (issue 458)

Run on Linux x64 (Fedora 44), Bun 1.4.5, Git 2.56.1, Timber 0.5.4, and headless
Google Chrome. Each `bun run test` ran with `--parallel=1`.

## After the security review, on main 9d7b98ad

- `bun run test` on tests/discard-files.test.ts, phone-removal.test.ts,
  phone-action-plan.test.ts, done.test.ts, and file-changes.test.ts: 144 pass, 0
  fail.
- `bun run test` on tests/phone-arenas-real.test.ts, index-writes.test.ts,
  phone-done-discard-taps.test.ts, phone-done-discard.test.tsx, and
  phone-actions-browser.test.ts: 99 pass, 0 fail.
- `bun run test` on tests/discard-files.test.ts, timber-run.test.ts,
  arenas.test.ts, phone-removal.test.ts, and phone-done-discard.test.tsx: 116 pass,
  1 fail, on a branch name with a space in the new test of phone-removal.test.ts.
  That name was corrected before the first run above.
- The same five files with the fixes taken out for the run: 15 fail. They are the
  ten discards that would clear away what the list does not name, in real
  repositories (folders with untracked or only ignored files, a file or a link in
  the place of a folder, `git rm --cached`, a rename's old name, and a nested
  repository), the question right before Timber starts for the runner, Done, and a
  pick, the detached HEAD, and the refused discard that keeps its sheet.
- `bun run typecheck` and `bun run typecheck:desktop`: one type error each at
  first, in the new function of `src/shared/discard-files.ts`; no errors after it
  was corrected.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base
  origin/main`: exit 0.

Why the finger test changed: in tests/phone-actions-browser.test.ts a double tap
used to go where "Open pull request" and the Run button of its sheet lay over each
other. The new Done row moved the rows up, and the two now overlap by -8px, so they
miss each other by 8px and one finger cannot hit both. The test now presses Run
inside the page as it draws. The guard itself did not change:
tests/phone-action-plan.test.ts expects `RUN_GUARD_MS` to be 400, and at least 300.

## Before it, on da1ea978

These runs, on issue 917's commit and a `main` that has issue 920, are for the
parts that did not change since.

- `bun run test` on tests/phone-removal.test.ts, phone-done-discard.test.tsx,
  phone-done-discard-taps.test.ts, phone-action-screens.test.tsx, and
  phone-actions-browser.test.ts: 108 pass, 0 fail. With the installed Timber and
  real temporary repositories: a previewed worktree is removed with its branch and
  its sessions; a worktree the desktop removed first, and another made at the same
  path, are refused; files the desktop discarded or staged first are refused; and
  nothing runs once the phone is gone, the permission is off, or the desktop has
  unsaved text there. In the demo, a file edited and not saved keeps "Remove
  worktree" off until "Discard these edits" is pressed.
- `bun run test` on tests/phone-bridge.test.ts, phone-handlers.test.ts,
  phone-protocol.test.ts, phone-socket-engine.test.ts, and phone-pairing.test.ts:
  299 pass, 0 fail.
- `bun run test` on tests/phone-app-parts.test.ts, phone-commit-screens.test.tsx,
  phone-demo-engine.test.ts, store.test.ts, and phone-section.test.tsx: 204 pass,
  0 fail.
- `bun run test` on tests/phone-arena-compare.test.ts,
  phone-arena-screens.test.tsx, phone-edit-session.test.ts, window-pick.test.ts,
  and phone-keep-browser.test.ts: 92 pass, 0 fail. In the Keep sheet, an edit of a
  file that was deleted is named and discarded, Keep turns on after it, and an edit
  in a worktree that stays is kept. After a last split of `useKeep`, the two
  phone-arena files with phone-keep-browser.test.ts: 59 pass, 0 fail;
  phone-keep-browser.test.ts twice more: 5 pass, 0 fail each; and
  phone-arena-browser.test.ts: 10 pass, 0 fail.
- `bun run test` on tests/phone-arenas-real.test.ts and
  phone-sideways-browser.test.ts: 23 pass, 0 fail. The second opens both sheets
  held sideways. On the first version of the branch Discard ended under the notch
  there.
- `bun run test` on tests/phone-appearance.test.ts, phone-conflicts.test.ts,
  settings-search-format.test.ts, arena-sessions.test.ts, and arenas.test.ts: 114
  pass, 0 fail.
- Older, on 4bb76ce5, with code that did not change since: tests/done.test.ts,
  file-changes.test.ts, and settings-search-format.test.ts: 76 pass, 0 fail;
  discard-files.test.ts, index-writes.test.ts, settings-search-target.test.ts, and
  phone-conflicts.test.ts: 59 pass, 0 fail; and
  `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  18 pass, 0 fail, where only `tests/screens/settings-phone.png` changed: the new
  check is the last one, with its line under it.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base da1ea978`: exit 1 at first, on the
  complexity of `useKeep`. After moving a part of it out, exit 0.

At 390 and 320 pixels wide each Discard is at least 44px, at least 8px clear of
its group's name, which stays on one line, and inside the screen.

Not tried: a real phone, the desktop app itself, Windows, macOS, and the full
suite, which CI runs.

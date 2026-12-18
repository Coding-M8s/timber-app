# Phone: edit and save files (issue 823)

Run on Linux x64 (Fedora, kernel 7.3) with Bun 1.4.5, Git 2.56.1, Timber
0.5.4 (`~/.local/bin/timber`, the one the browser tests find), and headless
Google Chrome 157.0.8103.78 (`/usr/bin/google-chrome`), on the change rebased
onto `main` at 5ea674b7. No real phone was used.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0, no dead code.
- `bunx --no-install fallow audit --base origin/main`: first exit 1, for the
  React hook count of `usePhoneState` in `src/phone/App.tsx` (16, one over).
  The drafts hook moved into `useDemoAndFolds`; `bun run typecheck` again: no
  errors; the audit again: exit 0, verdict warn. `check:fallow:quick` and
  every batch below but the last ran before that move, and were not run
  again. The audit's warnings: the CRAP score of `writeIf` in `src/bun/worktree-files.ts`
  (the window's old `write` moved, coverage estimated), `answerSocket` in
  `src/bun/phone-bridge.ts` grown by the two save calls, and CodeMirror's own
  class names in `src/phone/styles.css`, which no markup of ours holds.
- `bun run test <files> --parallel=1`, in batches of at most five files with
  at most one browser test, each file run once, all passing:
  - `tests/phone-pairing.test.ts`, `tests/phone-section.test.tsx`,
    `tests/phone-socket-engine.test.ts`, `tests/phone-protocol.test.ts`,
    `tests/phone-edit-browser.test.ts`: 116 pass, 0 fail.
  - `tests/phone-bridge.test.ts`, `tests/phone-file-saves.test.ts`,
    `tests/phone-demo-engine.test.ts`, `tests/phone-files-handlers.test.ts`,
    `tests/phone-files-params.test.ts`: 192 pass, 0 fail.
  - `tests/phone-mock.test.ts`, `tests/phone-handlers.test.ts`,
    `tests/phone-commit-screens.test.tsx`, `tests/phone-files-screens.test.tsx`,
    `tests/store.test.ts`: 148 pass, 0 fail.
  - `tests/shown-files.test.ts`, `tests/phone-edit-session.test.ts`,
    `tests/text-editor.test.tsx`, `tests/webkit-tests.test.ts`,
    `tests/settings-search-format.test.ts`: 72 pass, 0 fail.
  - `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts tests/settings-search-view.test.tsx --parallel=1`
    (the one file of `bun run test:screens:update` whose screens changed):
    25 pass, 0 fail. It rewrote `tests/screens/settings-phone.png` only, which
    now shows "Let phones edit files" under "Let phones resolve merge
    conflicts". The phone's kept images (`phone-terminal.png`,
    `phone-workspace.png`) show no File screen, so they were not updated.
  - `tests/worktree-files-write.test.ts`, `tests/file-viewer-module.test.ts`:
    24 pass, 0 fail.
  - On the final code, one at a time: `tests/phone-files-browser.test.ts`,
    6 pass, 0 fail; `tests/phone-files-search-browser.test.ts` (the File
    screen of issue 915: Copy path, Diff, Previous and Next, the kept place),
    18 pass, 0 fail.
- The permission: `tests/phone-bridge.test.ts` checks that while `edit` is off
  `startFileSave`, `fileSavePart`, and `finishFileSave` are refused before
  their handler with "Editing files from phones is off. Turn it on in
  Settings, Phone, on the desktop.", a save started while it was on included.
  `tests/phone-socket-engine.test.ts` checks that the page hears
  `permissionsChanged` with `edit`, and `tests/phone-edit-browser.test.ts`
  that the phone shows that line, then allows editing once it hears `edit`
  turned on, and stops saving when it hears it turned off.
- A save on the desktop, in two steps. `tests/shown-files.test.ts`, "a file
  saved from a phone is news of the same file shown on the desktop, so its
  tab reads it again (issue 823)": a save through `createPhoneFileSaves` and
  `createWorktreeFiles` on a real folder is told as changed by the watch of
  the shown files. `tests/file-viewer-module.test.ts`, "a covered file is
  checked at once, then only every 30 seconds, and a change heard reads it
  with no wait": news of a change reads the tab's file again. Both ran on
  Linux only; the first is skipped on Windows.
- Typing at the phone's size limit, logged by the browser test and not
  asserted, since a time depends on the machine (not a CI gate): on a
  1011 KB file, median 7.2 ms, 90th percentile 18.9 ms, worst 20.2 ms from a
  key to the next frame.
- The changed lines and the commit message hold no em dash (searched the diff
  for U+2014).
- Left to CI: every other test file, among them
  `tests/settings-search-browser.test.ts`,
  `tests/phone-conflicts-browser.test.ts`, and the other screenshot files.
- Not tried: a real iPhone or Android phone and its own keyboard, WebKit,
  Windows, macOS, the installed desktop app, the full suite.

## After review and CI (round 2)

Same machine and versions, still on `main` at 5ea674b7. Changed: the editor's
field has an id and is opened by the field-size test; a phone's save of Git's
own files is refused; two saves of one file take turns; the write opens with
`O_NOFOLLOW`; the waits on the 2.5 second look and the 1 MB save are
patient; `readPermissions` is read as the event is; the Settings line says
Git's own files are not included.

- `bun run typecheck`: no errors.
- `bun run test <files> --parallel=1`, each file run once unless it failed:
  - `tests/phone-field-size-browser.test.ts`, `tests/phone-file-saves.test.ts`,
    `tests/worktree-files-write.test.ts`, `tests/phone-socket-engine.test.ts`,
    `tests/phone-section.test.tsx`: 98 pass, 1 fail. The new editor case
    looked for CodeMirror's text by a class the element does not carry alone.
  - `tests/phone-field-size-browser.test.ts` again after that fix: 10 pass,
    1 fail (the case waited for a field label the bar does not use). Again
    after that fix: 11 pass, 0 fail.
  - `tests/phone-edit-browser.test.ts`, alone, on the final code: 8 pass,
    0 fail. It logged "typing in 1011 KB: median 6.6 ms, 90th percentile
    8.3 ms, worst 18.6 ms" (a measurement, not a gate).
  - `tests/phone-bridge.test.ts`, `tests/phone-appearance.test.ts`,
    `tests/phone-rows.test.tsx` (the last two read every phone source file):
    177 pass, 0 fail.
  - `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`:
    18 pass, 0 fail. It rewrote `tests/screens/settings-phone.png` only, for
    the longer line under "Let phones edit files".
- `bun run check:fallow:quick`: exit 0, no dead code.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn.
  The warnings are those above, with `writeIf`'s body now `writeLocated`.
- The two saves that take turns are shown by order, not time: a unit case of
  `createTurns` holds the first turn open and checks that the second has not
  started, and a case on a real file starts two saves together and checks
  that one is written whole and the other is refused with its text.
- Then rebased onto `main` at 75b0d9ec (issue 896, the Review tab), which
  merged with no conflict; it shares only docs/architecture.md,
  docs/design.md, and src/mainview/store/store.ts with this change.
  `bun run typecheck` on the rebased commit: no errors. Nothing else was run
  again after the rebase.
- Left to CI: every other test file.
- Not tried: as above.


## After CI's Fallow job (round 3)

CI's `fallow` job, which scores each function with measured coverage, failed
on six functions that only browser tests ran, so their coverage counted as
0% and their CRAP score as cyclomatic squared plus cyclomatic, over the
limit of 30. Each was fixed without a change of behavior:

- `FileEditor` (cyclomatic 10): the Save condition moved to `maySave` and
  `savingOn` in src/phone/edit-session.ts, unit-tested; `FileEditor` is now
  cyclomatic 4, and a first draw of it runs in Bun.
- `EditNotes` (9): exported and drawn in Bun once per note.
- `runSave` (9) and `followDisk` (6) in src/phone/use-file-edit.ts:
  exported and unit-tested with fakes, every exit of each.
- The effect in `useDiskFollow` (6): its guard moved to `readIsNews` in
  src/phone/edit-session.ts, unit-tested; the effect is now 3.
- `look` in src/phone/use-open-file.ts (7): the stamp comparison moved to
  `stampMoved`, unit-tested, which still reads the stamp after the answer;
  `look` is now 4.

The three clone groups in the log are on `origin/main` already (the audit
counts them inherited, and `check:fallow` skips duplicates), so they were
left alone.

- `bun run typecheck`: no errors.
- `bun run test tests/phone-edit-session.test.ts tests/phone-files-screens.test.tsx --parallel=1`:
  41 pass, 0 fail.
- `bun run test tests/phone-edit-browser.test.ts --parallel=1`, alone: 8 pass,
  0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn,
  with no finding in the changed phone files.
- `fallow health --complexity --max-crap 1 --report-only --format json`,
  without coverage, for the cyclomatic numbers above. The CRAP scores need
  measured coverage, which only CI's run gives.

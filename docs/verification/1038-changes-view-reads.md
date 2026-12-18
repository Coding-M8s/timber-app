# The Changes view owns its reads and writes (issue 1038)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine
and the fake engine of `tests/changes-view.test.ts`.

## Commands

- Before the change, `bun run test tests/changes-view.test.ts tests/changes-tab.test.tsx tests/changes-read.test.ts tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts tests/commit-box-browser.test.ts tests/changes-quiet-browser.test.ts`:
  103 pass, 0 fail, across 7 files.
- `bun run test tests/changes-view.test.ts`: 35 pass, 0 fail.
- Every test file that calls the store's Changes members (`readChanges`,
  `selectChangedFile`, `compareChanges`, `writeIndex`, `discardFiles`,
  `commitStaged`, `prepareReview`, `showReviewNote`, `openReviewLine`,
  `closeDiff`, `stepChangedFile`, `toggleViewed`) or imports the module:
  `bun run test tests/adopt-worktree.test.tsx tests/changes-icons-browser.test.ts tests/changes-panel.test.tsx tests/changes-quiet-browser.test.ts tests/changes-tab.test.tsx tests/changes-view.test.ts tests/commit-box-browser.test.ts tests/commit-box.test.tsx tests/copy-on-select-browser.test.ts tests/desktop-requests.test.ts tests/diff-colors-browser.test.ts tests/diff-search-browser.test.ts tests/diff-split-browser.test.ts tests/discard-files-browser.test.ts tests/discard-files-view.test.tsx tests/doc-tabs-restart.test.ts tests/doc-tabs.test.tsx tests/file-marks-panel.test.tsx tests/file-viewer.test.tsx tests/generate-box-browser.test.ts tests/generate-store.test.tsx tests/generate-text-browser.test.ts tests/phone-bridge.test.ts tests/phone-changes-params.test.ts tests/phone-commit-plan.test.ts tests/phone-handlers.test.ts tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts tests/phone-write-params.test.ts tests/phone-writes.test.ts tests/review-comments-browser.test.ts tests/review-comments.test.tsx tests/review-gutter-browser.test.ts tests/review-helpers-browser.test.ts tests/review-helpers.test.tsx tests/review-notes.test.tsx tests/review-panel-browser.test.ts tests/review-tab-view.test.tsx tests/search-files-browser.test.ts tests/set-base.test.tsx tests/side-panel-rows-browser.test.ts tests/stage-files-browser.test.ts tests/stage-files.test.tsx tests/store.test.ts tests/tab-names-browser.test.ts tests/unsaved-tab.test.tsx`:
  852 pass, 0 fail, across 46 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn;
  no complexity finding in `src/mainview/store/changes-view.ts`, and every
  other finding inherited from origin/main.

## What the tests check

- `tests/changes-view.test.ts` drives the module with a fake engine whose
  `readFileChanges`, `readFileDiff`, and writes answer when a test lets
  them, and plain state, with no store. Reads: an older list answer after a
  newer one, another worktree started afresh with a late answer for the
  first dropped, an unlisted worktree not read, a failed read beside the
  last good list, the same answer twice making no update, quiet reads of
  the file watch not tracked while the person's own are, the comparison
  chosen, a diff tab followed, closed, and its diff alone read, viewed marks
  dropped, and `readAfresh` keeping the writes settled. Diffs: an older diff
  answer, and one after another worktree shows, dropped; the same file not
  read again; a note marked outdated by a diff that is no longer shown.
  Settle, end to end through the real read: a read during the write takes
  no move and the write's own read does; a read begun during the write and
  answering after it takes no move while the watcher's read after the write
  does (a647bb2); a read begun before the write ended takes no move even
  with no read after it; a failed read leaves the move for the next; a
  rename's old path moves too; the keyboard, filter, and worktree cases;
  the command sent against the one shown; commits.
- Two store-level tests in `tests/changes-tab.test.tsx` were removed, as the
  module's tests now cover the same cases: "a failed read keeps the last
  good list beside the reason, until a read works" and "drops answers that
  come after a newer read, or for a worktree that no longer shows". The
  others there, which go through diff tabs and the mock engine, stay.
- After the final review: `checkNotes` got two module tests (the note's
  comparison read and the note marked; a diff that cannot judge leaves it,
  an unlisted worktree reads nothing). `bun run test tests/changes-view.test.ts tests/changes-panel.test.tsx tests/doc-tabs.test.tsx tests/review-notes.test.tsx tests/review-helpers.test.tsx`:
  132 pass, 0 fail. `bun run typecheck`, `bun run check:fallow:quick`, and
  the audit: exit 0 each.
- GLOSSARY.md's **Settle** entry was checked: its words ("the first read of
  the list that began after it ended; that read says which paths the write
  moved") and its file, src/mainview/store/changes-view.ts, still hold. No
  change.

## Not tried

- The full suite, which CI runs.
- The desktop app; no visible change was looked at by hand.

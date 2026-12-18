# Local bases are shown as `main`, not `refs/heads/main` (issue 855)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.3, against the
mock engine, real temporary Git repositories, and the headless browser the
browser tests use.

## Commands

- `bun run test <files>` with the test files listed below, which import the
  changed modules or compare whole repositories, plus the Rebase dialog's
  browser test: 2592 pass, 16 skip, 0 fail ("Ran 2608 tests across 133
  files"). The skipped tests are marked to skip in their own files
  (`skipIf` or `skip`), not by this change.
- `bun run test tests/rebase-dialog-browser.test.ts`: 5 pass, 0 fail, in a
  real browser.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues.

The desktop build was not run.

The kept screen `tests/screens/rebase.png` was replaced by CI's
`rebase.now.png` (Google Chrome 158.0.8127.88, from the `screen-diffs-3`
artifact of the PR's first run). It was looked at first: the only changes are
"Base main" in the header, `main` with the "local" marker in Onto, and the
list's local branches by their names; the command still says
`--base refs/heads/main`.

## What the tests check

- `tests/base-name.test.ts`: `baseName` names `refs/heads/main` as `main`
  and `refs/remotes/origin/main` as `origin/main`. A local branch keeps its
  full ref when its name starts with a remote's name and a slash
  (`refs/heads/origin/main`), starts with `refs/`, or looks like a commit
  hash; a remote ref whose remote is not configured keeps its full ref; with
  the remotes unknown, a local name with a slash keeps its full ref.
- `tests/base-format.test.ts`: the header, the row's tooltip, and the ahead
  and behind sentence say `main`. A base field starts as a saved local base
  shown as `main` and holding `refs/heads/main`; picking local `main` holds
  `refs/heads/main` for Timber; typed `main` passes `main`, and typed
  `refs/heads/main` passes as it is.
- `tests/rebase-dialog.test.tsx`: the Onto list shows `main` marked local and
  no `refs/heads/main`; a picked local `main` shows `main` with the "local"
  marker, checks the local row, and the command passes
  `--base refs/heads/main`; typed `main` has no marker, checks no row, and
  passes `--base main`; a saved local base starts Onto as `main` with the
  marker and the command shows `refs/heads/main`; a typed plain name is said
  as typed in the plan.
- `tests/rebase-dialog-browser.test.ts`: in a real browser, picking local
  `main` marks the field and the command shows `--base refs/heads/main`;
  typing in the field drops the marker and the command shows `--base main`.
- `tests/set-base.test.tsx`, `tests/adopt-worktree.test.tsx`: the Set base
  and Set up with Timber commands pass a picked local branch by its full ref,
  and the Set base toast says "Saved main as the base of feat/x".
- `tests/rebase-result.test.tsx`, `tests/timber-rebase-parse.test.ts`: the
  rebase toasts and conflicts lead say `main`, and `refs/heads/origin/main`
  when `origin` is a remote.
- `tests/arenas-view.test.tsx`: the arena comparison says "Counted against
  the arena's base, main @ abcdef0."
- `tests/saved-base.test.ts`: in a real repository read with the real
  Timber, `Repository.remotes` is `["origin"]` and a local base is shown as
  "Base main". `tests/file-changes-base.test.ts`: the Changes view, in real
  repositories with `origin` configured, names the base `origin/main`.

## Test files run

- `tests/adopt-worktree.test.tsx`
- `tests/adopt-worktree-timber.test.ts`
- `tests/agent-worktrees-read.test.ts`
- `tests/app-shell.test.tsx`
- `tests/arenas-view.test.tsx`
- `tests/base-counts.test.ts`
- `tests/base-format.test.ts`
- `tests/base-name.test.ts`
- `tests/branch-status.test.ts`
- `tests/changed-file.test.ts`
- `tests/changes-panel.test.tsx`
- `tests/changes-tab.test.tsx`
- `tests/chop-order.test.tsx`
- `tests/chop-sounds.test.tsx`
- `tests/chops-panel-edit.test.tsx`
- `tests/chops.test.ts`
- `tests/cli-first-setup.test.ts`
- `tests/commit-box.test.tsx`
- `tests/commit-staged.test.ts`
- `tests/conflicts-read.test.ts`
- `tests/conflicts.test.ts`
- `tests/dialogs-parts.test.tsx`
- `tests/discard-files.test.ts`
- `tests/discard-files-view.test.tsx`
- `tests/doc-tabs-restart.test.ts`
- `tests/doc-tabs.test.tsx`
- `tests/done-background.test.tsx`
- `tests/done.test.ts`
- `tests/editor-launch.test.ts`
- `tests/editor-session.test.ts`
- `tests/engine-contract/bun.test.ts`
- `tests/engine-contract/mock.test.ts`
- `tests/fallback-base-read.test.ts`
- `tests/fallback-base.test.ts`
- `tests/fetcher.test.ts`
- `tests/fetch-store.test.tsx`
- `tests/fetch-triggers.test.ts`
- `tests/file-changes-base.test.ts`
- `tests/file-changes-finders.test.ts`
- `tests/file-changes.test.ts`
- `tests/file-manager.test.ts`
- `tests/file-marks-repository.test.ts`
- `tests/file-viewer.test.tsx`
- `tests/format.test.ts`
- `tests/generate-store.test.tsx`
- `tests/generate-text.test.ts`
- `tests/git-engine.test.ts`
- `tests/git-fetch.test.ts`
- `tests/index-writes.test.ts`
- `tests/issue-link.test.tsx`
- `tests/kept-sessions-crash.test.ts`
- `tests/launch-listing.test.ts`
- `tests/line-blame.test.ts`
- `tests/mock-file-changes.test.ts`
- `tests/open-dialog.test.tsx`
- `tests/open-file-disk.test.tsx`
- `tests/palette.test.ts`
- `tests/phone-action-plan.test.ts`
- `tests/phone-action-screens.test.tsx`
- `tests/phone-conflicts.test.ts`
- `tests/phone-files-handlers.test.ts`
- `tests/phone-format.test.ts`
- `tests/phone-handlers.test.ts`
- `tests/phone-rows.test.tsx`
- `tests/phone-setup-waits.test.ts`
- `tests/phone-start-from.test.tsx`
- `tests/phone-writes.test.ts`
- `tests/picked-worktrees.test.tsx`
- `tests/port-addresses-store.test.ts`
- `tests/preferences.test.ts`
- `tests/pull-request-markers.test.tsx`
- `tests/rebase-dialog-browser.test.ts`
- `tests/rebase-dialog-parts.test.ts`
- `tests/rebase-dialog.test.tsx`
- `tests/rebase-result.test.tsx`
- `tests/rebase-send.test.tsx`
- `tests/rebase.test.ts`
- `tests/recent-listings.test.ts`
- `tests/repository-agents.test.tsx`
- `tests/repository-list.test.ts`
- `tests/repository-reader.test.ts`
- `tests/repository-section-parts.test.ts`
- `tests/review-comments-format.test.ts`
- `tests/review-comments.test.tsx`
- `tests/review-helpers.test.tsx`
- `tests/review-notes.test.tsx`
- `tests/review-rounds.test.ts`
- `tests/reviews-seen.test.ts`
- `tests/row-activity-marks.test.tsx`
- `tests/row-agents-fit.test.tsx`
- `tests/row-progress.test.tsx`
- `tests/saved-base.test.ts`
- `tests/saved-layout.test.ts`
- `tests/session-host-alerts.test.ts`
- `tests/session-restore.test.tsx`
- `tests/session-timber.test.ts`
- `tests/set-base.test.tsx`
- `tests/setup-state.test.ts`
- `tests/sidebar-icons-store.test.ts`
- `tests/sidebar-tags.test.ts`
- `tests/sleep-window.test.tsx`
- `tests/stage-files.test.tsx`
- `tests/status-files.test.ts`
- `tests/store-state.test.ts`
- `tests/sync-action-dialog-parts.test.ts`
- `tests/sync-actions.test.ts`
- `tests/sync-action-ui.test.tsx`
- `tests/terminals-kept.test.ts`
- `tests/terminals.test.ts`
- `tests/terminals-windows.test.ts`
- `tests/timber-rebase-parse.test.ts`
- `tests/timber-setup.test.ts`
- `tests/unsaved-tab.test.tsx`
- `tests/workflow-agent-session.test.ts`
- `tests/workspace-actions-format.test.ts`
- `tests/workspace-actions.test.ts`
- `tests/workspace-hooks.test.tsx`
- `tests/worktree-commands.test.ts`
- `tests/worktree-edits.test.ts`
- `tests/worktree-file-list.test.ts`
- `tests/worktree-files-create.test.ts`
- `tests/worktree-files-image.test.ts`
- `tests/worktree-files.test.ts`
- `tests/worktree-files-write.test.ts`
- `tests/worktree-folders.test.ts`
- `tests/worktree-menu.test.tsx`
- `tests/worktree-pr.test.ts`
- `tests/worktree-rebase.test.ts`
- `tests/worktree-row-parts.test.tsx`
- `tests/worktree-row.test.tsx`
- `tests/worktree-set-base.test.ts`
- `tests/worktree-setup-session.test.ts`
- `tests/worktree-text-search.test.ts`

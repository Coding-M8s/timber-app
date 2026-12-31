# Merge in (issue 1629)

## Machine

Linux 7.3.9 x86_64, Bun 1.4.5, Git 2.56.1.

Two Timbers were used:

- The pinned release, 0.5.10, which has no `timber merge`.
- A build of Coding-M8s/timber at `fa547c1` (pull request 386, which added
  `timber merge`), reporting 0.5.11. No release had the command then. The
  sections up to "In the built app" were run with these two; "Raising the pin
  to 0.5.11" was run with the release.

## Automated checks

Every test file that draws or lists what changed, without a browser (230
files, picked by
`grep -lE "RepositorySection|WorktreeRow|WorktreeMenu|WorkspaceMore|paletteEntries|palette\"|WorktreeHeader|BranchSheet|branchSheetRows|RebaseDialog|OperationDialog|ConflictsView|rebaseWorktree|mock-rebase|endRebaseResults|phone/methods|demo-engine|timber-branch-delete|readRebaseResult|engine-core|worktree-commands|folder-actions-format|workspace-actions-format" tests/*.test.ts tests/*.test.tsx`,
less the browser ones), with Timber 0.5.10:

```
bun run test <those files>
```

5087 pass, 0 fail. In one `bun test` process instead, seven tests of
`tests/review-comments.test.tsx` fail; that file alone and the repository's
runner pass.

The browser tests that open a menu, the palette, or a sheet:

```
bun test tests/arena-header-color-browser.test.ts tests/branch-menu-browser.test.ts tests/changes-conflicts-browser.test.ts tests/changes-sections-browser.test.ts tests/changes-selection-browser.test.ts tests/chops-panel-browser.test.ts tests/commit-graph-browser.test.ts tests/containers-browser.test.ts tests/copy-on-select-browser.test.ts tests/dialog-dismiss-browser.test.ts tests/dialog-fit-browser.test.ts tests/dialog-remember-browser.test.ts tests/files-panel-browser.test.ts tests/find-replace-browser.test.ts tests/focus-return-browser.test.ts tests/focus-return-rows-browser.test.ts tests/folder-actions-browser.test.ts tests/jump-focus-browser.test.ts tests/menu-tooltips-browser.test.ts tests/phone-actions-browser.test.ts tests/phone-field-size-browser.test.ts tests/phone-history-browser.test.ts tests/phone-merge-browser.test.ts tests/phone-sideways-browser.test.ts tests/plan-limits-fit-browser.test.ts tests/quick-open-browser.test.ts tests/rebase-conflicts-settings-browser.test.ts tests/rebase-dialog-browser.test.ts tests/remotes-section-browser.test.ts tests/review-link-browser.test.ts tests/run-chop-browser.test.ts tests/screens-desktop-browser.test.ts tests/search-files-browser.test.ts tests/session-chips-wrap-browser.test.ts tests/settings-buttons-browser.test.ts tests/settings-set-up-timber-browser.test.ts tests/settings-shortcuts-browser.test.ts tests/shortcut-keys-browser.test.ts tests/sidebar-icons-browser.test.ts tests/start-workflow-browser.test.ts tests/sync-action-browser.test.ts tests/tag-color-picker-browser.test.ts tests/terminal-bare-path-browser.test.ts tests/text-editor-browser.test.ts tests/text-editor-navigation-browser.test.ts tests/text-editor-search-browser.test.ts tests/titlebar-agent-status-browser.test.ts tests/workspace-actions-browser.test.ts tests/worktree-order-browser.test.ts tests/worktree-tags-browser.test.ts
```

502 pass and 6 fail at first: menus now have the Merge in row. After updating
`tests/folder-actions-browser.test.ts`, `tests/sync-action-browser.test.ts`,
and `tests/workspace-actions-browser.test.ts`, those three files pass.
`tests/phone-actions-browser.test.ts` needed the same for the phone's Branch
sheet, and passes (14 tests).

With the 0.5.11 build first on `PATH`,
`bun test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts`:
382 pass, 1 skip, 0 fail. This runs `tests/engine-contract/suites/merge.ts` in
full: a merge commit, a move forward, up to date, and a conflict that is then
aborted, on a real repository, with the row's counts checked against a
published branch.

- `bun run typecheck` and `bun run typecheck:desktop`: pass.
- `bun run check:build`: pass. The phone's first chunk was over its 700 kB
  limit at first; keeping the Rebase and Merge in sheets and the palette out of
  the first load brought it under.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings
  only for findings `origin/main` already had.

## In the built app

A development build (`electrobun build --env=dev`) under `xvfb-run`, in a
sandbox home, driven with the XTEST pointer, on a repository with a local bare
remote.

- With the bundled Timber 0.5.10, "Merge in main..." was off in the worktree's
  menu: "Needs Timber 0.5.11 or newer. This one is 0.5.10."
- With the 0.5.11 build chosen from `PATH`, the Rebase dialog of a branch that
  another worktree is built on showed the hint, and its link opened Merge in
  with the same base.
- Merge added a merge commit, showed "Merged main into feat", and the row of
  the published branch then offered Push with 2 commits.
- On a conflicting branch, the dialog listed `shared.txt`. "Open Changes"
  showed the conflict at once. After "Theirs", Continue and Abort showed, and
  Continue finished the merge (`Merge main into clash`).

Not tried: Windows (issue 1714), macOS
(`docs/macos-gaps/1629-merge-in-base.md`), and the phone's sheet on a phone
(`tests/phone-merge-browser.test.ts` drives it in headless Chrome).

## Raising the pin to 0.5.11

Timber 0.5.11 was released after Merge in was merged, so the pin is raised in a
pull request of its own, following "Raising the bundled Timber" in
`docs/releasing.md`. Same machine.

- `bun run pin:timber 0.5.11`: "timber-pin.json went from Timber 0.5.10 to
  0.5.11.", with no change to the license or notices.
- `bun run fetch:timber`: every checksum matched.
- `bun run test:screens:update` (32 pass): Settings, About, and Settings,
  Timber, Executable now show 0.5.11.
- With the pinned 0.5.11 first on `PATH`, as CI's Linux jobs have it,
  `bun run test tests/timber-pin.test.ts tests/bundled-timber-build.test.ts tests/fetch-timber.test.ts tests/crew.test.ts tests/timber.test.ts tests/timber-release.test.ts tests/release-workflow.test.ts tests/session-timber.test.ts tests/timber-executable.test.tsx tests/arena-sessions.test.ts tests/preferences.test.ts tests/format.test.ts tests/record-parts.test.ts tests/test-reuse-key.test.ts tests/sidebar-icons-ui.test.tsx tests/merge.test.tsx tests/delete-branch.test.tsx tests/branch-delete.test.ts tests/timber-branch-delete.test.ts tests/phone-action-screens.test.tsx tests/bots.test.ts tests/setup-wizard.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/engine-contract/desktop.test.ts`:
  1078 pass, 1 skip, 0 fail. The merge and branch delete suites run in full.
- `bun test tests/changes-sections-browser.test.ts tests/commit-graph-browser.test.ts tests/branch-menu-browser.test.ts tests/folder-actions-browser.test.ts tests/phone-merge-browser.test.ts tests/sync-action-browser.test.ts tests/workspace-actions-browser.test.ts tests/phone-actions-browser.test.ts`:
  93 pass, 1 fail. The too old Timber case of
  `tests/branch-menu-browser.test.ts` relied on the demo's bundled Timber being
  old. It now sets 0.5.10 itself, and that file passes (10 tests).
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:build`, and
  `bun run build`: pass.

In a development build under `xvfb-run`, in a sandbox home, on a repository
with a local bare remote, with no `timber` on `PATH` and the bundled Timber:

- About: Timber 0.5.11, "Bundled with the app".
- The repository and its worktrees were listed.
- New created the worktree `newbie`.
- Existing branch, then Open worktree, opened `spare`.
- Rebase moved `gone` up to `main`.
- "Merge in main..." on `feat` added the commit "Merge main into feat", and the
  row offered Push with 2 commits.
- Done removed `newbie` and its branch.
- Delete branch, on a branch with no worktree, said no commits would be lost and
  deleted it.

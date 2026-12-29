# A repository's worktrees together by tag (issue 1526)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, and Timber 0.5.10, against the
mock engine and the phone's fake desktop in the test browser (Chrome for
Testing 159.0.8154.112 for the screenshots).

## Commands

- Every test file `bun run test:change --list` named that needs no browser
  (218 files): 4465 pass, 0 fail.
- `bun run test tests/{worktree-order,worktree-tags,picked-worktrees,sidebar-icons,sidebar-pointer,sidebar-reveal,sidebar-row-width,repository-groups,quick-filters,tag-color-picker,row-activity-marks,focus-return-rows,clean-up-merged-group,done-dialog,menu-tooltips,workspace-keys}-browser.test.ts`:
  102 pass, 0 fail. With the keyboard test added after it,
  `bun run test tests/worktree-order-browser.test.ts`: 8 pass, 0 fail.
- `bun run test tests/{phone-live,phone-live-changes,phone-move,phone-arena,phone-row-layout,phone-actions,phone-new-worktree,phone-clean-up,phone-swipe,phone-repositories,phone-colors}-browser.test.ts`:
  66 pass, 0 fail.
- `bun run test tests/{phone-color-sheet,phone-screens,screens-phone}-browser.test.ts`:
  32 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: 9 pass, 1 fail. The
  Rebase screen differs by 31 pixels, all in its check mark. It fails the same
  way on this machine at `origin/main` without the change.
- `bun run test tests/screens-settings-browser.test.ts`: 20 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  32 changed files.

After a rebase onto `origin/main` at `1e72cd68`, where only
`tests/screens/phone-workspace.png` conflicted and was made again with
`TIMBER_UPDATE_SCREENS=1`:

- `bun run test tests/{row-blocks,phone-moves,phone-move-drag,phone-press-touch,sidebar-changes-store}.test.ts tests/{agent-worktree-rows,phone-move-rows,phone-arena-moves,phone-color-sheet,phone-repository-screens}.test.tsx tests/{worktree-order,phone-move,phone-color-sheet,phone-screens}-browser.test.ts`:
  212 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.

## What the tests check

- `tests/row-blocks.test.ts`: groups in the order of Settings, a removed tag
  among Work's, pins first and by tag, and moves that stay in a group.
- `tests/sidebar-changes-store.test.ts`: a tag set here or by another side moves
  the row and keeps the selection, a tag removed in the preferences, moves with
  pins and tags, and the order in a second store on the same mock engine.
- `tests/agent-worktree-rows.test.tsx`: agent worktrees stay under their parent,
  and the filtered rows and the Shift-click order follow the groups.
- `tests/worktree-order-browser.test.ts`: a pointer drag past the group's end and
  start, where the line shows, and Alt+Up and Alt+Down at the edge, and a
  tag picked from the row's menu with the keyboard, which stays on the row.
- `tests/phone-moves.test.ts`: every finger height lands inside the group.
- `tests/phone-move-browser.test.ts`: a tag set on the desktop moves the phone's
  row, and a touch drag stays in the group.

`tests/screens/phone-workspace.png` changed on purpose: the api-server Review
row is now after the Work rows. In the demo a worktree alone in its tag has
nowhere to go, so holding it opens its sheet at once.

Not tried: a desktop build, a real phone, macOS, Windows, and the full suite,
which CI runs.

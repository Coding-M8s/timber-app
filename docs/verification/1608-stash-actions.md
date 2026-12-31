# Pop, Apply, and Drop from Stashes (issue 1608)

Linux 7.3.9 x86_64, Bun 1.4.5, Git 2.56.1.

## What Git does, tried on throwaway repositories

- `git stash pop` takes `stash@{n}` only, not a hash; `git stash apply` takes a
  hash.
- `apply --index` that no longer fits ends with "conflicts in index. Try
  without --index." and writes nothing.
- `apply --index` of a stash with staged changes, with something staged in the
  worktree, resets the index and then refuses the merge: the staged changes are
  lost from the index.
- A merge refused over local changes still puts the stash's untracked files
  back.
- With an untracked file of the stash there already, the tracked changes are
  applied and then Git exits 128.

The app handles the last three; `tests/stash-actions.test.ts` covers each on a
real repository.

## Commands

- `bun run typecheck`, `bun run typecheck:desktop`: exit 0.
- `bun run test tests/stash-*.test.* tests/changes-*.test.*
  tests/commit-graph*.test.* tests/branch-menu*.test.*
  tests/remotes-section-browser.test.ts tests/discard-files*.test.*
  tests/file-viewer*.test.* tests/mock-file-changes.test.ts
  tests/index-writes.test.ts tests/commit-history.test.ts tests/store.test.ts
  tests/dialog*.test.* tests/engine-drift.test.ts
  tests/engine-contract/*.test.ts tests/engine-events*.test.ts
  tests/desktop*.test.ts tests/theme*.test.ts* tests/phone-appearance.test.ts
  tests/webkit-tests.test.ts`: 1366 pass, 6 skip, 0 fail, 72 files.
- `bun run test:webkit tests/stash-actions-browser.test.ts`: 2 pass.
- `bun run check:build`: exit 0.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: exit 0, no introduced issues.

## Not tried

The built desktop app, Windows, macOS, and the full suite (left to CI).

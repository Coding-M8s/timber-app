# Stash selected files from the Changes view (issue 1607)

Linux 7.3.9 x86_64, Bun 1.4.5, Git 2.56.1, Timber 0.5.10.

## Why not `git stash push -- <paths>`

Tried on throwaway repositories with Git 2.56.1: the stash recorded other
staged files too; a staged deletion or rename failed with "pathspec did not
match any file(s) known to git", and with `--include-untracked` only after the
stash was saved.

## Commands

- `bun run typecheck`, `bun run typecheck:desktop`: exit 0.
- `bun run test tests/changes-*.test.* tests/discard-files*.test.*
  tests/stash-files*.test.* tests/file-viewer*.test.*
  tests/mock-file-changes.test.ts tests/store.test.ts tests/dialog*.test.*
  tests/engine-drift.test.ts tests/engine-contract/*.test.ts
  tests/index-writes.test.ts tests/facts*.test.* tests/commit-graph*.test.*
  tests/engine-events*.test.ts tests/desktop*.test.ts
  tests/webkit-tests.test.ts`: 1191 pass, 6 skip, 0 fail, 58 files.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: exit 0.

## Not tried

The built desktop app, Windows, macOS, and the full suite (left to CI).

## After the rebase on issue 1618

- `bun run typecheck`, `bun run typecheck:desktop`: exit 0.
- The same `bun run test` files, with `tests/remote*.test.*` added: 1248 pass,
  6 skip, 0 fail, 62 files.
- `bun run check:fallow:quick`: no issues.
- `bun run check:build`: exit 0. The window's largest chunk is 3209.49 kB of
  the 3220 kB limit.

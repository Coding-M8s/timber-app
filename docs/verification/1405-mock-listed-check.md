# The mock refuses a worktree with the app's own check (issue 1405)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/listed-worktree.test.ts tests/mock-listed-worktree.test.ts tests/mock.test.ts tests/mock-terminals.test.ts tests/session-naming.test.ts tests/store.test.ts tests/file-manager.test.ts tests/folder-actions-format.test.ts tests/file-overlaps.test.tsx tests/launch-listing.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`: 538 pass, 1 skip, 0 fail.
- `bun run test tests/file-overlaps-git.test.ts tests/file-overlaps.test.tsx`: 25 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: exit 0, 7029 pass, 0 fail in its related test files,
  no introduced issues.
- Not tried: Windows, macOS, the desktop build.

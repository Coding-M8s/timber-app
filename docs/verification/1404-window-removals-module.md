# The window's removals in one module (issue 1404)

Run on Linux x86_64 (kernel 7.3.9) with Bun 1.4.5:

- `bun run test tests/window-removals.test.ts`: 19 pass, 0 fail.
- `bun run test` with it and every test file outside the browser tests that
  names a removal or a changed module (46 files, among them
  `done-background.test.tsx`, `store-phone-removals.test.ts`,
  `clean-up-merged.test.tsx`, `clean-up-merged-group.test.tsx`,
  `picked-worktrees.test.tsx`, `done-review.test.tsx`, and `store.test.ts`):
  1418 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  the changed files.
- Not tried: the browser tests, the built desktop app, Windows, macOS.

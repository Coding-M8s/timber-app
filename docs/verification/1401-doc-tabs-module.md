# File and diff tabs in one module (issue 1401)

Run on Linux x86_64 (kernel 7.3.9) with Bun 1.4.5:

- `bun run test tests/doc-tabs-module.test.ts` and, with it, every test file
  outside the browser tests that names a tab action or a changed module (39
  files, among them `doc-tabs.test.tsx`, `commit-graph-store.test.ts`,
  `doc-tabs-restart.test.ts`, `changes-view.test.ts`, and
  `changes-tab.test.tsx`): 744 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit` (coverage measured, as CI scores it): 3836 tests in
  178 files pass, no issues in the changed files.
- `bunx --no-install fallow audit --base origin/main` (coverage estimated):
  warns about the new tab rule's estimated CRAP score. The measured run above
  does not.
- Not tried: the browser tests, the built desktop app, Windows, macOS.

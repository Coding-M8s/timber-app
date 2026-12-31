# Group and sort worktrees (issue 1635)

Run on Linux x64 with Bun 1.4.5, and Google Chrome for Testing 159 for the
browser tests.

- `bun run test` with every changed or new test file, and
  `tests/settings*.test.ts*`, `tests/screens-*browser.test.ts`,
  `tests/sidebar*.test.ts*`, `tests/engine*.test.ts*`,
  `tests/phone-first-load.test.ts`, `tests/phone-*browser.test.ts`,
  `tests/phone-row*.test.ts*`, `tests/webkit-tests.test.ts`,
  `tests/theme*.test.ts`, `tests/phone-appearance*.test.ts*`,
  `tests/desktop-stylesheet*.test.ts`, `tests/worktree-folders*.test.ts`,
  `tests/repository*.test.ts*`, `tests/containers*.test.ts*`,
  `tests/mock-*.test.ts`, `tests/store*.test.ts`, and
  `tests/*preferences*.test.ts`: 2466 pass, 0 fail, in 203 files.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: passes. The phone page's first script is 698,875
  bytes of the 700,000 allowed. It was 699,551 before this change, and 700,601
  with it until Remove repository's confirm sheet was moved to the screens
  loaded later.
- `bun run test:screens:update`: the desktop pictures with the sidebar in them
  changed for the new button, and Settings, Layout for the new group.
- Not tried: Windows, macOS, a real phone, the built desktop app, the full
  suite.

After the review's fixes (a move keeps agent worktrees and arena attempts in
their places, Remove repository says when its sheet did not load, more tests)
and a rebase onto main at 4565ec91:

- The same `bun run test` set: 2417 pass, 0 fail, in 202 files. Main removed
  some test files since the run above.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: passes. The phone page's first script is 698,464
  bytes.
- `bun run test:screens:update` again for the pictures main had changed too.
- The pre-push hook (`bun run check:audit`, 504 related test files) then found
  one expectation the runs above missed, in `tests/app-shell.test.tsx`: the
  groups of Settings, Layout. Updated, it passes: 37 pass, 0 fail.

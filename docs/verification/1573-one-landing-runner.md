# One landing runner for the app and the mock (issue 1573)

Run on Linux x64 with Bun 1.4.5, the installed Git and Timber, and the pinned
Chrome:

- `bun run test tests/landing-runner.test.ts tests/mock-landing.test.ts
  tests/landing-run.test.ts tests/land-script.test.ts
  tests/landing-setup.test.ts tests/landing-state.test.ts
  tests/landing-screen.test.tsx tests/landing-screen-browser.test.ts
  tests/landing-order.test.ts tests/landing-merge.test.ts
  tests/landing-screen-format.test.ts
  tests/landing-check-suggestion.test.ts`: 148 pass, 0 fail.
- `bun run test tests/engine-contract/mock.test.ts
  tests/engine-contract/bun.test.ts`: 238 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.
- `bun run check:build`: exit 0. It first failed: the window's script had grown
  from 3,097.53 kB to 3,104.06 kB, past the warning limit of 3,100 kB, since
  the mock now carries the app's full landing rules. The limit is 3,150 kB now.
- Not tried: the desktop app, Windows, macOS, the full suite.

After the review's fixes, which added two tests:

- `bun run test tests/landing-runner.test.ts tests/mock-landing.test.ts
  tests/landing-screen.test.tsx tests/engine-contract/mock.test.ts`: 162 pass,
  1 skip, 0 fail.

After a rebase onto `11c8c06b`, with no conflicts: `bun run typecheck` no
errors, `bun run check:build` exit 0 (the window's script is 3,105.07 kB), and
the fallow audit no issues. The tests were left to CI.

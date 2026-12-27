# Phone plan limits on every screen (issue 1193)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7, and headless Google Chrome 151:

- `bun run test` with every `tests/phone-*.test.ts` and `tests/phone-*.test.tsx`,
  `tests/plan-limits*.test.ts*`, `tests/agent*.test.ts*`,
  `tests/screens-phone-browser.test.ts`, `tests/engine-contract/*.test.ts`,
  `tests/engine-drift.test.ts`, `tests/store.test.ts`, `tests/shutdown.test.ts`,
  `tests/no-agent-credentials.test.ts`, and `tests/webkit-tests.test.ts` (255
  files): 4008 pass, 1 skipped, 1 fail. The failure was
  `tests/phone-settings-gear.test.ts`, which still looked for the old header
  component.
- After that test was updated, `bun run test tests/phone-settings-gear.test.ts
  tests/phone-settings-gear-browser.test.ts tests/phone-plan-limits-browser.test.ts
  tests/plan-limits.test.tsx`: 60 pass, 0 fail.
- After the review's nits, `bun run test tests/phone-plan-limits.test.ts`: all
  pass.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings only.

- The first push's `bun run check:audit` refused `PlanLimitsButton`, which only
  browser tests ran (CRAP 30.1). After a render test was added to
  `tests/phone-plan-limits.test.ts`, that file: 16 pass, 0 fail, and
  `bun run check:audit`: no introduced issues.

Not tried: an iPhone (Safari or the home-screen app), so the issue's live check is
open and it stays open. Also not tried: a desktop app build with real agents,
WebKit, macOS, Windows, the full suite.

## After the rebase onto issue 1247

Two test support files conflicted: both sides had added an entry to the same
list, and both entries were kept.

- `bun run test` with the same files plus `tests/engine-core.test.ts`,
  `tests/worker-limit*.test.ts*`, and `tests/dispatch*.test.ts` (266 files): 4219
  pass, 1 skipped, 0 fail.
- `bun run typecheck`: no errors.

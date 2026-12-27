# Phone: a race from Dispatch, and its card on the board (issue 1324)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and headless Chrome:

- `bun run test` with 234 test files: every `tests/engine*.test.ts`, the theme,
  phone appearance, WebKit list, and desktop stylesheet tests, and each test
  file that imports the phone page, the phone protocol, the dispatch or race
  modules, or the engine core: 3942 pass, 0 fail.
- `bun run test tests/engine-contract/mock.test.ts
  tests/engine-contract/desktop.test.ts tests/engine-contract/bun.test.ts`:
  226 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: exit 0, no issues in the changed files.
- In headless Chrome, `tests/phone-dispatch-browser.test.ts` starts a race from
  the paired page, upright and sideways, and checks that the page keeps the
  window's height, that what is tapped is at least 44px, and that the board's
  race card opens its arena.
- Not tried: a real phone, a race with real agents and a real tracker, macOS,
  Windows, the full suite.

After the review's findings (tests for the race fields' handlers and a racer's
question, one board test, and two small tidies):

- `bun run test tests/phone-dispatch-browser.test.ts
  tests/phone-orchestration.test.tsx tests/phone-dispatch.test.tsx
  tests/label-rules.test.tsx`: 90 pass, 0 fail.
- `bun run typecheck`: no errors.

After rebasing onto main with issue 1325, which changed the race checks:

- `bun run typecheck`: no errors.
- `bun run test tests/crew-plan-runner.test.ts tests/crew-plan.test.tsx
  tests/phone-orchestration-plan-browser.test.ts`: 103 pass, 0 fail.

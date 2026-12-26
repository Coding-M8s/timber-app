# Bots that run by themselves get one module (issue 1292)

A refactor: `src/mainview/store/bot-work.ts` now holds what the store held for
the runner, the lifecycle, and the Slack items.

Run on Pop!_OS 24.04 (x86_64), Bun 1.4.5, Git 2.43.0, Google Chrome 151.

```sh
bun run test tests/bot-work.test.ts tests/bot-approval.test.ts tests/bot-lifecycle.test.ts tests/bot-overview.test.ts tests/bot-runner.test.ts tests/bots.test.ts tests/bots-panel.test.tsx tests/slack-items.test.ts tests/slack-format.test.ts tests/mock-slack.test.ts tests/phone-bots.test.tsx tests/bots-browser.test.ts tests/bot-runner-browser.test.ts tests/phone-bots-browser.test.ts
bun run typecheck
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

- Before the change, the nine bot and Slack test files without a browser
  passed (311 tests).
- After it, the fourteen files above passed (348 tests). No assertion in an
  existing test changed. The stand-in dependencies in
  `tests/bot-runner.test.ts` and `tests/bot-lifecycle.test.ts` changed with
  the two interfaces; the runner's stand-in now writes the "Could not take"
  line it is handed into its log, since the runner no longer logs it itself.
- `tsc --noEmit` and `check:fallow:quick` reported nothing.
- `fallow audit` passed with warnings: complexity in functions that were there
  before, and one duplicated block in `store.ts` that was there before. CI's
  `check:fallow` also scores test helpers and failed on one in
  `tests/bot-work.test.ts`, which was then split.

Not tried: the desktop app itself, a real Timber, a real Slack workspace, and
any other operating system.

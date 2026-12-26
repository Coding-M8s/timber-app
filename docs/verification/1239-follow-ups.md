# Follow-ups for a running worker (issue 1239)

Run on Linux x64 with Bun 1.4.5.

Timber side: Coding-M8s/timber#353 is released in Timber 0.5.7, which
`timber-pin.json` and `REQUIRED_TIMBER_VERSION` already name, and the installed
`timber --version` was 0.5.7. Provider terms were read again on 2026-12-26 and
nothing in them newly forbids what the recorded rules (issue 1227) allow.

Run after rebasing onto `origin/main` at e4c8fb43, with Git 2.43.0.

```sh
bun run test tests/follow-up-runner.test.ts tests/follow-up-terminals.test.ts \
  tests/crew-plan-runner.test.ts tests/crew.test.ts tests/engine-core.test.ts \
  tests/agent-registry.test.ts tests/orchestration-board.test.tsx \
  tests/dispatch-runner.test.ts tests/terminals-kept.test.ts tests/terminals.test.ts \
  tests/dispatched-workers.test.ts tests/settings.test.ts tests/store.test.ts \
  tests/mock-terminals.test.ts tests/engine-drift.test.ts tests/engine-contract/ \
  tests/orchestration-crew-browser.test.ts tests/session-launch.test.ts \
  tests/terminals-parts.test.ts tests/editor-launch.test.ts
```

1047 passed, 4 skipped, 0 failed.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passed with warnings.
  `adoptedLive` and `readCarry`, both already over the complexity thresholds,
  got higher.
- `bun run check:audit`, before the rebase: passed, 10203 tests with 0 failed.

## What the tests show

- Nothing is typed while an agent asks or works, over real pseudo-terminals
  with a script that reports its status through OSC 7501
  (`tests/follow-up-terminals.test.ts`).
- A waiting message shows on the card with its reason
  (`tests/orchestration-crew-browser.test.ts`).
- A message is typed once, also after a restart, and one cut short while it was
  typed waits for a press (`tests/follow-up-runner.test.ts`,
  `tests/terminals-kept.test.ts`).
- A worker sent back takes a place, and its message waits when none is free.
- A message for a worker whose agent ended stays on the card.

No real agent was run, and the desktop app was not built.

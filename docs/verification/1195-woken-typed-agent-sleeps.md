# A typed agent sleeps again after it wakes (issue 1195)

Run on Linux x64 with Bun 1.4.5 and Git 2.43. The agents are pretend ones: a
script that writes the files Claude Code writes for its running process.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns of two
  functions the change touched, `lookChosen` and `startedOf` in
  mock-terminals.ts, by an estimate, since there is no coverage here.
- `bun run test tests/terminals.test.ts`: 203 pass, 0 fail. The new test types
  the pretend agent into a real shell, puts it to sleep, and wakes it three
  times: each start has `--resume` with the same id.
- `bun run test` with tests/session-layout.test.ts,
  tests/session-layout-lost.test.ts, tests/session-layout-running.test.ts,
  tests/session-layout-panes.test.ts, tests/session-sleep.test.ts,
  tests/mock-terminals.test.ts, tests/sleep-window.test.tsx,
  tests/session-restore.test.tsx, tests/session-wakes.test.ts,
  tests/typed-agent.test.ts, tests/typed-agent-chip.test.tsx,
  tests/mock-sleeping-agents.test.ts, tests/phone-sleeping-plan.test.ts,
  tests/phone-demo-engine.test.ts, tests/desktop-panes.test.ts,
  tests/working-agents.test.tsx, tests/sleeping-chip-window.test.tsx,
  tests/sleeping-row-marks.test.tsx, tests/terminal-sessions.test.ts,
  tests/arena-sessions.test.ts, tests/arenas-view.test.tsx,
  tests/doc-tabs-restart.test.ts, tests/pane-saves.test.ts: 590 pass, 3
  skipped, 0 fail.
- `bun run test` with tests/phone-wake-browser.test.ts, the three files of
  tests/engine-contract, tests/terminals-kept.test.ts,
  tests/kept-agents.test.ts, tests/kept-sessions-crash.test.ts: 220 pass, 1
  skipped, 0 fail.
- The runs above came before three functions of mock-terminals.ts were split.
  After it, typecheck, the quick check, and the audit gave the same, and these
  ran again: tests/mock-terminals.test.ts, tests/sleep-window.test.tsx,
  tests/session-layout.test.ts, tests/session-restore.test.tsx, and
  tests/session-wakes.test.ts: 292 pass, 0 fail. The other files that use the
  mock engine, from tests/typed-agent.test.ts on in the list above but for
  tests/session-wakes.test.ts: 225 pass, 3 skipped, 0 fail.
  tests/phone-wake-browser.test.ts and tests/engine-contract/mock.test.ts: 58
  pass, 1 skipped, 0 fail.
- With `src/bun/session-layout.ts` as it is on `main`, the new tests of the
  main process fail, except the one that a woken agent not found is refused,
  which was so before.
- Not tried: the desktop app with a real Claude Code, macOS, Windows, and the
  full suite.

# Take Cursor out of the queue (issue 1232)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, on 2026-12-26.
No `cursor-agent` was run: the tests use a stand-in executable or a command
that is not on disk. The desktop build was not run.

## Commands

`bun run typecheck`: no errors.

`bun run test` with these files: `tests/agent-rules.test.ts`,
`tests/dispatch-offer.test.ts`, `tests/dispatch-runner.test.ts`,
`tests/dispatch-queue.test.ts`, `tests/dispatch-dialog.test.tsx`,
`tests/dispatched-workers.test.ts`, `tests/phone-dispatch.test.tsx`,
`tests/phone-dispatch-rules.test.ts`, `tests/orchestration-board.test.tsx`,
`tests/phone-orchestration.test.tsx`, `tests/phone-socket-engine.test.ts`,
`tests/phone-handlers.test.ts`, `tests/phone-bridge.test.ts`,
`tests/phone-samples.test.ts`, `tests/engine-drift.test.ts`,
`tests/engine-contract`, `tests/agent-registry.test.ts`,
`tests/preferences.test.ts`, `tests/terminals.test.ts`,
`tests/store.test.ts`, and the bot, Slack format, and status hook files that
import a changed module: all pass.

The browser and screenshot files of Dispatch, the Orchestration board,
Settings, and the phone's screens (`tests/*browser*.test.ts` with dispatch,
orchestration, or settings in the name, `tests/screens*.test.ts`, and
`tests/phone-screens-browser.test.ts`): all pass.

`bun run check:fallow:quick`: no issues.

`bunx --no-install fallow audit --base origin/main`: exit 0, with warnings
for complexity and duplication.

After the review's fixes, `bun run typecheck`, both fallow commands, the test
files that import a changed Dispatch or board module with
`tests/terminals.test.ts` and `tests/engine-contract` (21 files, 637 tests, 3
skipped), and `tests/dispatch-dialog-browser.test.ts` (6 tests) were run again:
all pass.

## Not checked

- A real `cursor-agent` install, its `agent` command included.
- The board's held line by eye in the built app, or on a real phone.
- Bots still start Cursor until issue 1254.

# Two tests that failed on a busy Windows machine (issue 1685)

Run on Windows 11 x64 with Bun 1.4.5 and Git 2.50.1.windows.1, with other
test runs on the same machine at the same time.

## The orchestrator pick (issue 1557 test)

Before the fix:

- Six runs at once of `bun test tests/orchestrator.test.tsx -t "1557"`: 2 of 6
  failed at line 298 with "This changed meanwhile. Look at the list again.".
  Alone it passed 3 of 3.
- A log in `pickStarting` (taken out again) showed the saved "Claude Code" chat
  came back with `briefed: true` in the failing runs and `undefined` in the
  passing ones. The mock engine presses Enter on the starting prompt 100 ms of
  real time after pasting it (`PROMPT_ENTER_MILLISECONDS`), and marks the chat
  briefed then. When the first app took longer than that to quit, the chat was
  briefed, so the message the test passed to the third pick no longer matched.
- With `await Bun.sleep(300)` put in before the first quit (taken out again):
  1 fail, the same message, every run.

After the fix (the first app holds new agents, so that prompt is never sent):

- With the same 300 ms sleep: 1 pass, 0 fail.
- Eight runs at once of `bun test tests/orchestrator.test.tsx -t "sleeping chat picked"`: 8 pass.
- `bun test tests/orchestrator.test.tsx`: 26 pass, 0 fail.

## The dispatch limit (mock engine contract)

Before the fix:

- `bun test tests/engine-contract/mock.test.ts -t "the limit is kept"`: 1 fail,
  timed out after 5000 ms at 6380 ms. The fingerprint mismatch printed with it
  came after the time limit, as the test went on while the file moved on.
- The same with `--timeout 120000`: 1 pass, in 7.7 s. Nothing was wrong but
  the time: 14 asks, each fingerprinting three checkouts with four Git runs
  before and after.

After the fix (120 s on Windows, the run's own limit elsewhere):

- `bun test tests/engine-contract/mock.test.ts -t "the limit is kept"`: 1 pass.
- `bun test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts -t "dispatch"`: 30 pass, 0 fail, 78.75 s.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 2 changed files.
- Not tried: Linux, macOS, the full suite.

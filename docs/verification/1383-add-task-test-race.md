# The add-task contract test waits for its command (issue 1383)

The main process's engine in `tests/engine-contract/engines.ts` hands a `timber crew` command on
without waiting for it, and `reply()` gave up after 20 beats 20 ms apart, answering null as it does
for a command that waits for the person. `reply()` now awaits the handling the beat started.

Run on Linux x64 with Bun 1.4.5, Git 2.43.0 and Timber 0.5.9.

## Handled late

Each run is `bun test --timeout=30000 tests/engine-contract/bun.test.ts -t "asks to add a task"`,
with a temporary `await Bun.sleep(1000)` before the harness's `command:` calls
`crewHeard?.command`, under `if (true)` (every command) or `if (request.id.endsWith("2"))`
(only the add the test reads the plan after).

| Delayed command | Harness before | Harness after |
| --- | --- | --- |
| Every one | fails at `suites/crew.ts:121` | 1 pass |
| Only the add | fails at `suites/crew.ts:127`, as CI did | 1 pass |

The delay is not kept.

## Checks

- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts`: 233 pass, 1 skip, 0 fail.
- The add-task test 30 times in a row beside 36 busy loops (18 processors): 30 pass, 0 fail.
- `bun run typecheck`: exit 0.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed file.

## An add never recorded

None found by reading: an `add` answers null only after the plan has it, and plan writes run one at a
time through the settings holder. If it ever happens, the test now fails at `suites/crew.ts:127` every
time, rather than being mistaken for a slow run.

Not tried: the failure was not reproduced without the added delay. Windows, macOS and the full suite
were not run.

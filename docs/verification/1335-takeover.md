# 1335: one takeover module

## The design compared with the code before it moved

Both runners did the same: save the switch as pending (refusing where that
failed), mark it as running and tell, close the old agent, write the handover,
start the new one, then put the record back (nothing closed), keep it with why
(no agent started), or keep who took over, and unmark it.

They differed in what can refuse a switch, a worker's place in Dispatch, the
crew plan's turn around the orchestrator's close and start, starting an
unfinished worker switch with nothing to close, the record's key, how an
unfinished switch is caught up with, and when a dismissed record is dropped.

The module (`src/shared/takeover.ts`) takes the common steps and leaves the
differences with the runners. Closing the issue was the other choice: the
interface has about a dozen members for a short body. It was built for the one
set of rules and its tests, not to save lines: what keeps the old agent and
what is a failed start, which saves may fail, and that the mark and the place
are settled on every path were all written twice.

The two sequences with the module's interface are barely shorter, and the
source as a whole grew by 87 lines (215 added, 128 removed under `src/`):

| Lines | Before | After |
| --- | --- | --- |
| Worker sequence | 115 | 90 |
| Orchestrator sequence | 76 | 70 |
| `Takeover` interface | 0 | 25 |
| Total | 191 | 185 |

The module itself is 115 lines with its comments.

## Behaviour

Tests for four things the runners did and no test held were added first and
passed on the code before the change: trying an unfinished worker switch again
drops the waits, a switch that cannot be saved closes nothing, the
orchestrator is closed and started inside the crew plan's turn, and one that
changed meanwhile is not closed.

Two differences remain, neither visible in ordinary use:

- A worker switch that cannot be saved now tells the list once more, which
  sends nothing where the list is unchanged.
- The orchestrator's record after a switch is built from the one saved as
  pending, not from a new read. They differ only where the repository was
  removed from the list and added again while the switch ran; the history of
  who led is then kept.

## Commands

```sh
bun run test tests/takeover.test.ts tests/worker-limit-runner.test.ts tests/orchestrator-switch.test.tsx tests/worker-limit.test.ts tests/worker-limit-card.test.tsx tests/orchestration-wiring.test.ts tests/mock-orchestration.test.ts tests/review-loop-runner.test.ts tests/handover-changes-git.test.ts
bun run typecheck
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

172 tests passed, 0 failed. Type check and both Fallow commands passed; the
audit reported no introduced findings. The desktop app was not built or run.

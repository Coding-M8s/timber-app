# One module wires Orchestration (issue 1331)

Linux x86_64, Bun 1.4.5.

## The mock's four missing calls

`tests/mock-orchestration.test.ts`, written first and run against the mock
engine as it was: 4 fail (a message waiting for a limit reset stayed after the
agent went on; a merged pull request left its worker stopped; turning
Orchestration off told nothing about the orchestrator; a turn made the
orchestrator switch look once, not twice). With the shared wiring: 4 pass.

## Checks

```
bun run typecheck
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
bun run test tests/*{dispatch,follow-up,worker-limit,review-loop,crew,orchestrat,scorecard,plan-limit,race,mock-}*.test.ts* \
  tests/engine-*.test.ts tests/engine-contract/*.test.ts tests/orchestration-*.test.ts* \
  $(grep -rlE "readWorkerLimits|readFollowUps|readReviewLoops|readDispatches|readCrewPlan|dispatchIssues|readScorecard" tests --include=*.test.ts --include=*.test.tsx)
```

Typecheck: no errors. Fallow: no issues, none introduced. Tests: 1891 pass,
4 skip, 0 fail, in 83 files.

After the rebase onto the branch with issue 1333, the same with
`tests/store.test.ts` added: 1933 pass, 4 skip, 0 fail, in 84 files.

Not run: the desktop build.

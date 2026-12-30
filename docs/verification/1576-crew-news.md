# 1576: one module for what the orchestrator hears of its workers

Machine: Linux x86_64 (Pop!_OS), Bun 1.4.5. No desktop build and no running
app: the change has no visible part.

## Nothing else writes the six lists

```sh
grep -nE "[{,] *(events|sent|running|reported|pulls|asked)( *[:,}]|$)" \
  src/shared/{crew,dispatch,race,follow-up,orchestrator,worker-limit,review-loop,check-return}*.ts \
  | grep -v crew-news.ts
```

The hits left that are one of the six lists are in `crew-plan.ts`:
`noCrewPlan`, which makes the empty lists, and `readCrewPlanSaved`, which
reads them from the settings file. The other hits are local variables and
fields of other records with the same names.

## Commands

```sh
bun run typecheck          # exit 0
bun run typecheck:desktop  # exit 0
bun run test $(ls tests/{crew,dispatch,follow-up,review-loop,worker-limit,check-return,mock-dispatch,mock-orchestration,orchestration,orchestrator,phone-crew,phone-orchestration,engine-drift,race,dispatched-workers}*.test.ts* | grep -v browser)
                           # 42 files: 1129 pass, 3 skipped, 0 fail
bun run test tests/store.test.ts tests/landing-screen.test.tsx
                           # 130 pass, 0 fail
bun run test tests/engine-contract/{mock,bun,phone}.test.ts tests/engine-core.test.ts tests/mock-listed-worktree.test.ts
                           # 304 pass, 0 fail
bunx --no-install fallow audit --base origin/main  # no introduced issues
bun run check:fallow:quick                         # no issues found
```

Not tried: browser tests, the full suite, a real orchestrator, other platforms.

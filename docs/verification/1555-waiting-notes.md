# Waiting notes for a held `send` or `delegate` (issue 1555)

Run on Linux x86_64 with Bun 1.4.5.

## Commands

- `bun run test tests/crew.test.ts tests/crew-plan-runner.test.ts tests/follow-up-runner.test.ts tests/orchestration-wiring.test.ts tests/mock-orchestration.test.ts tests/crew-plan.test.tsx tests/phone-crew.test.tsx tests/phone-follow-ups.test.tsx tests/engine-drift.test.ts`:
  442 pass, 3 skip, 0 fail, across 9 files. After the review's test fix,
  `bun run test tests/crew.test.ts`: 72 pass, 3 skip, 0 fail.
- With the check that the session is still there taken out of
  `src/bun/crew.ts`, "is not written for a session that went while its reason
  was read" fails; with it back, it passes.
- `bun run test:change --quick`: exit 0, 353 pass, 3 skip, 0 fail, across 21
  files. It left out 294 files.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  (15 inherited findings).

## By hand

Timber's CLI from its `main` branch (commit 43aa9bf) ran
`crew send GH-12 message.md` against a crew folder made by this app's
`createCrewAsks`, with the command and its note's words pretended. After its
wait it exited 3 and printed:

```
Not accepted yet: it waits for the person to press Send now on the worker's card. This worker is not in the approved plan. Run the same command again to keep waiting.
```

The installed Timber 0.5.10 was not used: it takes no notes.

## Not tried

The built desktop app with a real orchestrator, a phone, Windows (which has no
crew folders), macOS, and the full suite.

## After a rebase onto `main` (77d6b8a1, issue 1560)

One import in `src/mainview/crew-plan-format.ts` conflicted; both sides kept.

- `bun run test tests/crew.test.ts tests/crew-plan-runner.test.ts tests/follow-up-runner.test.ts tests/orchestration-wiring.test.ts tests/mock-orchestration.test.ts tests/crew-plan.test.tsx tests/phone-crew.test.tsx tests/phone-follow-ups.test.tsx tests/engine-drift.test.ts tests/phone-handlers.test.ts`:
  481 pass, 0 fail, across 10 files.
- `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: clean.


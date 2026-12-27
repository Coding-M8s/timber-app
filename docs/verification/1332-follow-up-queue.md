# The follow-up queue is the only writer of waiting messages (issue 1332)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/follow-up-queue.test.ts tests/follow-up-runner.test.ts tests/check-return-runner.test.ts tests/review-loop-runner.test.ts tests/crew-plan-runner.test.ts tests/dispatched-workers.test.ts tests/orchestration-wiring.test.ts tests/mock-orchestration.test.ts tests/worker-limit-runner.test.ts tests/crew-race.test.ts tests/follow-up-terminals.test.ts`: 271 pass, 0 fail.
- `bun run test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`: 225 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `git grep -nE "followUps: (\[|followUpsOf|\(?saved|saved\.|.*filter)" -- src`
  finds no edit of the saved list outside `src/shared/follow-up-queue.ts`:
  three hits are in that file, and the other three are a sample review, the
  Sync dialog's commands, and the empty list a card is compared with. What else
  names the list only keeps it:
  `savedOf` and `withSaved` in `src/bun/dispatched-workers.ts` copy it from and
  to the repository's settings entry, and `src/shared/settings.ts` reads and
  writes the file.

One difference from before: a message refused for a full queue inside the
write (only when the queue filled between the look and the write, or for the
person's and the orchestrator's, which are judged there) now rewrites the
settings file unchanged. Should that write fail, the answer is that it could
not be saved.

Not tried: Windows, macOS, the full suite, the desktop app.

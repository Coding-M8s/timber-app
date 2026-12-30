# Orchestrator messages to a worker, and waiting messages on the phone (issue 1529)

Linux x86_64 (kernel 7.3.9), Bun 1.4.5, Git 2.43.0, Timber 0.5.10, Google
Chrome 151.

## Commands and results

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn.
  Nothing introduced. `whyNeedsPress` went from cyclomatic 11 to 12, which the
  audit reports and does not gate on.
- `bun run check:build`: built.
- The related test files, 124 of them:

  ```sh
  bun run test $(ls tests/{orchestration,phone-orchestration,phone-crew,crew,follow-up,dispatch,mock-,review-loop,worker-limit,check-return,theme,settings}*.test.ts* tests/{phone-appearance,desktop-stylesheets,phone-field-size-browser,phone-bridge,phone-handlers,phone-protocol,phone-writes,phone-follow-ups,event-hub,engine-drift,store,dispatched-workers,phone-page-browser,phone-screens-browser}*.test.ts* tests/webkit-tests.test.ts tests/engine-contract/*.test.ts 2>/dev/null | sort -u)
  ```

  2361 pass, 4 skip, 1 fail. The failure was the list of writing methods in
  `tests/phone-bridge.test.ts`, which did not have `changeFollowUp`.
- After adding it, and the changes from review:

  ```sh
  bun run test tests/phone-follow-ups.test.tsx tests/phone-orchestration-follow-ups-browser.test.ts tests/phone-crew-questions.test.tsx tests/phone-orchestration.test.tsx tests/terminals.test.ts tests/follow-up-runner.test.ts tests/crew-plan-runner.test.ts tests/phone-protocol.test.ts tests/phone-bridge.test.ts
  ```

  640 pass, 0 fail. `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, and the fallow audit were run again: no errors,
  and the audit exits 0.

## Seen

`tests/phone-orchestration-follow-ups-browser.test.ts` in headless Chrome at
390 by 844 and turned to 844 by 390, over the real bridge and handler set with
a stand-in for the follow-up runner: a worker's card shows each waiting
message with why it waits, stays square, and Send now and Remove take it away.
Screenshots of both ways were looked at.

## Not checked

- A real phone.
- A real orchestrator sending to a real worker in the built desktop app.
- WebKit: the new browser test is in its list, and was run in Chrome only.

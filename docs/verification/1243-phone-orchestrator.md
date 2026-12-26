# Issue 1243: the orchestrator and its plan on a phone

Run on Linux x86_64 with Bun 1.4.5 and headless Chrome. No desktop app was
built, and no real phone was used.

## Commands

```
bun run typecheck
bun run test tests/phone-crew.test.tsx tests/phone-orchestration.test.tsx tests/phone-crew-questions.test.tsx tests/orchestrator.test.tsx tests/crew-plan.test.tsx tests/crew-plan-runner.test.ts tests/phone-dispatch.test.tsx tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-orchestration-question-browser.test.ts tests/phone-dispatch-browser.test.ts tests/orchestration-plan-browser.test.ts tests/engine-contract/ tests/engine-drift.test.ts tests/engine-core.test.ts tests/phone-handlers.test.ts tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts tests/store.test.ts tests/phone-action-params.test.ts tests/webkit-tests.test.ts tests/session-layout.test.ts
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

Run on the branch rebased onto `main` with issues 1239 and 1288 in it:

- `bun run typecheck`: no errors.
- The test files above: 1045 pass, 1 skip, 0 fail, across 24 files.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
  No suppression was added.

The pre-push check then found an older allowlist test in
`tests/phone-protocol.test.ts` and screen functions that only browser tests
ran. After adding the names to the allowlist and render tests for the screens:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-crew.test.tsx tests/phone-protocol.test.ts tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration.test.tsx`:
  57 pass, 0 fail.

Rebased again onto `main` with issues 1289 and 1290 in it. The two plan screens
moved into `src/phone/navigation.ts`:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-navigation.test.ts tests/phone-app-parts.test.ts tests/phone-issue-board.test.ts tests/phone-crew.test.tsx tests/phone-orchestration.test.tsx tests/phone-dispatch.test.tsx tests/phone-crew-questions.test.tsx tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-orchestration-question-browser.test.ts tests/phone-dispatch-browser.test.ts`:
  186 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.

CI then found that `tests/phone-field-size-browser.test.ts`, which names every
text field of the phone page, did not know the plan screens' fields. Each got a
`name`, and two tests open the screens and measure them:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-field-size-browser.test.ts`: 20 pass, 0 fail.

## Seen

`tests/phone-orchestration-plan-browser.test.ts` pairs the shipped phone page
with the mock engine through the real bridge and phone rules, upright and
turned sideways. It starts the orchestrator with a typed goal, changes and
removes a task and approves, pauses and resumes, sees a plan replaced both
when told and when not told, and checks that the page never grows past the
window and that no button is smaller than a finger. Screenshots of the board,
Review plan, and Plan work were looked at in both orientations.

## Not checked

- A real phone, its keyboard over the new fields, and turning it.
- WebKit. The browser test is on the WebKit list and CI runs it there.
- That no `crewPlanChanged` reaches a phone while Orchestration is off: the
  line is in `src/bun/index.ts`, which no test loads, as for
  `dispatchesTold`.

# Clear the approved plan from the phone (issue 1560)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and headless Chrome:

- `bun run test tests/phone-crew.test.tsx tests/crew-plan.test.tsx tests/phone-handlers.test.ts tests/phone-protocol.test.ts tests/phone-field-size-browser.test.ts tests/phone-socket-engine.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/engine-drift.test.ts tests/phone-orchestration.test.tsx tests/phone-orchestration-browser.test.ts tests/phone-orchestration-question-browser.test.ts tests/phone-orchestration-plan-browser.test.ts tests/phone-appearance.test.ts tests/theme.test.ts tests/phone-bridge.test.ts tests/phone-demo-engine.test.ts tests/phone-dispatch-browser.test.ts tests/dispatch-runner.test.ts tests/dispatch-records.test.ts tests/crew-answers.test.tsx tests/crew-notifications.test.ts tests/mock-orchestration.test.ts tests/mock-dispatch.test.ts tests/crew-plan-runner.test.ts tests/crew-added.test.tsx tests/crew.test.ts tests/crew-race.test.ts tests/review-loop-card.test.tsx tests/orchestration-reads.test.ts tests/dispatched-workers.test.ts tests/orchestration-crew-browser.test.ts tests/phone-sideways.test.ts tests/phone-settings-gear.test.ts tests/button-look.test.ts tests/dialog-dismiss.test.ts tests/phone-samples.test.ts tests/desktop-stylesheets.test.ts tests/orchestration-plan-browser.test.ts`: 1278 pass, 4 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run check:build`: built, no warnings.

The browser tests clear a plan open and collapsed against the real bridge and
phone rules with the mock engine as the desktop, at 320px wide both ways, and
stop and restart the bridge during a clear.

Not tried: a real phone, an iPhone, Windows, macOS, the packaged desktop, the
full suite.

After the review's fixes (the sheet closes before the plan is read again, a
320px check of the collapsed heading, comments, and a doc sentence):

- `bun run test tests/phone-orchestration-plan-browser.test.ts tests/phone-crew.test.tsx tests/crew-plan.test.tsx`: 75 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and the fallow audit: pass.

The pre-push hook's `bun run check:audit`, which scores with coverage and leaves
browser tests out, then reported `ClearPlanSheet` as untested. After a render
test of the sheet was added to `tests/phone-crew.test.tsx`:

- `bun run test tests/phone-crew.test.tsx`: 30 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:audit` runs again in the hook.

After a rebase onto issue 1529, with one conflict in `OrchestrationScreen.tsx`
resolved by keeping both changes:

- `bun run test tests/engine-contract/phone.test.ts`, which now runs the crew suite, the clear included, on the phone's engine: 59 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, and the fallow audit: pass.
- The other tests above were not run again here. CI runs them.

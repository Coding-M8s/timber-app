# Phone: answer questions on the board's cards (issue 1236)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Google Chrome 151.

- `bun run test tests/phone-orchestration-question-browser.test.ts tests/phone-orchestration.test.tsx tests/phone-crew-questions.test.tsx tests/phone-handlers.test.ts tests/engine-drift.test.ts tests/phone-protocol.test.ts tests/phone-bridge.test.ts tests/phone-workspace-reads.test.ts tests/phone-samples.test.ts tests/phone-socket-engine.test.ts tests/card-question.test.tsx tests/orchestration-board.test.tsx tests/orchestration-question-browser.test.ts tests/phone-answer-browser.test.ts tests/phone-demo-engine.test.ts tests/phone-current-desktop.test.ts tests/webkit-tests.test.ts tests/phone-field-size-browser.test.ts`: 549 pass, 0 fail.
- `bun test --coverage --coverage-reporter=lcov --coverage-dir=coverage` over `tests/phone-*`, the card question, orchestration, drift, agent question, and crew test files: 3001 tests across 204 files, 1 fail (a new text box that `phone-field-size-browser.test.ts` did not open yet, fixed after it).
- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json` with that coverage: two functions only browser tests run were over the CRAP limit. Both were split.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: pass, nothing introduced, no suppression added.
- `tests/phone-orchestration-browser.test.ts`, run alone, failed one test twice ("Never happened: the row scrolled to the card"), and failed the same way with this change taken out. It passed in the coverage run above.
- Not tried: a real iPhone or Android phone, the keyboard over a card held sideways, macOS, Windows, the full suite.

After rebasing onto `main` with issue 1237 (five conflicts, both sides kept):

- `bun run test` with the files above and `tests/phone-dispatch-rules.test.ts`, `tests/phone-dispatch.test.tsx`, `tests/phone-dispatch-browser.test.ts`, `tests/dispatch-dialog-browser.test.ts`, `tests/dispatch-runner.test.ts`, `tests/label-rules.test.tsx`, `tests/store.test.ts`: 773 pass, 0 fail across 25 files.
- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main` and `bun run check:fallow:quick`: no introduced issues.

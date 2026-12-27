# The app and the mock share the rules for Dispatch's saved records (issue 1399)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/mock-dispatch.test.ts tests/mock-orchestration.test.ts tests/orchestrator-switch.test.tsx tests/crew-plan.test.tsx tests/crew-answers.test.tsx tests/crew-added.test.tsx tests/crew.test.ts tests/check-return.test.ts tests/phone-orchestration.test.tsx tests/phone-dispatch.test.tsx tests/phone-demo-engine.test.ts tests/phone-current-desktop.test.ts tests/phone-answer-screens.test.tsx tests/phone-arena-screens.test.tsx tests/phone-clean-up.test.tsx tests/phone-direct-screens.test.tsx tests/phone-workflows.test.tsx tests/quick-fix-window.test.tsx tests/quick-fix.test.ts tests/stacked-start-window.test.tsx tests/dispatch-dialog.test.tsx tests/store.test.ts tests/orchestration-reads.test.ts tests/orchestration-wiring.test.ts tests/orchestration-board.test.tsx tests/arenas-view.test.tsx tests/orchestrator.test.tsx tests/sidebar-tags.test.ts tests/dispatch-records.test.ts tests/dispatched-workers.test.ts tests/engine-drift.test.ts tests/repository-list.test.ts tests/phone-dispatch-browser.test.ts tests/dispatch-dialog-browser.test.ts tests/orchestration-crew-browser.test.ts tests/orchestration-plan-browser.test.ts tests/orchestration-review-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-orchestration-plan-browser.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts`: 1084 pass, 4 skip, 0 fail, 1088 tests across 41 files.
- `tests/dispatched-workers.test.ts` is unchanged and passes: the settings file is written and read as before.
- A throwaway test over `createDemoEngine`, not committed: after several listings the phone demo still has its worker, both race attempts, and both queued issues.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues, 11 inherited findings excluded.
- Not tried: Windows, macOS, the full suite, the desktop build.

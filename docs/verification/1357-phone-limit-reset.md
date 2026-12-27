# Phone: Refresh and use a limit reset from the Plan limits sheet (issue 1357)

Run on Linux x64 with Bun 1.4.5 and headless Chrome.

- `bun run test tests/agent-usage-reader.test.ts tests/phone-plan-limits.test.ts tests/plan-limits.test.tsx tests/engine-drift.test.ts tests/phone-protocol.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts tests/phone-bridge.test.ts tests/phone-writes.test.ts tests/phone-plan-limits-browser.test.ts tests/plan-limits-resets-browser.test.ts tests/plan-limits-fit-browser.test.ts tests/store.test.ts tests/phone-demo-engine.test.ts tests/phone-field-size-browser.test.ts tests/theme.test.ts tests/phone-appearance.test.ts tests/phone-screens-browser.test.ts tests/phone-workspace-reads.test.ts tests/phone-report-queue.test.ts tests/agent-usage-key.test.ts tests/plan-hold.test.ts tests/phone-samples.test.ts tests/phone-socket-engine.test.ts tests/phone-handlers.test.ts`:
  1053 pass, 1 skip, 0 fail, in 26 files.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues. No suppression was added.

No reset of a real account was used: the desktop side was checked with a shell
script that stands in for Codex, and the phone's with stand-in handlers and the
demo's mock engine.

The phone's sheet and the window's readout are one component
(`src/mainview/components/LimitsPanel.tsx`). The sheet and its question were looked at in screenshots of the demo at 320px.

Not tried: a real phone (no iPhone or Android phone), a real Codex account, the
built desktop app, Windows, macOS, and the full suite.

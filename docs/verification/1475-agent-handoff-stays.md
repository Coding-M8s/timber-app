# A worktree made by an agent no longer takes over the view (issue 1475)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/handoffs.test.ts tests/worktree-handoff-store.test.ts tests/host-protocol.test.ts tests/session-host.test.ts tests/kept-sessions.test.ts tests/terminals.test.ts tests/terminals-kept.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/repository-agents.test.tsx tests/status-files.test.ts tests/start-work.test.tsx`: 658 pass, 1 skip, 0 fail.
- `bun run test tests/adopt-worktree.test.tsx tests/agent-model.test.ts tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx tests/check-out-pull-request.test.tsx tests/new-worktree-agent.test.tsx tests/phone-action-plan.test.ts tests/phone-workflows-browser.test.ts tests/phone-workflows.test.tsx tests/run-setup-dialog.test.tsx tests/setup-wait.test.ts tests/start-workflow-dialog.test.tsx tests/status-files-split.test.ts tests/terminal-sessions.test.ts`: 366 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: pass, nothing introduced.
- Not tried: the built desktop app with a real agent running `timber new`, Windows, macOS, the full suite.

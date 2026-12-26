# Session start: one set of rules for what a request may start (issue 1285)

Run on Linux x64 with Bun 1.4.5:

- Before the change, `bun run test tests/open-request.test.ts tests/mock-terminals.test.ts tests/terminals.test.ts tests/terminals-kept.test.ts tests/terminals-windows.test.ts tests/terminals-parts.test.ts tests/worktree-setup-session.test.ts tests/workflow-agent-session.test.ts tests/arena-sessions.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/multiplexers.test.tsx tests/session-wakes.test.ts`: 694 pass, 16 skip, 0 fail.
- After it, `bun run test tests/session-start-rules.test.ts tests/open-request.test.ts tests/mock-terminals.test.ts tests/terminals.test.ts tests/terminals-kept.test.ts tests/terminals-windows.test.ts tests/terminals-parts.test.ts tests/worktree-setup-session.test.ts tests/workflow-agent-session.test.ts tests/arena-sessions.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/multiplexers.test.tsx tests/session-wakes.test.ts tests/session-naming.test.ts tests/session-restore.test.tsx tests/agent-sign-in-login.test.tsx tests/rebase-dialog.test.tsx tests/store.test.ts tests/mock-dispatch.test.ts tests/mock-sleeping-agents.test.ts tests/sleep-window.test.tsx tests/terminal-sessions.test.ts tests/phone-demo-engine.test.ts tests/engine-drift.test.ts tests/engine-core.test.ts tests/sessions.test.tsx`: 1145 pass, 16 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: 7162 pass, 19 skip, 0 fail in 350 related test files; no issues in the changed files.
- Not tried: Windows, macOS, the full suite, the desktop app by hand.

# Sign in through the agent's own login (issue 348)

Run on Linux x86_64 (kernel 7.2.15) with Bun 1.4.5, Git 2.43.0, Timber
0.5.4, and Chromium 1228 for the browser tests.

## The login commands

Each login was read from the installed agent's own `--help` on 2026-12-20,
with nothing run that signs in or out:

- Claude Code 2.1.353: `claude auth --help` lists `login`, "Sign in to your Anthropic account".
- Codex CLI 0.179.0: `codex login --help`, "Manage login", with `status` as its subcommand.
- Cursor CLI 2026.12.15-99da7c2: `cursor-agent login --help`, "Authenticate with Cursor".
- Antigravity CLI 1.6.1: `agy login --help`, "Sign in to your account".
- Grok Build 1.0.92: `grok login --help`, "Sign in to Grok".
- OpenCode 2.4.1: `opencode auth login --help`, "connect an integration".
- GitHub Copilot CLI: the `copilot` on the PATH only says "GitHub Copilot CLI
  was not found", so nothing was checked, and it gets no Sign in.
- Gemini CLI, Qwen Code, Amp, and Pi were not installed.

## Checks

- `bun run test tests/agent-registry.test.ts tests/agent-row-pick.test.tsx tests/agent-sign-in-browser.test.ts tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx tests/agent-skill-ui.test.tsx tests/agents-section-parts.test.ts tests/agents.test.tsx tests/arena-sessions.test.ts tests/arenas-view.test.tsx tests/check-out-pull-request.test.tsx tests/dialogs-parts.test.tsx tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts tests/feedback.test.tsx tests/generate-store.test.tsx tests/mock-terminals.test.ts tests/multiplexers.test.tsx tests/new-worktree-agent.test.tsx tests/new-worktree-dialog.test.tsx tests/new-worktree-workflow.test.tsx tests/open-dialog.test.tsx tests/open-request.test.ts tests/operation-dialog-parts.test.ts tests/phone-action-plan.test.ts tests/phone-workflows.test.tsx tests/plan-limits.test.tsx tests/repository-agents.test.tsx tests/setup-prompt.test.tsx tests/start-work.test.tsx tests/status-hooks-ui.test.tsx tests/store-state.test.ts tests/store.test.ts tests/terminal-sessions.test.ts tests/terminals-parts.test.ts tests/terminals.test.ts tests/workspace-hooks.test.tsx tests/worktree-handoff-store.test.ts`: 1266 pass, 0 fail, across 39 files. It includes the new
  tests/agent-sign-in-login.test.tsx, the Sign in cases in
  tests/engine-contract/suites/terminals.ts (both engines on a real
  repository, with a pretend `codex` that prints its arguments), the
  main process's test in tests/terminals.test.ts (only `login` is passed,
  `CODEX_HOME` is the row's folder, the session is not saved, and it stays
  ended), and tests/agent-sign-in-browser.test.ts in Chromium (Settings
  closes and the session starts after the dialog shows `codex login`; the
  New worktree dialog is put aside, the login's terminal has the keyboard,
  and the dialog shows again with its typed name and Codex still picked).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns that
  `place` and `startSession` in src/bun/terminals.ts, `open` in
  src/mainview/engine/mock-terminals.ts, and `openDialog` in
  src/mainview/store/store.ts each grew by one or two branches.
  No suppression was added.
- No U+2014 in the changed files.

## Not tried

- A real login run through the app: no agent was signed out and back in.
- The desktop build, macOS, Windows, and the full suite.

## After the first CI run

CI's test (4/5) and webkit jobs failed in tests/status-hook-dialog-browser.test.ts:
"Never happened: the OpenCode row says its hook is off". OpenCode now gets
Sign in, and the Sign-in line had taken the status line's `agent-status`
class, which that test selects. The Sign-in line now has classes of its own
(`agent-sign-in-row`, `agent-sign-in-inline`), styled by the same rules.

- `bun run test tests/status-hook-dialog-browser.test.ts tests/agent-sign-in-browser.test.ts tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx`: 52 pass, 0 fail.
- `bun run test tests/dialog-dismiss-browser.test.ts tests/plan-limits.test.tsx tests/status-hooks-ui.test.tsx tests/store.test.ts`: 165 pass, 0 fail.
- `bun run typecheck`: no errors. `bunx --no-install fallow audit --base origin/main`: exit 0.

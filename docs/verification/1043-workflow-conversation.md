# Timber knows the conversation of every agent it starts (issue 1043)

Run on Linux x86_64 (kernel 7.2.15) with Bun 1.4.5, Git 2.43.0, and Timber 0.5.4.

## The agents' subcommands

- `claude --help` of Claude Code 2.1.353: "Usage: claude [options] [command] [prompt]", with the commands accept-program, agents, attach, auth, auto-mode, doctor, gateway, import, install, logs, mcp, plugin|plugins, purge, respawn, rm, setup-token, stop|kill, ultrareview, update|upgrade. These are Claude Code's `subcommands` in the registry.
- `grok --help` of Grok Build 1.0.92: "Usage: grok [OPTIONS] [PROMPT]... [COMMAND]", with the commands agent, clone, completions, dashboard, doctor, du (alias disk-usage), export, help, inspect, leader, login, logout, mcp, memory, models, plugin, sessions, setup, trace, update, usage, version (alias v), worker, worktree, wrap. These are Grok Build's `subcommands`.
- Qwen Code and Pi were not installed, so their subcommands were not checked: their `subcommands` is null and a prompt first still starts them as typed. Codex and Cursor CLI take no new id, and keep null too.

## A decision made with the owner

The issue asks that an agent Timber gave an id it never wrote sleeps whole. A
workflow's own agent sleeps as its agent typed into a Terminal chip, which
keeps no arguments, so with no conversation it would wake as a shell. Asked in
the session, the owner chose to refuse its sleep instead, with the workflow's
reason, until the agent writes it; the save at quit reads it again meanwhile.

## Tests

- `bun run test tests/agent-format.test.ts tests/agent-registry.test.ts tests/agent-resume.test.ts tests/agents-section-parts.test.ts tests/mock-terminals.test.ts tests/terminals.test.ts tests/session-layout.test.ts tests/workflow-agent-session.test.ts tests/arena-sessions.test.ts tests/terminal-sessions.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/agents.test.tsx tests/repository-agents.test.tsx`: 638 pass, 0 fail.
- `bun test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts -t "issue 1043"`: 2 pass, the new contract case once on each engine, the Bun engine on a real temporary repository with a pretend `claude` executable.
- After the mock's start was split into `startedOf`: `bun run test tests/mock-terminals.test.ts tests/engine-contract/mock.test.ts tests/arena-sessions.test.ts tests/terminal-sessions.test.ts`: 136 pass, 0 fail.
- After the final review: `bun run test tests/session-layout-lost.test.ts`: 19 pass, 0 fail. Its new case failed (0 pass, 1 fail) with `mayBeWritten` put back as it was, so it checks the read again.
- CI's first run failed four tests that pinned the old commands: a workflow's Claude Code in tests/new-worktree-workflow.test.tsx and tests/check-out-pull-request.test.tsx, the Grok, Qwen, and Pi attempts in tests/arenas-view.test.tsx, and the contract case on the Windows job, where the mock read the pretend Claude's full Windows path as relative. The tests now expect the id, and the contract workflow runs `claude` found on the PATH. `bun run test tests/check-out-pull-request.test.tsx tests/new-worktree-workflow.test.tsx tests/arenas-view.test.tsx tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts`: 193 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 14 changed files. A first run found the mock's `open` worse than base (cyclomatic 14 to 21); it was split, and the run above passed.
- `git diff | grep -c $'\u2014'`: 0.

## Not tried

- A real Claude Code started by a workflow in the desktop app and snoozed by hand: the start is checked with a pretend `claude` that prints its arguments, and the sleep with the session layout's own tests.
- Sleeping through the engine contract: `sleepSessions` is not a request of `EngineCore`, so the contract case only starts the workflow's agent.
- Windows, macOS, the full suite.

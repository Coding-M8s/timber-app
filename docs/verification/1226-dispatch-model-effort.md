# Model and effort for each dispatched issue (issue 1226)

Run on Pop!_OS 24.04, Linux 7.3.9 x86_64, with Bun 1.4.5, Git 2.43.0, Timber
0.5.6, and Google Chrome 151 for the browser tests.

- `bun run test tests/agent-conversations.test.ts tests/agent-icon.test.tsx tests/agent-marks-browser.test.ts tests/agent-model.test.ts tests/agent-registry.test.ts tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx tests/agent-usage-key.test.ts tests/agent-usage-parse.test.ts tests/agent-worktree-rows.test.tsx tests/arena-dashboard.test.tsx tests/arena-header-color.test.tsx tests/arena-issue-suggestions.test.tsx tests/arena-model-field-browser.test.ts tests/arena-models-format.test.ts tests/arena-sessions.test.ts tests/arenas-parse.test.ts tests/arenas.test.ts tests/arenas-view.test.tsx tests/chops.test.ts tests/cli-first-setup.test.ts tests/desktop-panes.test.ts tests/dispatch-dialog-browser.test.ts tests/dispatch-dialog.test.tsx tests/dispatched-workers.test.ts tests/dispatch-queue.test.ts tests/dispatch-runner.test.ts tests/doc-tabs-restart.test.ts tests/editor-launch.test.ts tests/editor-session.test.ts tests/file-changes-attempt-base.test.ts tests/generate-text.test.ts tests/handoffs.test.ts tests/kept-agents.test.ts tests/kept-sessions-crash.test.ts tests/launch-listing.test.ts tests/mock-arenas.test.ts tests/mock-sleeping-agents.test.ts tests/mock-terminals.test.ts tests/on-screen.test.ts tests/opencode-status-hook.test.ts tests/open-request.test.ts tests/orchestration-board.test.tsx tests/pane-saves.test.ts tests/phone-agent-question.test.ts tests/phone-answer-browser.test.ts tests/phone-arena-compare.test.ts tests/phone-arena-moves.test.tsx tests/phone-arena-screens.test.tsx tests/phone-arenas-real.test.ts tests/phone-attachments-browser.test.ts tests/phone-direct-typing-browser.test.ts tests/phone-dispatch-browser.test.ts tests/phone-dispatch-rules.test.ts tests/phone-dispatch.test.tsx tests/phone-handlers.test.ts tests/phone-live-browser.test.ts tests/phone-orchestration.test.tsx tests/phone-pinch-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-sleeping-plan.test.ts tests/phone-terminal-browser.test.ts tests/phone-terminal-links-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-terminal-width-browser.test.ts tests/phone-workspace-reads.test.ts tests/plan-limits.test.tsx tests/ports.test.ts tests/rebase-dialog.test.tsx tests/saved-chips.test.ts tests/saved-doc-tabs.test.ts tests/saved-panes.test.ts tests/saved-sessions-parse.test.ts tests/session-host-alerts.test.ts tests/session-layout-lost.test.ts tests/session-layout-panes.test.ts tests/session-layout-running.test.ts tests/session-layout-split.test.ts tests/session-layout.test.ts tests/session-naming.test.ts tests/session-restore.test.tsx tests/session-sleep.test.ts tests/session-timber.test.ts tests/session-wakes.test.ts tests/sidebar-tags.test.ts tests/slack-answer.test.ts tests/sleeping-chip-window.test.tsx tests/sleeping-row-marks.test.tsx tests/sleep-window.test.tsx tests/status-files.test.ts tests/status-hook-files.test.ts tests/status-hooks.test.ts tests/store.test.ts tests/terminal-sessions.test.ts tests/terminals-kept.test.ts tests/terminals-parts.test.ts tests/terminals.test.ts tests/terminals-windows.test.ts tests/window-pick.test.ts tests/workflow-agent-session.test.ts tests/worktree-setup-session.test.ts tests/worktree-subfolder.test.ts`: 102 files, 2367 pass, 18 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.

By hand, over the mock engine in a real browser at 1000x700 and 800x600: two
ticked rows showed Model and Effort under the agent, the model list showed
each id whole, only the dialog's body scrolled, and the page did not scroll
sideways.

The flags each agent's row names were read from `--help` of Claude Code
2.1.358, Codex 0.179.0, Antigravity CLI 1.6.4, Grok Build 1.0.116, Cursor CLI
2026.12.15, and OpenCode 2.4.1. Those of Copilot, Qwen Code, Amp, and Pi, which
are not installed, come from Timber's own arena table.

Not tried: starting any real agent with a model or effort level, the desktop
build, Windows, macOS, a phone, and the full suite.

## After the implementation review

The review found that the exact id of a model variant typed in the Model field
ran as another level. Fixed, with tests for it and for a workflow's own
command, the cleared effort variable, and a sleeping chip's request.

- `bun run test tests/agent-model.test.ts tests/saved-sessions-parse.test.ts tests/terminals.test.ts tests/dispatch-dialog.test.tsx tests/dispatch-dialog-browser.test.ts tests/mock-terminals.test.ts`: 347 pass, 0 fail.
- `bun run test tests/dispatch-dialog-browser.test.ts`, after one more step was added to it: 5 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and `bunx --no-install fallow audit --base origin/main`: no errors, no issues, exit 0.

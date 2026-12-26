# Orchestrator: an agent session as the board's first tile (issue 1229)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, Fallow 3.51.0, and
Google Chrome for the browser tests. Agents were the tests' pretend ones; no
real provider CLI was run.

- `bun run typecheck`: no errors.
- `bun run test` with every test file that imports a changed module, plus the
  Orchestration browser tests, after the review's fixes: 2096 pass, 21 skip, 0 fail, 86 files. The files:

```
tests/agent-prompt.test.ts
tests/agent-rules.test.ts
tests/agent-sign-in-login.test.tsx
tests/chops.test.ts
tests/cli-first-setup.test.ts
tests/desktop-panes.test.ts
tests/dialog-frames.test.ts
tests/dialog-frame.test.ts
tests/dialogs-parts.test.tsx
tests/dispatch-dialog.test.tsx
tests/dispatched-workers.test.ts
tests/dispatch-queue.test.ts
tests/dispatch-runner.test.ts
tests/doc-tabs-restart.test.ts
tests/editor-launch.test.ts
tests/editor-session.test.ts
tests/engine-contract/bun.test.ts
tests/engine-contract/mock.test.ts
tests/engine-core.test.ts
tests/engine-drift.test.ts
tests/handoffs.test.ts
tests/kept-sessions-crash.test.ts
tests/launch-listing.test.ts
tests/mock-sleeping-agents.test.ts
tests/mock-terminals.test.ts
tests/open-request.test.ts
tests/orchestration-board.test.tsx
tests/orchestrator.test.tsx
tests/pane-saves.test.ts
tests/phone-answer-browser.test.ts
tests/phone-attachments-browser.test.ts
tests/phone-direct-typing-browser.test.ts
tests/phone-dispatch-browser.test.ts
tests/phone-dispatch-rules.test.ts
tests/phone-dispatch.test.tsx
tests/phone-handlers.test.ts
tests/phone-issue-board.test.ts
tests/phone-live-browser.test.ts
tests/phone-orchestration.test.tsx
tests/phone-pinch-browser.test.ts
tests/phone-removal.test.ts
tests/phone-sleeping-plan.test.ts
tests/phone-terminal-browser.test.ts
tests/phone-terminal-links-browser.test.ts
tests/phone-terminal-select-browser.test.ts
tests/phone-terminal-width-browser.test.ts
tests/ports.test.ts
tests/rebase-dialog.test.tsx
tests/review-notes.test.tsx
tests/saved-chips.test.ts
tests/saved-doc-tabs.test.ts
tests/saved-panes.test.ts
tests/saved-sessions-parse.test.ts
tests/session-host-alerts.test.ts
tests/session-layout-lost.test.ts
tests/session-layout-panes.test.ts
tests/session-layout-running.test.ts
tests/session-layout-split.test.ts
tests/session-layout.test.ts
tests/session-naming.test.ts
tests/session-restore.test.tsx
tests/session-sleep.test.ts
tests/session-timber.test.ts
tests/session-wakes.test.ts
tests/sleeping-chip-window.test.tsx
tests/sleeping-row-marks.test.tsx
tests/sleep-window.test.tsx
tests/status-files.test.ts
tests/store.test.ts
tests/terminal-sessions.test.ts
tests/terminals-kept.test.ts
tests/terminals-parts.test.ts
tests/terminals.test.ts
tests/terminals-windows.test.ts
tests/workflow-agent-session.test.ts
tests/worktree-setup-session.test.ts
tests/worktree-subfolder.test.ts
tests/orchestration-board-browser.test.ts
tests/orchestration-question-browser.test.ts
tests/phone-orchestration-browser.test.ts
tests/settings-search-format.test.ts
tests/settings-search-target.test.ts
tests/workflows-panel.test.tsx
tests/settings-search-view.test.tsx
tests/settings-search-browser.test.ts
tests/changes-sections.test.tsx
```

- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings
  only: one function at cyclomatic 10 without measured coverage
  (`planWithOrchestrator` in the mock engine), and inherited findings.
- A look at screenshots of the tile and the Plan box in Chrome, from the
  sample page over the mock engine.
- Provider terms read on 2026-12-26 (Claude Code legal and compliance, OpenAI
  terms of use, Antigravity terms): none forbids an orchestrator a person
  starts and types to, and nothing changed from what issue 1227 records.
- Not tried: the desktop build, a real agent as the orchestrator, a session
  host restart, Windows, macOS, WebKit, a real phone, the full suite.

After two last edits (a comment, and forgetting the held plan on a plain Start):
`bun run typecheck` with no errors, `bun run test tests/orchestrator.test.tsx
tests/store.test.ts tests/terminals.test.ts
tests/orchestration-board-browser.test.ts` with 358 pass and 0 fail, and the
fallow audit at exit 0.

## After a rebase onto issues 1232, 1234, and 1212

Conflicts were resolved in the provider rules' texts, the engine core's and
contract suites' request lists, the board's imports, and its browser test.
The primary checkout is no longer compared for file overlaps while the
orchestrator's tile holds it.

- `bun run typecheck`: no errors.
- `bun run test tests/orchestrator.test.tsx tests/orchestration-board.test.tsx
  tests/orchestration-board-browser.test.ts
  tests/orchestration-question-browser.test.ts tests/file-overlaps.test.tsx
  tests/engine-contract tests/engine-drift.test.ts tests/agent-rules.test.ts
  tests/terminals.test.ts tests/store.test.ts
  tests/phone-orchestration.test.tsx tests/dispatch-dialog.test.tsx`: 736
  pass, 3 skip, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit
  --base origin/main`: exit 0.

CI's `fallow` job then failed: `PlanDialog.tsx` had no unit test coverage, since
a browser test does not count toward it. A render test of the Plan box was
added to `tests/orchestrator.test.tsx`. With coverage from
`tests/orchestrator.test.tsx`, `orchestration-board.test.tsx`,
`store.test.ts`, `terminals.test.ts`, `terminals-kept.test.ts`,
`engine-contract`, `dispatch-dialog.test.tsx`, `file-overlaps.test.tsx`, and
`mock-terminals.test.ts` (0 fail), `fallow audit --coverage` reported nothing
in the new files.

CI then failed one browser test in `tests/orchestration-board-browser.test.ts`:
once the file overlaps were read, the first worker's card was taller than the
board, and centering it put its screen out of view. The test now waits for the
overlaps and scrolls to the card's top. After a rebase onto issue 1260,
`bun test tests/orchestration-board-browser.test.ts` three times: 10 pass, 0
fail each.

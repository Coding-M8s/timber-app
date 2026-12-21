# A multiplexer's tab comes back after a restart (issue 1115)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and tmux 3.4:

- `bun run test tests/terminals.test.ts`: 194 pass, 0 fail.
- `bun run test:serial tests/multiplexers.test.tsx tests/saved-sessions-parse.test.ts tests/session-layout.test.ts tests/session-layout-panes.test.ts tests/session-layout-lost.test.ts tests/session-layout-running.test.ts tests/session-restore.test.tsx tests/saved-chips.test.ts tests/sleep-window.test.tsx tests/session-sleep.test.ts`: 346 pass, 0 fail.
- `bun run test:serial tests/terminal-parse.test.ts tests/terminal-store.test.tsx tests/markdown-reader.test.tsx tests/review-artifact-format.test.ts tests/quit-guard.test.ts tests/mock-terminals.test.ts tests/mock-sleeping-agents.test.ts tests/terminals-parts.test.ts tests/sleeping-chip-window.test.tsx tests/sleeping-row-marks.test.tsx tests/arena-sessions.test.ts tests/desktop-requests.test.ts tests/waiting.test.tsx`: 283 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0, warnings only; two functions already over the complexity threshold grew (`readSession`, and `running` in src/bun/terminals.ts).
- After the review's small fixes to the quit question's words, `bun run test tests/terminal-parse.test.ts tests/session-restore.test.tsx tests/terminal-store.test.tsx tests/markdown-reader.test.tsx`: 150 pass, 0 fail, and `bun run typecheck` again: no errors.

With a real tmux on its own socket, from a script that is not committed, the
main process's own parts (`createTerminalSessions` and `createSessionLayout`)
and the window's `restoreRequest`: tmux was started from Settings' command,
the sessions were saved, and every session was ended as at quit.
`sessions.json` held only `{"kind":"multiplexer","multiplexer":"tmux"}`. The
tmux session kept running, detached, with the same pane process. A second run
read the file and started the chip, and tmux showed that same session and pane
process attached again.

Not tried: the built desktop app and its window, Zellij and psmux, Windows,
macOS, and the full suite. A worktree whose branch changes while its multiplexer
runs gets the new branch's session after a restart, as "+" gives it.

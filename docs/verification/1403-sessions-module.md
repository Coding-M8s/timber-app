# Every session start goes through the sessions module (issue 1403)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/terminal-sessions.test.ts tests/open-in-editor.test.tsx tests/run-chop.test.tsx tests/review-notes.test.tsx tests/rebase-send.test.tsx tests/sessions.test.tsx tests/chop-run.test.tsx tests/terminal-store.test.tsx tests/chops.test.ts tests/chops-panel.test.tsx tests/setup-wait.test.ts tests/session-restore.test.tsx tests/sleeping-chip-browser.test.ts tests/sleeping-chip-window.test.tsx tests/bots-browser.test.ts tests/bots-panel.test.tsx tests/bots.test.ts tests/bot-work.test.ts tests/orchestration-board-browser.test.ts tests/orchestration-board.test.tsx tests/store.test.ts tests/review-tab-view.test.tsx tests/arena-sessions.test.ts tests/repository-agents.test.tsx tests/dialogs-parts.test.tsx tests/run-chop-dialog-parts.test.tsx tests/chop-sounds.test.tsx`: 879 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings only.
- After the review's nits: `bun run test tests/rebase-send.test.tsx tests/terminal-sessions.test.ts`: 70 pass, 0 fail.
- After the rebase onto issue 1404 (one conflict, in the imports of `store.ts`): `bun run test tests/terminal-sessions.test.ts tests/open-in-editor.test.tsx tests/rebase-send.test.tsx tests/run-chop.test.tsx tests/review-notes.test.tsx tests/sessions.test.tsx tests/terminal-store.test.tsx tests/store.test.ts tests/chop-run.test.tsx tests/session-restore.test.tsx tests/arena-sessions.test.ts tests/window-removals.test.ts tests/done-background.test.tsx tests/store-phone-removals.test.ts`: 512 pass, 0 fail; `bun run test tests/copy-on-select-browser.test.ts`: 29 pass, 0 fail; typecheck, `check:fallow:quick`, and the audit passed.
- Not tried: a built desktop app, Windows, macOS, the full suite.

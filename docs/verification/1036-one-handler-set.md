# One built handler set for the window and phones (issue 1036)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.4, and headless
Chrome for the browser tests:

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop` (the only check of `src/bun/index.ts`): no errors.
- `bun run test` on 41 files: 763 pass, 1 skip, 0 fail. The skip is the
  terminal suite's listener case on the mock engine, which has no listeners.
  The files: tests/bot-overview.test.ts tests/engine-contract/bun.test.ts
  tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts
  tests/engine-core.test.ts tests/engine-drift.test.ts
  tests/phone-arenas-real.test.ts tests/phone-attachments-browser.test.ts
  tests/phone-badge-browser.test.ts tests/phone-bots-browser.test.ts
  tests/phone-bridge.test.ts tests/phone-changes-browser.test.ts
  tests/phone-chops-browser.test.ts tests/phone-conflicts.test.ts
  tests/phone-connection-browser.test.ts tests/phone-connection-log-browser.test.ts
  tests/phone-diff-browser.test.ts tests/phone-edit-browser.test.ts
  tests/phone-files-browser.test.ts tests/phone-files-handlers.test.ts
  tests/phone-files-search-browser.test.ts tests/phone-handlers.test.ts
  tests/phone-history-browser.test.ts tests/phone-home-screen-browser.test.ts
  tests/phone-issue-board.test.ts tests/phone-live-browser.test.ts
  tests/phone-live-changes-browser.test.ts tests/phone-move-browser.test.ts
  tests/phone-new-worktree-browser.test.ts
  tests/phone-new-worktree-sources-browser.test.ts tests/phone-page-browser.test.ts
  tests/phone-places-browser.test.ts tests/phone-removal.test.ts
  tests/phone-repositories.test.ts tests/phone-screens-browser.test.ts
  tests/phone-terminal-browser.test.ts tests/phone-terminal-links-browser.test.ts
  tests/phone-terminal-select-browser.test.ts tests/phone-workflows-browser.test.ts
  tests/phone-writes.test.ts tests/window-pick.test.ts
- `tests/engine-contract/bun.test.ts` alone: 71 tests, every suite over the
  window's build and over a phone's (`phoneEngine`), including the terminal
  case that a session's changes reach the save of the sessions and the
  phones' alerts.
- `tests/engine-drift.test.ts`: 74 pass, one case for each of the 73
  `PhoneEngineMethod`s and one that every method has a case. Checked that it
  catches drift: with a phone rule added that closes a session before
  `openTerminal`, the `openTerminal` case failed (73 pass, 1 fail); the rule
  was then removed.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No introduced
  issues in 37 changed files"; 3 complexity warnings, inherited.
- No em dash in the changed files.
- Not tried: running the app, a real phone, Windows, macOS, the full suite.

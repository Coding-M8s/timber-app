# One Orchestration row for all repositories, with a dashboard (issue 1654)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, and Google Chrome for Testing
159.0.8154.112:

- `bun run test` on 133 files, every `tests/*.test.ts(x)` whose name starts
  with orchestrat, crew, follow-up, preferences, settings, on-screen, sidebar,
  landing, phone-orchestration, phone-protocol, phone-field-size,
  arena-dashboard, arena-compare, attention, notification, status-notices,
  theme, phone-appearance, desktop-stylesheets, webkit-tests, screens-settings,
  screens-desktop, dispatch, review-loop, worker, title-bar, window-never,
  readme, engine-drift, or launch: 2035 pass, 3 skip, 1 fail. The failure was
  the kept screen of Settings, Orchestration, which no longer has the place of
  the row.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  20 pass, 0 fail. Only `tests/screens/settings-orchestration.png` changed, and
  it was looked at.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn, with no dead code
  and no duplication introduced.
- `bun run check:build`: built.
- By hand, in the browser build over the mock engine at 1280 by 760: the
  dashboard with a waiting worker, a board, and a worktree with "Back to
  Orchestration", compared with the mock in the issue.
- Not tried: the built desktop app, Windows, macOS, a phone, WebKit, and the
  full suite.

After the review's fixes (a merge counts as its notification does, a held
question of the orchestrator's does not mark its tile):

- `bun run test tests/orchestration-dashboard.test.tsx tests/orchestration-board.test.tsx tests/orchestrator.test.tsx tests/auto-merge.test.ts tests/auto-merge-runner.test.ts tests/crew-watch.test.ts tests/crew-notifications.test.ts tests/crew-plan.test.tsx tests/orchestration-board-browser.test.ts tests/phone-protocol.test.ts tests/phone-field-size-browser.test.ts`:
  273 pass, 0 fail.

After a rebase onto `58d116eb` (issue 1618), with one conflict in
`docs/windows-gaps.md`, both lines kept:

- `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: no errors. `fallow audit --base origin/main`:
  warn. The tests above were not run again; CI runs them all.

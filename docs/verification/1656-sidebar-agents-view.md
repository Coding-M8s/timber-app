# Sidebar: switch between Worktrees and Agents (issue 1656)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test $( { grep -lE "mainview/(terminal-format|sidebar-focus|sidebar-reveal|orchestration-state|orchestrator-format|sidebar-agents-format|components/(Sidebar|TerminalPanel|Orchestrator|OrchestratorPicker))\b|shared/layout\"" tests/*.test.ts*; ls tests/*.test.ts* | grep -E "sidebar|orchestrat|/layout|saved-layout|terminal-format|settings-parse|shell|window-memory|focus|desktop-stylesheets|webkit-tests|theme|phone-appearance|preferences|repository-list|force-push|repository-groups"; } | sort -u )`
  (134 files): 2487 pass, 2 skip, 0 fail.
- `bun run test:webkit tests/sidebar-agents-browser.test.ts`: 8 pass, 0 fail,
  on WebKitGTK under `xvfb-run`.
- After that run of 134 files, a fix for the workers' indent: the browser test
  for it failed without the fix (expected 15, received 0) and passes with it,
  and `bun run test` on the browser test, `tests/desktop-stylesheets.test.ts`,
  the theme, phone appearance, and focus ring tests passes.
- The pre-push hook's `bun run check:audit` then found one failing test,
  `tests/timber-settings.test.tsx`, which read the sidebar's "Agents" switch as
  the settings section, and too little coverage of the new components. After
  the fixes, `bun run test tests/sidebar-agents-view.test.tsx
  tests/sidebar-focus.test.ts tests/timber-settings.test.tsx
  tests/sidebar-agents-browser.test.ts`: 72 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes with styling
  warnings, and no introduced dead code, complexity, or duplication.
- `bun run check:build` before the rebase onto `0c5cf6f8`: built, with no
  warnings. After it: fails, as `main` itself does (issue 1697). The window's
  main chunk is 3303.27 kB on `main` and 3311.62 kB with this change, over its
  3300 kB limit.
- `bun run fetch:chrome`, then `bun run test:screens:update`: 31 pass, 0 fail.
  The kept images with the sidebar in them now have the view switch.
- Added after that: the "Orchestration row" setting. `bun run test` on the
  preferences, settings, Orchestration, Issues dashboard, sidebar agents,
  settings screens, stylesheet, and focus ring tests (16 files): 271 pass,
  0 fail. `bun run test:webkit tests/orchestration-board-browser.test.ts`:
  12 pass. `bun run test:screens:update`: 31 pass, one kept image changed,
  Settings, Orchestration.
- After the review of that setting, for the rows on one line in a narrow
  sidebar: `bun run test` on the screen tests (desktop, settings), the
  Orchestration board, its browser and dashboard tests, and the sidebar tests:
  357 pass, 0 fail, the kept images unchanged. On WebKitGTK the board's and the
  Agents view's browser tests: 20 pass, 0 fail.
- After the rebase onto the fix for issue 1697: `bun run check:build` builds
  with no warnings, the window's main chunk 2591.62 kB. CI's three browser
  failures before it: `tests/orchestrator-pick-browser.test.ts` took the first
  global row, now Issues, and picks Orchestration's by its icon (passes on
  Chrome and WebKitGTK); `tests/diff-edit-browser.test.ts` failed once in CI
  and passes here (18 pass) with no change.
- By eye, in the browser build over the mock engine at 1280 by 760, dark theme:
  the Agents view with an orchestrator, a worker that needs you, one asleep,
  another chat, and a repository that offers to start an orchestrator, compared
  with the mock in the issue.
- Not tried: the built desktop app, real agents, Windows, macOS, a phone, and
  the full suite.

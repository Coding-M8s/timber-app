# One Issues row for all repositories, with a dashboard (issue 1655)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, and Google Chrome for Testing
159.0.8154.112:

- `bun run test` on 437 files, every `tests/*.test.ts(x)` whose name starts
  with issue, sidebar, orchestrat, on-screen, attention, title, start-work,
  start-from, check-out, milestone, custom-filters, saved-filters,
  quick-filters, new-issue, dispatch-dialog, arena-dashboard, command-palette,
  sleep-window, focus-return, workspace-tab, window-never, readme,
  engine-drift, webkit-tests, screens-desktop, screens-settings, chops-panel,
  review-mark-store, editor-jumps, markdown-tables, landing,
  desktop-stylesheets, theme, phone-appearance, preferences, launch,
  status-notices, notification, crew, follow-up, settings, worktree-dialog,
  phone, row-, or terminal-format: 6220 pass, 3 skip,
  0 fail. Before the kept screens of Settings were updated, those 20 failed,
  as the sidebar behind the dialog has the new row.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`
  and the same for `tests/screens-desktop-browser.test.ts`, with the Chrome of
  `bun run fetch:chrome`: 20 pass and 10 pass. The kept screens that changed
  differ by the sidebar's rows and the board's header.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: built.
- By hand, in the browser build over the mock engine at 1280 by 760: the
  dashboard with an agent running, and a board with an issue's details, compared
  with the mock in the issue.
- Timber's GitHub open list carries no Project Status, found by a test and
  confirmed in Timber's `src/app-issues/github.ts`. The dashboard reads the
  sprint for it, and the issue says so.
- With real GitHub: `timber __app-issues open --tracker github` (Timber 0.5.10)
  in this repository gave 50 issues, cut off, and the card's code showed
  "GitHub · 50+ open" for that answer. Jira and Linear are not set up on the
  machine the change was made on; their reads gave "sign-in-needed" and
  "not-configured", and neither tracker was tried with a real repository.
- Not tried: the built desktop app, Windows, macOS, a phone, WebKit, and the
  full suite.

After a rebase onto `b144871b` (issue 1647), with one conflict in the kept
screen of Settings, Phone, made again from the merged code:

- The same files and the test files issue 1647 changed, 442 in all: 6322 pass,
  3 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, `fallow audit --base origin/main`, and
  `bun run check:build`: no errors.

CI's first run on the pull request failed two checks, both reproduced here
after a second rebase, onto `4b17d8de` (issue 1608):

- `bun run check:build`: the window's largest chunk was 3,271.36 kB, over the
  3270 limit. `origin/main` alone builds 3,263.17 kB; the rest is the new
  screen. The limit is now 3280.
- `bun run test:webkit tests/issue-labels-more-browser.test.ts`: under the
  tabs the List is shorter, and WebKit's scrollbar covered the "+6 more"
  button in a 400px window. The test now scrolls it into view first: 3 pass,
  in WebKit and in Chrome.
- After both: the same prefixes and stash, with the test files the two newer
  commits changed, 447 files: 6469 pass, 3 skip, 0 fail. Both typechecks and
  the fallow audit: no errors.

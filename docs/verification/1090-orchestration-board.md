# Orchestration board: a repository's workers on one screen (issue 1090)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137 for the browser tests, against the mock engine.

## Commands

- `bun run test tests/orchestration-board.test.tsx tests/worker-groups.test.ts tests/orchestration-board-browser.test.ts tests/arena-dashboard.test.tsx tests/arena-dashboard-browser.test.ts tests/jump-focus-browser.test.ts tests/on-screen.test.ts tests/preferences.test.ts tests/editor.test.ts tests/shell.test.ts tests/open-in-editor.test.tsx tests/line-blame-browser.test.ts tests/settings-search-format.test.ts tests/settings-search-view.test.tsx tests/settings-search-target.test.ts tests/settings-search-browser.test.ts tests/sidebar-focus.test.ts tests/desktop-stylesheets.test.ts tests/issue-link.test.tsx tests/base-format.test.ts tests/review-helpers.test.tsx tests/screens-settings-browser.test.ts tests/screens-desktop-browser.test.ts`:
  446 pass, 0 fail, across 23 files.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  19 pass. The Settings list has a new Orchestration item after Agents, so
  every Settings kept image changed, and `settings-orchestration.png` is new.
  Run again without the variable: 19 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. Advisory
  warnings only: complexity of functions already over the limit in changed
  files, two CSS blocks like others (the board's header like the arena's),
  and two font sizes outside the tokens. No suppression added.

## After the first CI run

CI found three tests that named the Settings order or the browser test
lists: `tests/multiplexers.test.tsx` and `tests/shortcuts-section.test.tsx`
now expect Orchestration after Agents, and
`tests/orchestration-board-browser.test.ts` is in `WEBKIT_TESTS`, as a test
that the window never scrolls.

- `bun run test tests/phone-removal.test.ts tests/text-editor-keyboard-browser.test.ts tests/multiplexers.test.tsx tests/shortcuts-section.test.tsx tests/webkit-tests.test.ts`:
  66 pass, 0 fail. The phone discard and the 10,000-line editor test, which
  failed once in CI and which this change does not touch, pass here.
- `bun run test:webkit tests/orchestration-board-browser.test.ts`
  (WebKitWebDriver): 6 pass, 0 fail.

## Orchestration row beside Issues

Asked for on the PR, with a mock approved first: Settings, Orchestration
gains "Orchestration row", Under Issues (the default) or Beside Issues.

- `bun run test` on the 23 files above plus `tests/multiplexers.test.tsx`,
  `tests/shortcuts-section.test.tsx`, and `tests/webkit-tests.test.ts`:
  490 pass, 0 fail, across 26 files.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  19 pass; only `settings-orchestration.png` changed. Again without the
  variable: 19 pass.
- `bun run test:webkit tests/orchestration-board-browser.test.ts`: 7 pass,
  0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: clean, no issues,
  exit 0.
- By hand in `bun run dev:web` at 1400 by 860: Beside Issues, saved, puts
  both rows on one line in every repository. At the default sidebar width,
  with timber's count of 1, "Issues" and "Orchestration" both show whole.
  The first try wrapped "Issues" under its icon, which the browser test now
  checks against.

## A timing repair in tests/session-host-alerts.test.ts

CI failed twice on "a wrapper with no terminal reports its tasks through the
status file", a test from issue 1088 that this change does not touch. It
compared the app's records right after `folder.scan()`, while the app
passes records on only after its flush wait, so lines that scan read could
be missing from the app's side. It now waits up to 2 seconds for the two to
agree, then compares.

- `bun test tests/session-host-alerts.test.ts`, three times: 16 pass, 0 fail
  each time.

## What the tests check

- `tests/worker-groups.test.ts`: each grouping rule, Needs you over any pull
  request, a closed pull request in neither pull request group, the draw
  order, and the summary line with empty groups left out.
- `tests/orchestration-board.test.tsx`: who is a worker (linked only, the
  primary checkout too, never an arena's attempt); the key alone when the
  title is not read; the agent's words, name, and the worktree's name; a
  subagent that needs you counts; changes in the sidebar's words; pull
  request flags equal to the sidebar row's on GitHub and Bitbucket; an
  unreadable pull request list; the row's count; the empty board; the
  Settings section's one switch; the store showing the board, live moves on
  an agent's status and on a pull request's merge, and the switch turned
  off and on again.
- `tests/orchestration-board-browser.test.ts` (Chrome): no row at first;
  the row under Issues opens the board; only the groups scroll and the page
  stays the window's height; with 12 workers, the last tile draws no screen
  until scrolled into view; Open lands in the worker's session with the
  keyboard in it; turning the switch off hides the board and the row and
  stops no session.
- The arena dashboard's unit and browser tests pass with only their tile
  selectors renamed to the shared `.screen-tile*`.

## By hand

`bun run dev:web` in Chrome, 1400 by 860: no Orchestration row at first.
Settings, Orchestration, Show Orchestration, Save: a row under Issues in
every repository, with 1 on timber's. Its board said "1 needs you, 1 pull
request open, 1 working, 1 idle, 1 merged": TIM-88 in Needs you with the
amber border, #41 with "#42 · checks pass · approved" in Pull request open,
#51 Working, #52 alone (its title unread) in Idle, and "#53 Fetch again
after a stale answer" with "Open pull request #57" in Merged. Open on TIM-88
showed its session with the keyboard in it.

## Not tried

- The desktop app, so Start work in it and a tile appearing (How to test,
  step 5) were not run.
- An arena's attempt linked to an issue in the mock: the unit test covers
  leaving it out.
- Windows, macOS, WebKit, and the full suite.

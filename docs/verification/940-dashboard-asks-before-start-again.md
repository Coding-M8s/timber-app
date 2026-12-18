# The dashboard asks before Start agent runs a one-turn attempt again (issue 940)

Run on Linux x86_64 with Bun 1.4.5, against the mock engine in the test
browser (Chrome). WebKit was not run here, as WebKitWebDriver is not
installed; CI's webkit job runs tests/arena-dashboard-browser.test.ts.

## Commands

- `bun run test tests/arena-dashboard.test.tsx tests/arena-dashboard-browser.test.ts tests/arena-compare-start-browser.test.ts tests/arenas-view.test.tsx tests/webkit-tests.test.ts`:
  93 pass, 0 fail, across 5 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. One
  complexity warning, on the unchanged `rows.map` arrow of
  `ArenaCompareDialog.tsx`, reported because the file changed when
  `useArenaTools` moved out of it.

## What the tests check

- `tests/arena-dashboard.test.tsx`: an Amp tile that offers Start agent
  gets `oneTurnAgent` "Amp" with Timber's tools listed; a Codex, a manual,
  a running Amp, and a missing Amp tile get null, and so does every tile
  while the tools are not read, could not be read, are from an older
  Timber, or list Amp as interactive. An Amp tile whose session ended still
  asks. The view renders Start agent disabled with "Reading Timber's tools
  first" until the tools are read, and the asking tile's question in
  place of its Start agent: the note, the launch command, Cancel, and
  Start Amp, with Open kept.
- `tests/arena-dashboard-browser.test.ts`: with an Amp attempt in the
  arena, Start agent on its tile asks, names Amp and the
  `timber __app-arena launch demo --attempt amp-1` command, puts the
  keyboard on Cancel, and Cancel starts nothing and gives the keyboard back
  to Start agent. The question goes away when a session opens in the
  attempt, and does not come back when it closes. Start Amp starts it and
  the dashboard stays. With tools that could not be read, Amp starts at
  once. The earlier tests (Codex's Start agent, Open, Compare, the window
  never scrolling) still pass with the extra tile.
- `tests/arena-compare-start-browser.test.ts`: Compare's question still
  works with `useArenaTools` in its own module.

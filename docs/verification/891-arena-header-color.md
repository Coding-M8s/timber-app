# Color an arena's header in the sidebar (issue 891)

Run on Linux x64 (kernel 7.2) with Bun 1.4.5, Git 2.43.0, and Google
Chrome 151.0.7922.137 for the browser tests.

## Tests

- `bun run test` with these files, after the final review's fixes: 893 pass,
  0 fail, across 43 files.
  - `tests/arena-header-color.test.tsx`
  - `tests/arena-header-color-browser.test.ts`
  - `tests/sidebar-tags.test.ts`
  - `tests/header-target.test.ts`
  - `tests/worktree-tags.test.ts`
  - `tests/worktree-tags-ui.test.tsx`
  - `tests/worktree-tags-browser.test.ts`
  - `tests/tag-color-picker-browser.test.ts`
  - `tests/sidebar-state.test.ts`
  - `tests/mock-sidebar-changes.test.ts`
  - `tests/sidebar-changes-store.test.ts`
  - `tests/phone-bridge.test.ts`
  - `tests/phone-format.test.ts`
  - `tests/phone-live-browser.test.ts`
  - `tests/repository-menu-format.test.ts`
  - `tests/repository-menu.test.tsx`
  - `tests/arena-dashboard.test.tsx`
  - `tests/arena-dashboard-browser.test.ts`
  - `tests/mock-arenas.test.ts`
  - `tests/settings.test.ts`
  - `tests/settings-parse.test.ts`
  - `tests/menu-tooltips-browser.test.ts`
  - `tests/jump-focus-browser.test.ts`
  - `tests/arena-issue-suggestions-browser.test.ts`
  - `tests/arena-models-format.test.ts`
  - `tests/arena-sessions.test.ts`
  - `tests/arenas-parse.test.ts`
  - `tests/arenas.test.ts`
  - `tests/mock-terminals.test.ts`
  - `tests/mode-switch-focus-browser.test.ts`
  - `tests/on-screen.test.ts`
  - `tests/open-request.test.ts`
  - `tests/phone-live-changes-browser.test.ts`
  - `tests/phone-new-worktree-browser.test.ts`
  - `tests/phone-new-worktree-sources-browser.test.ts`
  - `tests/phone-writes.test.ts`
  - `tests/store.test.ts`
  - `tests/agent-worktree-rows.test.tsx`
  - `tests/app-shell.test.tsx`
  - `tests/arena-issue-suggestions.test.tsx`
  - `tests/arenas-view.test.tsx`
  - `tests/repository-groups-sidebar.test.tsx`
  - `tests/sleep-window.test.tsx`
- `tests/sidebar-tags.test.ts` covers the main process on a real settings
  file in a temporary folder: a color set, read back after a restart, and
  taken away with the file as it was before; two arenas of one name in two
  repositories; `unknown` for a repository not in the list, an arena no
  listing showed, and before any listing; `failed` for a name not in
  Timber's form; a gone arena (attempts missing, or the winner took the
  name) losing its color while one Git could not be asked about, one Timber
  could not read, and a winner kept under its own branch keep theirs; a
  color set while a listing ran kept; a listing that answers after a newer
  one changing nothing; a create, and a failed create that reserved the
  name, dropping a color left under the name; an unreadable entry costing
  only itself; nothing saved under `TIMBER_APP_REPOS`.
- `tests/arena-header-color.test.tsx` covers the mock engine and the
  sidebar's markup: the tint and the theme's tag color, No color, a custom
  color with its own tint, a new store over the same engine, the dashboard
  and selection on a colored header, the refusals and their toast, the drop
  when the arena is gone, and a new arena of the same name with none.
- `tests/arena-header-color-browser.test.ts` covers, in Chrome: More, a
  right-click, and Shift+F10 opening the menu; Color's entries matching a
  repository header's; the drawn tint and bar; the dashboard and
  selection; No color; Custom... opening the color dialog named "Arena
  demo", and the color saved and drawn.
- A screenshot of the mock sidebar with a colored arena header, plain and
  selected, was looked at: the tint and bar sit inside the arena's left
  line, and the selected fill keeps the tint visible.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0, no dead code.
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No
  introduced issues in 32 changed files". Three advisory `css-token-drift`
  lines named as introduced point at font sizes this change did not touch;
  the lines moved only.

## After the first CI run

- CI failed `tests/phone-socket-engine.test.ts` (a sidebar state without
  `arenas`) and `tests/webkit-tests.test.ts` (the new browser test in
  neither list). Both fixed; `bun run test tests/phone-socket-engine.test.ts
  tests/webkit-tests.test.ts tests/screens-settings-browser.test.ts`: 72
  pass, 0 fail. `tests/screens-settings-browser.test.ts` ("Settings,
  about") also failed in one CI shard and passes here; this change does not
  touch it.
- The second CI run put the new browser test in `WEBKIT_TESTS`. On WebKit
  its menu never opened from More; the right-click test failed after it.
  The same harness limit is already noted for the repository's and the
  group's color tests: WebKitGTK's overlay scroll bar takes the pointer over
  the right edge of the sidebar, where More sits. It moved to
  `NOT_ON_WEBKIT_YET` with that reason. WebKitGTK is not installed here, so
  it was not tried by hand. Main's own webkit job failed on the same run, in
  `tests/arena-dashboard-browser.test.ts` (issue 940): "Start Amp starts
  it and the dashboard stays" never saw the Start Amp button, and the next
  test failed after it.
- Repaired here, with WebKitGTK 2.52 (webkit2gtk-driver) installed. Run
  alone it passed; pinned to two cores with `taskset -c 0,1 bun
  scripts/test-webkit.ts tests/arena-dashboard-browser.test.ts`, three runs
  at once failed 3 of 3 the same way. A click listener showed the press on
  Start agent landing on the tile's note instead. A trace of amp-1's tile
  showed why: about 0.6 seconds after the shell in the attempt closed, the
  comparison with the base was counted again, the tile's changes grew from
  one line to two, and the tile grew. Chrome kept the scroll in place (its
  scroll anchoring moved `scrollTop` from 574 to 641); WebKit did not, so
  Start agent moved from y 597 to 660, below the 640 pixel window. The test
  now waits for the tile's compared changes before pressing Start agent, in
  the three Amp tests. After that, nine runs of the same pinned command,
  three at a time: 12 pass, 0 fail each. `bun run test
  tests/arena-dashboard-browser.test.ts` on Chrome: 12 pass, 0 fail.
- CI's fallow audit, with measured coverage, flagged `closeMenu` in
  `src/mainview/components/Sidebar.tsx` (CRAP 30, as the browser tests that
  reach it are not in coverage). Choosing the header moved to `menuOpener`.

## Not run

- The desktop build and the full suite; CI runs the full suite.

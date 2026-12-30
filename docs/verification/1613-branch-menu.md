# A click on a branch opens a menu of actions (issue 1613)

Run on Linux x64 with Bun 1.4.5, Chrome, and WebKitGTK under xvfb:

- `bun run test tests/branch-menu.test.tsx tests/branch-menu-browser.test.ts tests/changes-sections.test.tsx tests/changes-sections-browser.test.ts tests/commit-graph-browser.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-store.test.ts tests/containers-view.test.tsx tests/containers-browser.test.ts tests/webkit-tests.test.ts tests/theme.test.ts tests/theme-apply.test.ts tests/phone-appearance.test.ts tests/desktop-stylesheets.test.ts`: 186 pass, 0 fail.
- `bun run test:webkit tests/branch-menu-browser.test.ts`: 5 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:build`: exit 0, no warnings.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed files; only styling advisories already on main or a warning.
- With the line that drops the menu of a branch that left the list, and
  `preventScroll`, taken out of `FactsSection.tsx`, two browser tests failed;
  with them back, all pass.
- Not tried: the built desktop app, Windows, macOS, the full suite.

After CI failed in `tests/branch-menu-browser.test.ts` (Chrome and WebKit):
the mock engine gave each branch with no commit its own time, so the rows
changed places at every read. One time per read fixes it.

- `bun run test tests/commit-graph-store.test.ts tests/branch-menu.test.tsx tests/branch-menu-browser.test.ts tests/commit-graph-browser.test.ts tests/changes-sections-browser.test.ts tests/commit-graph-render.test.tsx`: 64 pass, 0 fail.
- `bun run test:webkit tests/branch-menu-browser.test.ts`: 5 pass, 0 fail.
- `bun run typecheck`: no errors.

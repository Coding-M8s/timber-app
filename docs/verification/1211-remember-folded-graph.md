# The Changes view keeps its folds across restarts (issue 1211)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Chrome:

- `bun run typecheck`: no errors.
- `bun run test tests/layout.test.ts tests/preferences.test.ts tests/repository-list.test.ts tests/shell.test.ts tests/saved-layout.test.ts tests/settings-parse.test.ts tests/window-memory.test.ts tests/force-pushes.test.ts tests/changes-sections.test.tsx tests/commit-graph-store.test.ts tests/changes-sections-browser.test.ts tests/commit-graph-browser.test.ts tests/commit-graph-render.test.tsx tests/webkit-tests.test.ts tests/changes-tab.test.tsx tests/engine-drift.test.ts`: 419 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- The restart is acted out in `tests/changes-sections-browser.test.ts` by a
  page that keeps the mock engine's layout in localStorage
  (`tests/support/saved-layout-page.tsx`): after the reload a folded Graph
  showed only its heading and asked for no history.
- Not tried: a restart of the built desktop app, WebKit (this browser test
  file is left out of CI's WebKit run), Windows, macOS, and the full suite.

# Quick open lists recently opened files first (issue 1417)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Google Chrome 151:

- `bun run test tests/recent-files.test.ts tests/layout.test.ts tests/saved-layout.test.ts tests/quick-open.test.ts tests/quick-open-browser.test.ts tests/terminal-path-open.test.ts tests/terminal-bare-path-browser.test.ts tests/palette.test.ts tests/phone-files-search-browser.test.ts tests/phone-files-browser.test.ts`:
  203 pass, 0 fail.
- `bun run test tests/layout.test.ts tests/saved-layout.test.ts tests/preferences.test.ts tests/quick-open.test.ts tests/quick-open-browser.test.ts tests/recent-files.test.ts tests/terminal-path-open.test.ts tests/shell.test.ts tests/window-memory.test.ts tests/settings-parse.test.ts tests/force-pushes.test.ts tests/repository-list.test.ts`:
  306 pass, 0 fail.
- `bun run test tests/layout.test.ts tests/saved-layout.test.ts tests/quick-open.test.ts tests/command-palette.test.tsx tests/command-palette-parts.test.ts tests/phone-files-format.test.ts tests/phone-files-screens.test.tsx`,
  after the last source change: 153 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- Not tried: the built desktop app (the restart is tested on a settings file
  and on the mock engine), Windows, macOS, the full suite.

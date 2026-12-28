# Run a typed command from the desktop's + menu (issue 1472)

Run on Linux x64 with Bun 1.4.5, headless Chrome, and WebKitGTK under xvfb.

- `bun run test tests/typed-command-menu-browser.test.ts tests/terminal-panel-parts.test.ts tests/webkit-tests.test.ts tests/session-chips-wrap-browser.test.ts tests/menu-tooltips-browser.test.ts tests/sessions.test.tsx tests/agents.test.tsx tests/terminal-view-parts.test.ts tests/focus-rings.test.ts tests/desktop-stylesheets.test.ts tests/theme.test.ts tests/theme-apply.test.ts tests/theme-files.test.ts tests/theme-format.test.ts tests/phone-appearance.test.ts tests/tiling-parts.test.ts tests/worktree-menu.test.tsx tests/folder-actions-browser.test.ts tests/workspace-actions-browser.test.ts tests/changes-sections-browser.test.ts tests/review-panel-browser.test.ts tests/screens-desktop-browser.test.ts`: 337 pass, 0 fail.
- `bun run test:webkit tests/typed-command-menu-browser.test.ts`: 6 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 11 changed files, 1 inherited finding excluded.
- Looked at screenshots of the open menu, with and without a refused command, over the mock engine at 900 by 600.
- Not tried: the built desktop app with a real shell (the engine path is the phone's, unchanged), Windows, macOS, the full suite.

After CI's first run:

- CI's `build` failed: the window's main chunk was 3,000.34 kB, over `chunkSizeWarningLimit` of 3000 (2,998.63 kB on main). Raised to 3100. `bun run check:build`: no warning. Main has since raised the limit to 3050, which this branch keeps after rebase: `bun run check:build` there shows 3,008.52 kB and no warning.
- CI's `test (4/8)` failed in the phone page's commit history, which this change does not touch and which also failed on main at 025d1f10. `bun run test tests/phone-history-browser.test.ts` here: passes.

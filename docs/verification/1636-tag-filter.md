# Filter the sidebar's worktrees by tag (issue 1636)

Run on Linux x64 with Bun 1.4.5, headless Chrome, and WebKitGTK under xvfb:

- `bun run test tests/adopt-worktree.test.tsx tests/agent-worktree-rows.test.tsx tests/agent-worktrees-read.test.ts tests/agent-worktrees-store.test.tsx tests/agent-worktrees.test.ts tests/changes-sections.test.tsx tests/desktop-stylesheets.test.ts tests/force-pushes.test.ts tests/layout.test.ts tests/menu-tooltips-browser.test.ts tests/phone-appearance.test.ts tests/preferences.test.ts tests/repository-list.test.ts tests/repository-menu-format.test.ts tests/repository-menu.test.tsx tests/row-blocks.test.ts tests/saved-layout.test.ts tests/settings-parse.test.ts tests/shell.test.ts tests/sidebar-*.test.ts* tests/store.test.ts tests/tag-color-picker-browser.test.ts tests/theme*.test.ts tests/typed-command-menu-browser.test.ts tests/webkit-tests.test.ts tests/window-memory.test.ts tests/workspace-keys.test.ts tests/worktree-menu*.test.ts* tests/worktree-tags*.test.ts*`: 938 pass, 0 fail.
- `bun run test:webkit tests/sidebar-filter-menu-browser.test.ts`: 2 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:build`: built.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warnings only.
- Looked at a screenshot of the menu from the browser test page, at 900 by
  640: the tags show with their colors below the four filters, Review ticked.
- Not tried: Windows, macOS, the built desktop app, the full suite.

After review, a row's menu that scrolls gives the keyboard back to the entry
whose menu it closes, and long names wrap in menus:

- `bun run test tests/sidebar-filter-menu-browser.test.ts tests/worktree-tags-browser.test.ts tests/menu-tooltips-browser.test.ts tests/typed-command-menu-browser.test.ts tests/worktree-menu.test.tsx tests/worktree-menu-parts.test.ts tests/desktop-stylesheets.test.ts tests/theme.test.ts tests/phone-appearance.test.ts`:
  125 pass, 1 fail, the new browser case itself, fixed in the test.
- `bun run test tests/sidebar-filter-menu-browser.test.ts`: 3 pass, 0 fail.
  The same on WebKit with `bun run test:webkit`. Without the focus fix the new
  case fails.

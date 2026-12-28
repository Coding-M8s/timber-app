# Full color or left edge only for worktree rows (issue 1414)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/settings-buttons*browser.test.ts tests/theme.test.ts tests/phone-appearance.test.ts tests/desktop-stylesheets.test.ts tests/phone-colors-browser.test.ts tests/worktree-colors.test.ts tests/merged-name.test.ts tests/worktree-tags.test.ts tests/worktree-tags-ui.test.tsx tests/worktree-tags-browser.test.ts tests/arena-header-color-browser.test.ts tests/preferences.test.ts tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/settings-search-browser.test.ts tests/settings-search-format.test.ts tests/settings-search-target.test.ts tests/settings-search-view.test.tsx tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx tests/phone-settings-gear-browser.test.ts tests/phone-row-layout-browser.test.ts tests/sidebar-row-width-browser.test.ts`:
  468 pass, 1 fail. The failure was a stylesheet test in
  `tests/worktree-tags.test.ts` whose pattern matched the new Left edge only
  rule before the row's own rule.
- `bun run test tests/worktree-tags.test.ts tests/webkit-tests.test.ts`, after
  anchoring that pattern to the start of a line: 15 pass, 0 fail.
- `bun run fetch:chrome`, then
  `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  20 pass, 0 fail. Only `tests/screens/settings-tags.png` changed, and the
  picture was looked at: the "Worktree colors" group sits between Tags and
  Merged worktrees.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues,
  with advisory styling warnings only.
- `bun run check:fallow:quick`: no issues found.
- Colored headers in Left edge only sit on the ground headers already have
  (`fillField` for a repository, the sidebar for a group or an arena), which
  "pass the contrast check" in `tests/theme.test.ts` checks in every built-in
  theme.
- Not tried: Windows, macOS, WebKit, the full suite, the built desktop app.

After review, a test that picks Left edge only in Settings, Tags and saves was
added: `bun run test tests/worktree-tags-browser.test.ts`: 17 pass, 0 fail.
`bun run typecheck`: no errors.

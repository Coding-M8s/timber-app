# Skip the Push dialog, per repository or everywhere (issue 1457)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0, Git 2.98.0, and Timber
0.5.9. The browser tests run over the mock engine.

- `bun run test` of 48 unit and render test files that cover the setting, the
  preferences, the row, the menus, the palette, the commit box, the store, the
  phone's Pull and Push, and the engine contract (`tests/sync-*`,
  `tests/pull-section.test.tsx`, `tests/palette*`, `tests/worktree-*`,
  `tests/commit-box*`, `tests/phone-commit-*`, `tests/engine-contract/`, and
  others): 1543 pass, 0 fail.
- `bun run test tests/{sync-action,commit-box,settings-pull,settings-search,
  settings-layout,align,workspace-actions,folder-actions,phone-commit,
  phone-row-layout,menu-tooltips,worktree-tags,settings-fetch}-browser.test.ts`:
  110 pass, 0 fail. New here: the Push box on Cancel and on Push; the row's
  mark, its place, and a second click; a refusal in the dialog; the whole
  command in view in the menu and the palette; publishing still asking; Push in
  the commit box; and a repository's Push switch saved without Pull's changing.
- `bun scripts/test-webkit.ts tests/sync-action-browser.test.ts`: 25 pass, 0
  fail. `bun scripts/test-webkit.ts tests/commit-box-browser.test.ts`: 9 pass, 0
  fail. A first run of the two at the same time lost the WebKit session of the
  first one partway ("Session terminated without a reply"), in a test of Pull's
  box; each of its groups, and then the whole file run alone, passed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes, after the choice
  to skip a dialog moved out of the store's `openDialog`, which it had found
  too complex.
- Seen by eye in Chrome over the mock engine, dark: Settings, Pull and push with
  Ask before pushing off, the row's menu, and the palette with Push highlighted.
- `bun run test tests/screens-settings-browser.test.ts`: 20 fail at first, as
  the section's new name shows in the list beside every section (the same 266
  pixels in 19 of them) and its own page changed. Those 20 kept images were
  updated: 20 pass, 0 fail. `bun run test
  tests/screens-desktop-browser.test.ts`: 9 pass, 1 fail, the Rebase screen, 31
  pixels off its kept image, as recorded for an unchanged `main` on this machine
  in 1451-chop-card.md. That image was left alone.
- Not tried: the desktop build, a real push to a real remote, a real phone, a
  screen reader, Windows, macOS, and the full suite, which CI runs.

# Phone offers no setup scripts on a primary checkout (issue 1446)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- The 48 test files that import the changed modules or cover them: 1018 pass,
  0 fail.

  ```sh
  bun run test tests/adopt-worktree.test.tsx tests/bots-panel.test.tsx \
    tests/changes-panel.test.tsx tests/chop-run.test.tsx \
    tests/chops-panel.test.tsx tests/clean-up-merged-group.test.tsx \
    tests/clean-up-merged.test.tsx tests/command-palette-parts.test.ts \
    tests/command-palette.test.tsx tests/done-dialog.test.tsx \
    tests/fetch-store.test.tsx tests/files-panel.test.tsx \
    tests/file-tree.test.ts tests/folder-actions-format.test.ts \
    tests/palette-split.test.ts tests/palette.test.ts \
    tests/phone-action-plan.test.ts tests/phone-actions-browser.test.ts \
    tests/phone-action-screens.test.tsx tests/phone-page-browser.test.ts \
    tests/phone-setup-waits.test.ts tests/phone-start-from.test.tsx \
    tests/phone-workflows-browser.test.ts tests/phone-workflows.test.tsx \
    tests/quick-open.test.ts tests/repository-menu.test.tsx \
    tests/review-link-store.test.tsx tests/run-chop.test.tsx \
    tests/run-setup-dialog.test.tsx tests/search-files.test.ts \
    tests/seen-status.test.tsx tests/setup-wait.test.ts \
    tests/shortcuts-section.test.tsx tests/shortcuts.test.ts \
    tests/sidebar-reveal.test.tsx tests/sleeping-row-marks.test.tsx \
    tests/start-workflow-dialog.test.tsx tests/sync-action-ui.test.tsx \
    tests/terminal-redraw.test.ts tests/waiting.test.tsx \
    tests/workflows-panel.test.tsx tests/working-agents.test.tsx \
    tests/workspace-actions.test.ts tests/workspace-keys.test.ts \
    tests/worktree-menu-parts.test.ts tests/worktree-menu.test.tsx \
    tests/worktree-row-parts.test.tsx tests/worktree-tags-ui.test.tsx
  ```

- The screen tests: 35 pass, 0 fail.

  ```sh
  bun run test tests/screens-phone-browser.test.ts \
    tests/phone-screens-browser.test.ts tests/phone-later-screens-browser.test.ts \
    tests/screens-desktop-browser.test.ts tests/screens.test.ts
  ```

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no dead code; two clone groups, both in lines
  this change did not write.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: a real phone, Windows, macOS, the full suite, and Timber's own
  answer to `timber open --setup` in a primary checkout.

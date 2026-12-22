# Remove the leftover of an interrupted backup (issue 1196)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.6 on PATH.
No released Timber can remove a leftover yet, so the runs that remove a real
one used a build of Timber's main branch at 7e97699 (which still calls itself
0.5.6), made with `bun build --compile src/index.ts` and named in
`TIMBER_APP_TIMBER_PATH`.

- `bun run typecheck`: no errors.
- `bun run test` with the 53 files below, with Timber 0.5.6: 1384 pass, 5 skip,
  0 fail.
- `TIMBER_APP_TIMBER_PATH=<main build> bun run test tests/backups.test.ts
  tests/engine-contract/bun.test.ts`: 121 pass, 1 skip (the case for a Timber
  with no backup list), 0 fail. The two contract cases that remove by name and
  the real removal in `tests/backups.test.ts` ran.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warn. Nothing
  introduced. `repositoryDialog` in `Dialogs.tsx` went from cyclomatic 14 to
  15 with the new dialog's case.
- The new fixtures `list-leftover.json` and `delete-leftover.json` in
  `tests/fixtures/timber-backup/` were recorded from the same main build on a
  leftover made by hand.
- Looked at by hand, on the mock engine in headless Chrome at 1280x800: the
  Remove button on the removable row, none on the damaged one, the Remove
  dialog with its command and focus on Keep, and a window that does not scroll.

The 53 files: `tests/backups-parse.test.ts`, `tests/backups-store.test.tsx`,
`tests/backups.test.ts`, `tests/base-refs.test.ts`, `tests/base-ref.test.ts`,
`tests/dialog-frames.test.ts`, `tests/dialog-frame.test.ts`,
`tests/dialogs-parts.test.tsx`, `tests/engine-contract/bun.test.ts`,
`tests/engine-contract/mock.test.ts`, `tests/engine-core.test.ts`,
`tests/engine-drift.test.ts`, `tests/mock-rebase.test.ts`,
`tests/new-worktree-start-from.test.tsx`, `tests/phone-arenas-real.test.ts`,
`tests/phone-bridge.test.ts`, `tests/phone-conflicts.test.ts`,
`tests/phone-files-handlers.test.ts`, `tests/phone-handlers.test.ts`,
`tests/phone-issue-board.test.ts`, `tests/phone-removal.test.ts`,
`tests/phone-repositories.test.ts`, `tests/phone-writes.test.ts`,
`tests/rebase-dialog-parts.test.ts`, `tests/rebase-dialog.test.tsx`,
`tests/rebase-send.test.tsx`, `tests/repository-reads.test.ts`,
`tests/repository-section-parts.test.ts`,
`tests/screens-desktop-browser.test.ts` (the sidebar screenshot is unchanged,
since the new row is below its fold), `tests/sidebar-arrangement.test.ts`,
`tests/sidebar-changes-store.test.ts`, `tests/sidebar-filter-menu.test.tsx`,
`tests/sidebar-filters.test.ts`, `tests/sidebar-focus.test.ts`,
`tests/sidebar-icon-dialog-parts.test.ts`,
`tests/sidebar-icons-browser.test.ts`, `tests/sidebar-icons-split.test.ts`,
`tests/sidebar-icons-store.test.ts`, `tests/sidebar-icons.test.ts`,
`tests/sidebar-icons-ui.test.tsx`, `tests/sidebar-look.test.ts`,
`tests/sidebar-parts.test.ts`, `tests/sidebar-picks.test.ts`,
`tests/sidebar-pins.test.ts`, `tests/sidebar-pointer-browser.test.ts`,
`tests/sidebar-reveal-browser.test.ts`, `tests/sidebar-reveal.test.tsx`,
`tests/sidebar-row-width-browser.test.ts`, `tests/sidebar-state.test.ts`,
`tests/sidebar-tags.test.ts`, `tests/status-hook-files.test.ts`,
`tests/store.test.ts`, `tests/terminals.test.ts`.

Not tried: Windows, macOS, the full suite, a desktop build, and a leftover
made by killing a real `timber backup create` (Timber's own tests do that).

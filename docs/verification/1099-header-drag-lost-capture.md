# A header drag ends when its pointer capture is lost (issue 1099)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine
in the test browser (Chromium, through `tests/support/browser.ts`).

## Commands

- Without the change to `src/mainview/components/Sidebar.tsx` and
  `RepositorySection.tsx`, `bun test tests/repository-groups-browser.test.ts -t "issue 1099"`:
  0 pass, 2 fail. Both new tests stopped at "Never happened: the drag ended
  with its marks": the dragged section kept `dragging` and its drop mark.
- With the change, the same command: 2 pass, 0 fail.
- `bun run test tests/repository-groups-browser.test.ts tests/sidebar-parts.test.ts tests/repository-groups-sidebar.test.tsx`:
  75 pass, 0 fail, across 3 files. The browser suite ran (it is skipped only
  where no browser is installed, or on Windows): 15 tests, 2 of them new.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 4 changed files.

## What the tests check

- `tests/repository-groups-browser.test.ts`, "a repository header drag that
  loses the pointer ends": a repository header is dragged below the next
  one, a drop mark shows, and the browser takes the pointer back with `releasePointerCapture`,
  so no pointerup reaches the header. With the next pointer move, every
  `dragging` and `drop-*` mark leaves the sidebar, the release that follows
  moves nothing, and the next click on the header still unfolds it.
- The same file, "a group header drag that loses the pointer ends": the same
  for a group header dragged onto another group; the groups keep their
  order, and the next click folds the group.
- A normal drag and drop of a repository and of a group, and a click that
  folds a header, are still covered by the tests already in that file, which
  pass.

## What was not tried

- The loss is simulated with `releasePointerCapture` in the page. The window
  losing focus mid-drag in the Electrobun desktop window was not reproduced,
  and no platform's desktop build was run.
- A header removed from the page mid-drag: the browser then tells the
  document, not the header, of the lost capture, and this change does not
  handle that case.
- The full suite; CI runs it.

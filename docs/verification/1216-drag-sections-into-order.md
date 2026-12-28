# The sections of the Changes view go in the person's own order (issue 1216)

Run on Linux x86_64 with Bun 1.5.0. Browser tests ran on Chrome for Testing 159 unless said otherwise.

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues found.
- `bun run test tests/changes-sections-browser.test.ts tests/side-panel-rail-browser.test.ts tests/changes-sections.test.tsx tests/preferences.test.ts tests/side-panel-order.test.ts tests/side-panel-order-field.test.tsx tests/theme.test.ts tests/changes-panel.test.tsx tests/bots-panel.test.tsx tests/store.test.ts tests/app-shell.test.tsx tests/settings-layout-browser.test.ts tests/commit-graph-browser.test.ts tests/review-panel-browser.test.ts tests/commit-box-browser.test.ts tests/side-panel-rows-browser.test.ts tests/screens-desktop-browser.test.ts`: 424 pass, 1 fail. The one is the Rebase screen, 31 pixels from its kept image; docs/verification/1215-every-section-its-own-toggle.md records the same 31 on this machine without either change. The Changes and diff screens match their kept images.
- On WebKitGTK, `bun run test:webkit tests/changes-sections-browser.test.ts`: 18 pass, 0 fail. `bun run test:webkit tests/side-panel-rail-browser.test.ts`: 17 pass, 1 fail: "at 300% zoom" could not make the window 427 by 300 pixels ("the screen may be too small"). It was not run on `main` to compare. The rail's drag, which now shares its code with the sections, passes there.

## After the audit

- The pre-push hook's `bun run check:audit` first refused the push: every test passed, but two handlers that only browser tests reach were too complex. The scroll during a drag is now one tested function (`scrollForPointer`), shared with the chops panel, and the menu's handler is simpler.
- `bun run test tests/changes-sections-browser.test.ts tests/side-panel-order.test.ts tests/changes-sections.test.tsx tests/chop-order.test.tsx tests/chops-panel-browser.test.ts tests/side-panel-rail-browser.test.ts`: 138 pass, 0 fail. `bun run typecheck` and `bun run check:fallow:quick`: no errors.

## After a rebase and the first CI run

- Rebased onto `68cfe420` (issue 1452); the one conflict was an import list in `ChopsPanel.tsx`. The nine test files nearest to both changes: 240 pass, 0 fail.
- CI's build job failed: `check:build` warned that the largest chunk was over 3,000 kB. It was 3,238 kB, against 2,970 on `main`, because `order-drag` was the first import of `ChopsPanel.tsx`, and that order made the bundler fold the shared chunks into it. With the import among its neighbors the chunk is 2,973 kB, and `bun run check:build` prints no warning. The limit was not changed.

## What the new cases cover

- `tests/changes-sections-browser.test.ts`: a folded and an open section dragged by the text that folds them, with the line, the order saved and shown in another worktree, and every fold as it was; a drop back in place; Escape; a press on the graph's switch; Move up and Move down with the keyboard on the moved heading and the words a screen reader hears; the ⋯ menu's order and Reset order; a hidden section coming back to its place; two other orders with every section open at 900, 768, 700, 600, and 420 pixels; and a drag that scrolls the foot at 600.
- `tests/changes-sections.test.tsx` and `tests/preferences.test.ts`: unknown, repeated, and missing sections in a saved order, a restart, quick moves, and a save that fails.

## Not tried

- The built desktop app, macOS, and Windows.
- The full test suite, which CI runs.

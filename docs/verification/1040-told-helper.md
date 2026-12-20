# One "told" helper for telling the engine what the window cares about (issue 1040)

Run on Linux x86_64 with Bun 1.4.5. No desktop build and no browser test
were run: the change moves code without a visible change.

## Commands

- Before the change, `bun run test tests/file-tree-module.test.ts tests/file-viewer-module.test.ts tests/store.test.ts tests/watched-attention.test.ts tests/fetch-store.test.tsx`:
  186 pass, 0 fail.
- `bun run test tests/told.test.ts tests/file-tree-module.test.ts tests/file-viewer-module.test.ts tests/store.test.ts tests/watched-attention.test.ts tests/fetch-store.test.tsx tests/refresh-policy.test.ts tests/files-panel.test.tsx tests/review-mark-store.test.tsx`:
  267 pass, 0 fail, across 9 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced issues in the 11 changed files.

## What the tests check

- `tests/told.test.ts` (new) drives `told` with a fake engine call: the
  first value is told and then only a changed one; null is told the first
  time; the bridge throws, then comes up, and the value is sent again on
  the next update; a key given compares the values; a value forgotten is
  told again; and a change the call itself sets off is not told twice.
- `tests/fetch-store.test.tsx` adds a store test: a force-push mark left
  while `forcePushSeen` throws is told on the next change. Before, such a
  mark was dropped.
- `tests/file-tree-module.test.ts` adds that the first look with nothing
  shown tells the engine to watch nothing, once.
- `tests/file-viewer-module.test.ts` adds that a watch of the shown files
  that could not be asked for is asked for again on the next change, with
  a new number.
- The existing tests of `attend`, the file tree's watch, the shown files'
  watch, and a review round seen (`tests/review-mark-store.test.tsx`) are
  unchanged and still pass. The retry of `attend` and of the file tree's
  watch had tests before; `reviewSeen` throwing has none, and relies on
  `told`'s own test.
- To see the retry tests bite, the line in `told` that forgets a value
  whose call threw was removed by hand: four tests then failed (the
  `told` test, the file tree's, the file viewer's, and the force-push
  one).

## Behavior notes

- A force-push mark that could not be told is now told again on the next
  change, until another mark shows.
- The file tree tells the engine to watch nothing on its first look when
  nothing shows, as the file viewer already did, so a window loaded again
  with the Files panel hidden ends the watches of the window before.

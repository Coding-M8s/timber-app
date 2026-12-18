# Store test: hiding the window ends the watch of the shown files (issue 1018)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine.
Only a test was added; no app code changed.

## Commands

- `bun run test tests/open-file-disk-format.test.ts`: 9 pass, 0 fail, 52
  `expect()` calls.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 2 changed files.

## What the test checks

`tests/open-file-disk-format.test.ts`, "the store watches the shown file, and
ends the watch as the window hides, the tab closes, and the store stops":
over the mock engine, it reads `watchedShownFiles()` right after each step,
with no wait between, and checks that steps 1 to 5 each sent a new ask:

1. A file opened in the selected worktree is watched.
2. Hiding the window (`windowChanged`) sends an empty list.
3. Showing it again watches the file again.
4. Closing the tab sends an empty list.
5. With the file opened again and watched, stopping the store sends an empty
   list. The file is opened again first because after step 4 the engine was
   already told an empty list, so stopping would have nothing new to send.
6. After the stop, hiding and showing the window again still watches
   nothing: a stopped store does not attend.

## Checked by hand

The acceptance criterion, that the test fails when the store stops doing its
part, was checked by breaking the code and running
`bun test tests/open-file-disk-format.test.ts -t "the store watches the shown file"`,
then restoring the file with `git checkout`:

- `windowChanged` in `src/mainview/store/store.ts` without its `update({})`,
  so it no longer reaches the file viewer's `follow`: 0 pass, 1 fail.
- `stop` in `src/mainview/store/file-viewer.ts` without its `tellWatch()`, so
  stopping sends no empty list: 0 pass, 1 fail.
- `watching` in `src/mainview/store/store.ts` as `windowState.visible` alone,
  without `attending`: 0 pass, 1 fail.

## Not tried

- The full suite (CI runs it), the desktop build, and the main process's
  real folder watches, which `tests/shown-files.test.ts` covers.

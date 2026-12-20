# Do not ask for the watch again where no watch can cover the file (issue 1016)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the main
process's shown files watch on real temporary folders, and the file viewer
module with a fake engine and clock.

## Commands

- `bun run test tests/copy-on-select.test.ts tests/desktop-requests.test.ts tests/file-image-browser.test.ts tests/file-viewer-module.test.ts tests/file-viewer-parts.test.ts tests/file-viewer.test.tsx tests/focus-rings.test.ts tests/line-blame-browser.test.ts tests/markdown-tables-browser.test.ts tests/new-file-browser.test.ts tests/open-file-disk-format.test.ts tests/outside-file-browser.test.ts tests/shown-files.test.ts tests/shutdown.test.ts tests/store.test.ts tests/text-editor-browser.test.ts tests/text-editor-keyboard-browser.test.ts`
  (every test file that names the shown files, `watchShownFiles`,
  `tellShownFile`, or the file viewer): 278 pass, 0 fail, across 17
  files, before the final review's fixes. After them, `bun run test tests/shown-files.test.ts tests/file-viewer-module.test.ts`:
  54 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the changed files.
- The ask-again rule was put back as it was (ask for any change no watch
  told of, unless covered): the new tests of a file only watched, and of a
  second tab and a new ask of one, fail there, and pass with the change.

## What the tests check

`tests/shown-files.test.ts`, on real folders, with only `hearsEveryChange`
pretended:

- A file system not known to hear every change answers **watched**; a real
  write tells changed, and nothing says unwatched, so the window has no
  reason to ask again. A second ask answers watched again. This is how the
  criterion's "test on real folders" is read: the main process's side runs
  on real folders, and the window's side, which decides whether to ask, is
  the module test below.
- A link, a path through a link, and a hard link answer watched; a link
  made later, or a plain file replaced by one, turns watched, then changed.
- A missing folder, a path that breaks the rules, a folder past the cap,
  and a watch that cannot start answer **unwatched**.
- A removed folder, and a watch that breaks, make the file unwatched and
  changed; asking again once the folder is back covers it. With
  `hearsEveryChange` false, a file watched whose folder is removed turns
  unwatched and changed, and asking again once the folder is back watches
  it, and a write there is told (run five times in a row: 5 pass).

`tests/file-viewer-module.test.ts`:

- A change the timed check finds on a watched file sends no new ask, and the
  file stays on the 2 second check, also after news of a change.
- A watched file told unwatched and changed, as when its folder is removed,
  asks again after its next change: a folder removed and made again is
  watched again.
- A second tab of a watched file is watched too, and a new ask, sent as
  another file shows, keeps it watched until its news comes: a change found
  meanwhile sends no extra ask.
- An unwatched file's change still asks again, and a watched file written
  every 100 ms is read at most every 2 seconds.

## Not verified, and a known gap

- A file only watched whose folder above is renamed away and made again,
  which no event tells of, stays on the dead watch until the shown files
  change and the window asks again. The 2 second check still finds each
  change. Asking again for every unheard change to such a file would bring
  back the cost this issue removes.
- macOS, Windows, and network shares, where `hearsEveryChange` says no, were
  not run; the tests pretend it.

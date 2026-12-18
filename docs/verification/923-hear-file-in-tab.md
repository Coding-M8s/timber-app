# Hear a change to the file in a tab (issue 923)

Run on Linux x64 (kernel 7.2, ext4 temporary folder) with Bun 1.4.5 and
Git 2.43.0.

## Tests

- `bun run test tests/shown-files.test.ts tests/file-viewer-module.test.ts
  tests/open-file-disk.test.tsx tests/open-file-disk-format.test.ts
  tests/store.test.ts tests/desktop-requests.test.ts tests/shutdown.test.ts
  tests/file-viewer.test.tsx tests/worktree-folders.test.ts
  tests/worktree-edits.test.ts tests/local-file-system.test.ts`: 261 pass,
  0 fail, after the review's last fixes.
- `tests/shown-files.test.ts` uses real folders and the app's own watch
  (`watchWithNode`). Only `hearsEveryChange` is pretended. It covers: a
  write, a save by rename, a delete, and the file made again, all heard for
  a file outside every worktree; an ignored file of a real repository heard,
  with `git status` and the folder's fingerprint unchanged; links, a hard
  link, a missing folder, and a removed folder, all uncovered; a folder above
  that is renamed away and made again, watched again at the next ask; the
  cap; a newer ask; watching nothing.
- Three fixes were checked by breaking them on purpose. With the check after a
  save taken out of `saveText`, the test "a covered file saved here is read
  back when the save answers" fails. With the inode compare taken out of
  `keepWatching`, the test "a folder above renamed away and made again"
  fails. With the heard change spent by the first tab's check, the test "a
  change heard to a file two tabs show asks for no new watch" fails. All
  pass with the code as it is.

## Probe of Bun's watch

A script on a temporary folder, with Bun 1.4.5's `fs.watch` on one folder,
not recursive:

- A write gives `rename a.txt`, then `change a.txt`.
- A save by rename gives events for the temporary name, then `rename a.txt`.
- A delete gives `rename a.txt`.
- Removing the watched folder gives `rename f` (the folder's own name)
  twice. After that nothing comes, even once the folder and file are made
  again.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exits 0. Verdict
  pass, with no introduced dead code, duplication, or complexity.

## Not run

- The desktop build, and the app by hand. No claim is made for macOS or
  Windows. There `hearsEveryChange` says no, so a shown file stays
  uncovered and is checked every 2 seconds, as before.

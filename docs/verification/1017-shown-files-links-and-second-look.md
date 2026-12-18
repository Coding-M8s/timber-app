# The shown files' watch notices a new link and looks again after a dropped event (issue 1017)

Run on Linux x86_64 with Bun, against real temporary folders and a real Git
repository.

## Commands

- `bun run test tests/shown-files.test.ts`: 19 pass, 0 fail. Run six times in a
  row, each 19 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.

## What the tests check

- A shown file missing at the ask, then made as a symlink, and another then
  made as a hard link of a file, are told covered, then uncovered, then
  changed.
- A plain file replaced by a symlink renamed over it is told covered, then
  uncovered once, then changed.
- With a pretend watch called by hand, and the look once more run by hand
  (an injected `schedule`, so timing on a busy runner cannot make it pass
  or fail), a write whose event comes is told
  changed; a second write with no event is told changed at the look once
  more, with no 30 second check; after that, a file left alone is told
  nothing more.
- Closing, and asking for no files, call off a look once more on its way:
  a write after it is not told when the look is then run by hand.
- An ignored file of a worktree: after a change and the look once more,
  `git status` and the repository's fingerprint are as they were, so the
  watch ran no Git and wrote nothing. It reads no content by construction:
  it only calls `lstat`, `stat`, and `realpath`.

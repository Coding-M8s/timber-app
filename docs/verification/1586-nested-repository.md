# A nested repository is listed as one, and never staged (issue 1586)

Run on Windows 11 x86_64 with Bun 1.4.5, Git 2.50.1.windows.1, and Timber
0.5.10.

## What Git does

In a scratch repository with a linked worktree holding a plain untracked
folder `plain/a.txt`, a clone made with `git init clone`, and a worktree of
the same repository at `inner` (its `.git` a file):

- `git status --porcelain=v2 -z --untracked-files=all` printed `? clone/`,
  `? inner/`, and `? plain/a.txt`. Only a Git checkout of its own comes as a
  folder ending in `/`.
- `git diff --no-index -- /dev/null clone/` failed with
  `error: Could not access 'clone/nul'`, exit 1, so there is no diff to show.

## Commands

- `bun run test tests/nested-repository.test.ts`: 4 pass, 0 fail. It runs on
  Windows too: the real-repository test lists `clone/` and `inner/` as nested
  repositories and `plain/a.txt` as a file, refuses to stage, discard, or diff
  `clone/` with the reason, and leaves the files, refs, HEAD, and index of the
  worktree and of the worktree inside it as they were; the list's Stage all
  then runs `git add -- plain/a.txt` and the index has no gitlink (`160000`).
- `bun run test tests/stage-files.test.tsx tests/nested-repository.test.ts tests/phone-format.test.ts tests/phone-commit-plan.test.ts tests/change-writes.test.ts tests/discard-files.test.ts tests/index-writes.test.ts`:
  116 pass, 36 skip, 0 fail. The skipped tests are the real-repository tests
  of index-writes and discard-files, which skip on Windows as before.
- Every non-browser test file that uses the mock engine or a changed module
  (288 files, found with `grep -rlE` over `tests/`): 5360 pass, 362 skip,
  0 fail. Four expectations of `tests/changes-tab.test.tsx` count the
  gallery's Untracked as 6, for its new `vendor/old-clone/`.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0; its 5
  complexity warnings are the ones main has already (`audit gate excluded 5
  inherited findings`).

## What the tests check

- `tests/stage-files.test.tsx`: with the mock engine and a nested repository
  in Untracked, its row is named `old-clone` in `vendor`, says "Nested
  repository", has the reason as its tooltip and no Stage or Discard; the
  group's Stage all and the list's Stage all leave it out and count without
  it; the store will not stage it and the engine refuses with the reason;
  opening it shows "Nested repository" and no "Could not show the changes" or
  "is not a path inside the worktree".
- `tests/phone-format.test.ts` and `tests/phone-commit-plan.test.ts`: the
  phone's row names the folder with "Nested repository", its diff screen says
  what it is as a status, not a failure, and the Commit screen gives it no
  box.
- `tests/change-writes.test.ts`: a discard of it says what it is.

## Not tried

- The desktop build and the browser tests: no window was opened, so no
  screenshot. CI runs the browser tests.
- macOS and Linux, and the full suite (`bun run test:change --list` picks
  every test file on Windows).

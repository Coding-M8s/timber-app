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
- Every test file that uses the mock engine or a changed module, found with
  `grep -rlE` over `tests/`: 307 files. Of them, the 287 that are not browser
  tests (`bun run test <files>`): 5360 pass, 218 skip, 0 fail, across 272
  files. Four expectations of `tests/changes-tab.test.tsx` count the
  gallery's Untracked as 6, for its new `vendor/old-clone/`.
- The 20 browser tests among them, with
  `CHROME_BIN="C:/Program Files/Google/Chrome/Application/chrome.exe"` (the
  installed Chrome, not the pinned one): 84 pass, 50 skip, 21 fail. All 21
  are in `tests/phone-terminal-browser.test.ts` ("Never happened: the
  worktrees showed"), and the same file on `origin/main` on this machine
  fails the same 21 of 21, so they are not this change's.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0; every
  complexity warning it prints is one main has already (`audit gate excluded
  6 inherited findings`).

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

## By hand

The browser sample (`createMockEngine(browserSampleRepositories)`) in the
installed Chrome, driven through `openSidebarPage` from tests/support/browser.ts
with a page made for it and deleted after: in feat/tax-rules, Untracked shows
`old-clone` with the folder icon, `vendor`, and "Nested repository" where a
file's counts go, and the list's Stage all counts 13 files without it.
Opening it shows a tab named `old-clone` whose title line has the folder
without the slash and no counts, View file, or Open in editor, and whose body
says "Nested repository" with what it is and that it has no diff here.

## Not tried

- The desktop build: no Electrobun window was opened.
- macOS and Linux, and the full suite (`bun run test:change --list` picks
  every test file on Windows).

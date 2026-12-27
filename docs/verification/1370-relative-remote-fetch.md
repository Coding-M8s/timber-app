# Fetch a remote given as a relative path (issue 1370)

Run on Windows 11 with Bun 1.4.5 and Git 2.50.1.windows.1, against real
temporary repositories with a local bare remote.

## What Git does

In a throwaway folder, a checkout `alpha` whose `origin` is `../origin.git`,
a bare repository beside it, and a linked worktree `wt/one`:

- `git -C alpha fetch origin` and `git -C alpha/sub fetch origin`: work.
- `git --git-dir alpha/.git fetch origin` from the parent folder: fails with
  "fatal: '../origin.git' does not appear to be a git repository", as the
  app's fetch did.
- `git --git-dir <alpha>/.git fetch origin` run in `alpha`: works.
- `git -C wt/one fetch origin`: fails the same way, so Pull's fetch, which
  ran in the worktree, failed too.
- A bare clone with the same relative `origin`: `git -C bare.git fetch
  origin main` works.

So Git finds a relative remote path from the folder it runs in. The
fetcher's own fetch now runs in the repository's primary checkout
(`WatchTarget.path`), and Pull's fetch runs there too. Base refs already ran
their fetch there.

## Commands

- `bun run test tests/fetcher.test.ts tests/sync-actions.test.ts tests/base-refs.test.ts tests/phone-writes.test.ts`:
  45 pass, 45 skip, 0 fail across 4 files. The skips are the Pull and Push,
  base refs, and phone suites, which the repository skips on Windows.
- The new fetcher cases without the change in `src/bun/fetcher.ts`: the
  relative path case fails (`outcome: "failed"`); with it, all three pass.
- `tests/sync-actions.test.ts` and `tests/base-refs.test.ts` with their
  `describe.skipIf(windows)` turned off by hand for the run, then put back:
  - The new Pull case passes; with only `src/bun/sync-actions.ts` put back,
    it fails with "fatal: '../remote.git' does not appear to be a git
    repository". The other Pull and Push cases pass, except "push: a remote
    branch that moved on is refused with Timber's words", which fails the
    same way on `origin/main` without this change (a Windows difference,
    not this issue).
  - The new base refs case passes.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the changed files.

## What the tests check

- `tests/fetcher.test.ts`, "a remote given as %s fetches, marks a
  force-push, and leaves files and other refs as they were", for a relative
  path, a full path, and a `file://` URL: Fetch now answers fetched,
  `origin/main` and `origin/feature` move, the force-push of `feature` is
  marked, the repository is reported changed, local branches, tags, HEAD,
  the primary checkout's and the linked worktree's files are as they were,
  no `FETCH_HEAD` is written, and the remote's URL is unchanged.
- `tests/sync-actions.test.ts`, "fetches a remote given as a relative path
  from the primary checkout, for a worktree in another folder": a linked
  worktree moved two folders deeper Pulls with no fetch failure and
  fast-forwards; main, the tags, and the primary checkout's files stay.
- `tests/base-refs.test.ts`, "the fetch of a remote base finds a remote
  given as a relative path, and moves no other ref".

## Not verified

- The desktop build was not run; the change was not tried in the installed
  app.
- Push runs `timber publish` in the worktree, and Git pushing from a linked
  worktree has the same relative path problem (`git -C wt/one push` fails
  the same way). That is Timber's command, not changed here.

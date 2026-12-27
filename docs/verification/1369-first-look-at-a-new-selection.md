# A worktree edited while not selected shows its edits when selected (issue 1369)

Run on Windows 11 x64 with Bun 1.4.5, Git 2.50.1.windows.1, and Timber 0.5.7:

- `bun run test tests/first-look.test.ts tests/refresh-policy.test.ts tests/worktree-stamp.test.ts tests/covered-watch.test.ts tests/listing-pace.test.ts tests/repository-watcher.test.ts tests/engine-drift.test.ts`:
  192 pass, 0 fail. `tests/first-look.test.ts` includes the real repository
  case with the installed Timber (not skipped): a rename, a deletion, a staged
  add, a nested untracked file, and a name with a space match Timber's own
  listing; an edit made after the listing is out of date; the next listing
  matches again; `fingerprint` of the repository is the same before and
  after each look.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  8 changed files (2 inherited findings excluded).
- Not tried: the running app by hand, macOS, Linux (so the covered watch on a
  covered file system only through the refresh policy's tests), the full
  suite.

A later run, after the once-per-stamp memory moved from `createFirstLook`
into the refresh policy, so a look dropped because the selection moved on is
told at the next selection (a policy test covers it): the same commands,
193 pass, 0 fail; typecheck and `check:fallow:quick` as above; the audit: no
introduced issues in 9 changed files.

# One gaps file per issue (issue 1674)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1. Only Markdown changed.

## Merge trial

In a throwaway clone of the worktree, with `changed` being this change on top
of `fe3cc3c6`:

- Branches `a` and `b` from `changed`, adding
  `docs/windows-gaps/9001-first.md` and `docs/macos-gaps/9001-first.md`, and
  the same two files named `9002-second.md`. `git merge a` then `git merge b`
  into a third branch from `changed`: both exit 0. `git rebase a` on a copy of
  `b`: exit 0.
- A branch from `fe3cc3c6` that appends a row to `docs/windows-gaps.md` and to
  `docs/macos-gaps.md`, as an open pull request would, merged into `changed`:
  exit 0.
- Control: two branches from `fe3cc3c6`, each appending its own row to both
  old lists, merged into each other: exit 1, `CONFLICT (content)` in both
  files.

## Checks

- A script that follows every relative link and anchor in the two old lists and
  the two folder READMEs: none broken.
- `git diff origin/main -- docs/windows-gaps.md docs/macos-gaps.md`: no table
  row removed or changed.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues, exit 0.
- No test or script reads the changed files (`git grep`), so no tests were run.
  `bun run test:change --list` names 852 test files here, because its recorded
  map is 644 files behind, not because of this change.
- Not tried: the full suite.

# The pre-push audit uses measured coverage (issue 1269)

Run on Linux x64 (18 cores) with Bun 1.4.5 (`.bun-version` is 1.4.4), Git 2.43,
Timber 0.5.7, Google Chrome 151, and Fallow 3.51.0.

## Method

Each commit was checked out in a throwaway clone and merged with the `main` it
was tried against, `origin/main` was pointed at that commit
(`git update-ref refs/remotes/origin/main <base>`), and
`scripts/audit-measured.ts` (what `bun run check:audit` runs) was copied in and
run, kept out of the change with `.git/info/exclude`. Then
`bunx --no-install fallow audit --base origin/main`, the hook's earlier check,
was run with no coverage file there. Other work ran on the machine, so the
times are rough (load average 6 to 11).

## Failed pull request runs

The head of each run CI failed on CRAP, between December 21 and 26, 2026.

| Commit | CI reported | `check:audit` | Earlier check | Test files run | Total time (earlier check) |
| --- | --- | --- | --- | --- | --- |
| 606e8f118c | `drawn` | the same, exit 1 | exit 0 | 14 of 775 | 8 s (3 s) |
| 58649410db | `put` | the same, exit 1 | exit 0 | 195 of 790 | 23 s (3 s) |
| 9bac6d2271 | `answer`, an arrow | the same, exit 1 | exit 0 | 503 of 793 | 97 s (3 s) |
| c171802447 | `issuesPart`, `afterPreferencesSaved` | the same, exit 1 | exit 0 | 501 of 797 | 97 s (3 s) |
| b3c34bc865 | four in `PlanDialog.tsx` | the same, exit 1 | exit 0 | 508 of 800 | 100 s (4 s) |
| 17ded27762 | `read` | the same, exit 1 | exit 0 | 414 of 809 | 79 s (3 s) |

All six report every function CI's audit reported, and no other.

## Pull requests that passed

Merged commits on `main`, each against its parent. All passed CI's audit, so
any refusal would be a false report.

| Commit | Changed files | Test files run | `check:audit` | Total time (earlier check) |
| --- | --- | --- | --- | --- |
| 4673630f | 48 | 414 of 809 | exit 0 | 82 s (4 s) |
| 0979db33 | 10 | 112 of 809 | exit 0 | 20 s (3 s) |
| 03f78b49 | 31 | 430 of 809 | exit 0 | 88 s (3 s) |
| ea9c89c3 | 43 | 326 of 808 | exit 0 | 61 s (3 s) |
| b7d2a8b1 | 25 | 213 of 805 | exit 0 | 33 s (4 s) |
| 2c2e124b | 61 | 415 of 807 | exit 0 | 77 s (3 s) |
| 90f2e4b4 | 52 | 428 of 804 | exit 0 | 79 s (3 s) |
| 6e016667 | 46 | 439 of 803 | exit 0 | 82 s (4 s) |
| 3f10fdc1 | 55 | 567 of 800 | exit 0 | 112 s (4 s) |
| ed7b1a6b | 32 | 441 of 800 | exit 0 | 86 s (4 s) |
| 9c9d8fa9 | 7 | 1 of 800 | exit 0 | 7 s (4 s) |
| b975a716 | 8 | 5 of 799 | exit 0 | 9 s (4 s) |

False refusals: 0 of 12. No related test failed in any of the 18 runs.

On b975a716 the report also lists 12 functions of `tests/support/browser.ts`,
which only browser tests run. They were there before the change, so the audit
counted them as inherited and passed. A change that adds a complex function
there would be reported although CI passes it.

## Time added

- Small: 3 to 5 s for 1 to 14 test files (9c9d8fa9, 606e8f118c, b975a716).
  Two more small changes, of source that more tests import, took 19 s
  (e83b3fb7, 2 files, 104 test files) and 23 s (6bdd389d, 6 files, 112).
- Large: 75 to 110 s for 400 to 570 test files. Most pull requests here are
  this kind.

It stays in `pre-push`: a failed CI round costs much longer, and no passing
pull request was refused. `git push --no-verify` skips it.

## The change itself

- `bun run test tests/audit-measured.test.ts tests/git-hooks.test.ts`: 29 pass,
  0 fail. With the hook's `unset` line removed, the linked-worktree test fails:
  the checks then inherit `GIT_DIR`.
- `bun run check:audit` on the branch: 271 of 810 test files, 5852 pass, 1
  skip, 0 fail; audit passed; 48 s; no `coverage/` left.
- `bun run check:audit` interrupted with SIGINT to its process group after
  12 s: exit 130, its temporary folder and the test run's removed. With
  SIGTERM instead: exit 143, the temporary folder removed.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- Not tried: Windows, macOS, the full suite, CI's `check:fallow` with full
  coverage (CI runs it).

## After a rebase

Rebased onto e1febbda (issues 1236 and 1241), with no conflicts. `git push`
from this linked worktree then ran the new hook for real: typecheck, Fallow's
quick check, `tests/webkit-tests.test.ts` (2 pass), and `bun run check:audit`
(273 of 815 test files, 5873 pass, 0 fail, audit passed). The whole push took
65 s.

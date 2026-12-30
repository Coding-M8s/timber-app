# Mass-merging 20 branches (issue 1551)

## Checks of the change

Run on 2026-12-30, on Linux, after merging `origin/main` (with pull request #1564) into the branch.

- `bun run typecheck`: passed.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run test` with the `tests/landing-*` files, `tests/mock-landing.test.ts`, `tests/land-script.test.ts`,
  `tests/working-agents.test.tsx`, `tests/working-agents-browser.test.ts`, `tests/engine-drift.test.ts`,
  `tests/waiting.test.tsx`, and `tests/store.test.ts` (19 files): 463 passed, 0 failed.
- `bun run test` with `tests/engine-contract/{mock,bun,desktop}.test.ts`: 257 passed, 1 skipped, 0 failed.

## Measurements

Result: 20 branches do not mass-merge in 10 minutes on this machine with this check. The mass-merge was
not ready within its 25-minute limit.

### Setup

- Machine: Linux, 16 threads, 30 GiB of memory. Other work ran on it; the load average is given with each run.
- Repository: a throwaway clone of this one under `~/.cache`, with no remote. `main` at `e5494d1b`.
- Branches: the heads of 20 real pull requests that were open at about that time: #868, #934, #941, #955,
  #975, #976, #978, #980, #981, #982, #983, #985, #991, #992, #993, #994, #1000, #1002, #1005, #1009.
- App code: this branch after its first merge of `origin/main`, before pull request #1564. Command:

```
systemd-run --user --scope run-capped.sh new <this worktree> <clone> landing/trial-new check.sh <20 branches>
# which runs:
timeout --foreground -s INT -k 60 1500 bun scripts/land.ts <clone> <20 branches> --name landing/trial-new --check check.sh --no-setup
```

- The check (`check.sh`, run in the landing worktree, everything at `nice -n 19`):
  1. `bun install --frozen-lockfile`
  2. `bun run typecheck`
  3. the test files covering what differs from `main` (changed test files, and test files that import a changed
     file directly), 16 files to a run, one worker (`scripts/test.ts --parallel=1`), stopping at the first run
     that fails.

  All 20 branches together are covered by 526 of the repository's 795 test files.
- Memory is the peak of anonymous and shared memory of the run's own control group, sampled each second.

### The mass-merge

Load average 14.3 at the start, 4.2 at the end. Stopped by the limit after 1497.5 s. Peak memory 1.90 GB.

| Step | Time |
| --- | --- |
| Plan: conflicts and order | 1.5 s |
| Worktree through Timber | 0.6 s |
| Combine 20 branches | 15.0 s |
| Check the combination (typecheck fails, run twice) | 5.8 s |
| Check `main` alone (passes, no test files) | 3.0 s |
| Search: a combination that fails typecheck | 2.9 s |
| Search: a combination whose tests fail | 230.1 s |
| Search: a combination that passes (287 test files) | 496.9 s |
| Search: the deciding combination, asked for certain | 232.6 s |
| Search: the branch alone (passes, 14 test files) | 43.3 s |
| Combine again without it | 14.3 s |
| Check the combination (typecheck fails, run twice) | 5.5 s |
| Second search: two checks, the second cut off by the limit | 3.0 s and 441.1 s |

- **Planned conflicts:** 13 branches conflict with `main` itself, and one pair conflicts with each other.
- **Conflicts merged:** #934, #975, #985, and #994 landed in the first combination although they were predicted
  to conflict with `main`.
- **Refused by the merge (10):** #868, #941, #955, #976, #978, #980, #981, #983, #991 (a PNG), #992.
- **Set aside by the check (1):** #975, with the reason "passes alone, fails with #934". Found 17 min 14 s after
  the start. The failing test is `tests/phone-field-size-browser.test.ts`, which names a field in
  `screens/SelectionBar.tsx`, a file #975 changes. #975's own check did not include that test, as it imports none
  of #975's 14 files directly. So "passes alone" means only that its covering tests passed: #934 is what brought
  the test into the check. In the Git comparison #993 failed the same test alone, so a further set-aside was
  likely.
- **Still failing at the limit:** the other 9 branches together fail typecheck (`movesAsked` declared twice in
  `tests/phone-handlers.test.ts`), so at least one more branch had to be set aside.

### With a branch that breaks the check

This batch breaks the check by itself, so no breaking branch was added: the run above is the record. One
breaker was found and set aside (#975), and a second search was under way at the limit.

### What stands in the way

- One passing check of a partial combination took 497 s, of which 493 s were inside the test runs. The slow
  runs hold the phone browser and socket tests; the longest run of 16 files took 223 s.
- A search needs several such checks, one after another.
- The merge refused half of this batch, which the mass-merge cannot speed up or make up for.

No tests were left out to get nearer to the goal.

### Earlier run, before the change to the search

A run of the same 20 branches with the code before the change to the search was cut off when the computer
restarted, so it is not a clean comparison: `check.sh` was also edited while it ran, and the load differed. It
set #975 aside 31 min 43 s after its start and was still running at 48 minutes. It ran every failing check
twice.

### One after another with Git

`sequential.sh` takes the branches in number order, in a second throwaway clone with no remote. Each is rebased
onto `main` with Git, checked with the same `check.sh`, and merged when the check passes. A rebase that stops on a
conflict is given up. The check covers only what that branch changes.

```
systemd-run --user --scope timeout -s INT -k 60 1500 sequential.sh seq <second clone> check.sh <20 branches>
```

Load average 3.8 at the start. It finished within the limit: 764.9 s (12 min 45 s), peak memory 1.76 GB.

| Outcome | Branches | Check time |
| --- | --- | --- |
| Landed (5) | #982, #1000, #1002, #1005, #1009 | 4.5 s, 5.5 s, 33.4 s, 277.0 s, 77.5 s |
| Check failed (2) | #992, #993 (phone browser tests) | 285.1 s, 72.6 s |
| Rebase conflict (13) | #868, #934, #941, #955, #975, #976, #978, #980, #981, #983, #985, #991, #994 | none |

So one after another is over 10 minutes too, and lands 5. The mass-merge's first combination held 10 (#934,
#975, #982, #985, #993, #994, #1000, #1002, #1005, #1009), and 9 after #975 was set aside, but it was not ready
at its limit. The two results are not the same work: the mass-merge had not yet proved those 9 pass together.

A first try of this comparison was thrown away: the clone had no Git identity, so rebases stopped for that and
were counted as conflicts.

## Not tried

- A mass-merge that reaches ready with 20 branches, and opening its pull request.
- Whether the window stays usable during a real mass-merge: these runs used `scripts/land.ts`, not the app.
- macOS and Windows.

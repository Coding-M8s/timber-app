# The landing engine (issue 1537)

Run on Linux x64 (Fedora 44, 16 cores) with Bun 1.4.5, Git 2.56.1, and
Timber 0.5.10.

## Part 1: replaying past conflicts

`bun scripts/replay-landing.ts` on `main` at 8e634966, with plain `git merge`:

- 505 cases: 371 from groups of commits on `main`, 134 from pull requests
  before and after a rebase. 656 files.
- 0 right, 0 wrong, 505 refused. This is expected: a case is kept because Git
  conflicts in it. The goal (right at least 90%, wrong 0) is not met.
- Building took 71 s, and 108 s on a busy computer. From the cache the score
  took between 29 s and 78 s, depending on what else ran.

A pair of groups does not need to be next to each other: for each file, A is
the last group that touched it before B, so nothing between them changed it.
Pairs of neighbors alone would give about 94 cases.

Left out, by reason:

| Source | Reason | Count |
| --- | --- | --- |
| main | merges without a conflict | 2109 |
| main | the earlier change names no issue | 755 |
| main | B changed a line A added | 638 |
| main | A made or removed the file | 612 |
| main | a file is not text | 60 |
| main | B wrote where A only removed | 25 |
| main | B wrote inside A's replacement | 22 |
| main | the two diff algorithms disagree | 6 |
| main | merges without a conflict, though not to what landed | 1 |
| pull | not a rebase onto newer main | 303 |
| pull | the push also changed other files | 149 |
| pull | the landed text has words neither side has | 43 |
| pull | merges without a conflict | 37 |
| pull | merges without a conflict, and the push changed more | 37 |
| pull | the push also changed lines outside the conflict | 9 |
| pull | a file is not text | 2 |

GitHub lists 714 force pushes of merged pull requests, and still had both
commits of every one. The issue expected far fewer usable ones: its count of
239 in the 50 newest pull requests is `totalCount`, which counts events of
every type. Filtered, they are 22.

What to know when reading a score:

- CI passed on the landed commit of 402 cases, failed on 95, and did not run
  on 8. An exact result is right in all of them, with weaker evidence in the 95.
- 38 pairs merge cleanly to something other than what landed. Whether they
  fail typecheck together is only collected with `--check`.
- The merge under test runs in a process of its own with an empty folder. It
  gets a path and three texts, never a case id, a commit, or an answer. It is
  not a sandbox: a module written to cheat could read the cache.
- Without `--salt`, the output holds every case with its answer. Whoever tunes
  a merge should get only the output of a run with `--salt`.
- One landing can be both a main case and a pull case, and chance may hold
  out only one of the two.

Checks:

- `bun run test tests/replay-landing-*.test.ts`: 119 pass, 0 fail. Run 15 more
  times, five at once: no failure. One run while the code was still being
  written had one failure, which was not identified and did not come back.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- The page (5.4 MB) in headless Chrome at 360 and 1200 pixels, light and dark:
  nothing scrolls sideways.
- `--check` was tried on one case with the landed text (51 s) and on two of
  the 38 clean pairs (20 s).
- Not tried: a whole run with `--check`, macOS, Windows, the full suite.

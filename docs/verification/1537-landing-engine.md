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
  These times are from before the replay was made to use less memory (below).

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

- Before the change for memory, `bun run test tests/replay-landing-*.test.ts`:
  119 pass, 0 fail. Run 15 more
  times, five at once: no failure. One run while the code was still being
  written had one failure, which was not identified and did not come back.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- The page (5.4 MB) in headless Chrome at 360 and 1200 pixels, light and dark:
  nothing scrolls sideways.
- `--check` was tried on one case with the landed text (51 s) and on two of
  the 38 clean pairs (20 s).
- Not tried: a whole run with `--check`, macOS, Windows, the full suite.

### Memory

The first version held every text of every case at once: a rebuild was seen
above 5 GB, and a run from the cache at 1.7 GB. Now one case at a time is
built, written to the cache, and scored, and at most four Git processes work at
once, beside a few that stay open to read or write objects.

Highest use of `bun scripts/replay-landing.ts --main 8e634966` with plain
`git merge`, summed over the command and all its child processes, read from
`/proc` every 0.2 s:

| Run | Summed RSS | Summed PSS | Largest process | Time |
| --- | --- | --- | --- | --- |
| Rebuild and score, new cache | 1130 MB | 930 MB | 542 MB | 89 s |
| Score from the cache | 366 MB | 362 MB | 364 MB | 27 s |

`/usr/bin/time -v` gave 572524 kB and 414240 kB for the largest process. A
peak shorter than 0.2 s could be missed.

The cases and scores are the same as before:

- The same 505 cases in the same order, and every input and answer file is the
  same under `diff -r`, as are the CI states and the counts of what was left
  out.
- `report.json` and `index.html` are byte for byte the same, once "1 conflicts"
  is read as "1 conflict" in the old ones. They were made before that wording
  was fixed.
- 37 clean pairs from pull requests name another merged commit with the same
  tree. That commit holds the time it was made, so it differs in every build.

Checks: the six `tests/replay-landing-*.test.ts` files, 124 pass, 0 fail.
Not measured: a run with `--check`, which also runs typechecks and tests in a
checkout, and a run with another merge than plain `git merge`.

## Part 2: the engine, its contract, and the mock

Linux, run on 2026-12-29 with the installed Timber.

| Command | Result |
| --- | --- |
| `bun run test` with the 17 files that cover the change (below) | 580 pass, 1 skip, 0 fail, 54 s |
| `bun run typecheck` and `bun run typecheck:desktop` | no errors |
| `bun run check:fallow:quick` | no issues |
| `bunx --no-install fallow audit --base origin/main` | no failure; 10 complexity and 4 duplication warnings, without measured coverage |

The files: `tests/engine-contract/{bun,mock,phone,desktop}.test.ts`,
`tests/{engine-drift,desktop-requests,engine-events,event-hub,engine-core,store,shutdown}.test.ts`,
`tests/{mock-landing,landing-setup,landing-order,landing-run,landing-state,land-script}.test.ts`.
The four files `landing-order`, `landing-run`, `landing-state`, and
`land-script` were run three more times on a busy machine: 34 pass, 0 fail
each time.

The first push was refused by the pre-push hook: `bun run check:audit` found
four functions of `scripts/land.ts` with no measured coverage, as its tests ran
it only as a separate process. The tests now also call its `main` directly,
with two cases more: `bun run test tests/land-script.test.ts`, 5 pass, 0 fail,
14 s.

### A real landing

`bun scripts/land.ts <repository> one two clash1 clash2 fine --check '<command>'`
on a scratch repository with a bare remote and its own home folder. `clash1`
and `clash2` write the same line; `one` and `two` merge cleanly and fail the
check only together.

- The plan named `clash2 with clash1: c.txt` before anything was made.
- `clash2` was set aside with the file and the reason.
- The check failed twice on the combination, passed on main, and the search
  set `two` aside: it passes alone and fails once it lands with `one`.
- It ended with exit code 0 on a landing branch of three commits, whose check
  passed. Every original branch was at the commit it had before, and the
  remote still had only `main`.

### Not checked, and known limits

- Opening a real pull request: only the refusals before it and a stand-in for
  Timber's command were run.
- Quitting the real app during a landing. The main process starts the stop and
  does not wait for it; a landing found under way at the next start is shown
  as stopped, which is tested on the runner.
- Windows and macOS, the browser build, and the screen (issue 1538).
- Until there is a merge for it, every file Git cannot merge is refused.
- The plan leaves refs, index, files, and the names and content of objects as
  they were. Git still updates the time of an object file that a trial merge
  would have written again.
- The mock does not act out branches built on each other.

One miss: a shell glob that matched nothing left the file list of one `bun run
test` empty, which started the full suite. It was stopped after about three
minutes, and its results were not read.

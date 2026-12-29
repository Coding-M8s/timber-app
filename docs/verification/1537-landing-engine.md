# The landing engine (issue 1537)

Run on Linux x64 (Fedora 44, 16 cores) with Bun 1.4.5, Git 2.56.1, and
Timber 0.5.10.

## Part 1: replaying past conflicts

`bun scripts/replay-landing.ts` on `main` at 8e634966, with plain `git merge`:

- 475 cases: 347 from groups of commits on `main`, 128 from pull requests
  before and after a rebase. 621 files. It was 505 cases at first, then 499, and
  30 in all were left out by rules added later (below).
- 0 right, 0 wrong, 475 refused. This is expected: a case is kept because Git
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
| main | B changed a line A added | 631 |
| main | A made or removed the file | 612 |
| main | a file is not text | 60 |
| main | B wrote inside A's addition | 31 |
| main | B wrote where A only removed | 25 |
| main | B wrote inside A's replacement | 22 |
| main | the two diff algorithms disagree | 6 |
| main | theirs does not parse, though the other versions do | 1 |
| pull | not a rebase onto newer main | 305 |
| pull | the push also changed other files | 149 |
| pull | the landed text has words neither side has | 49 |
| pull | merges without a conflict | 37 |
| pull | merges without a conflict, and the push changed more | 37 |
| pull | the push also changed lines outside the conflict | 9 |
| pull | a file is not text | 2 |

GitHub lists 716 force pushes of merged pull requests, and still had both
commits of every one. The issue expected far fewer usable ones: its count of
239 in the 50 newest pull requests is `totalCount`, which counts events of
every type. Filtered, they are 22.

What to know when reading a score:

- CI passed on the landed commit of 378 cases, failed on 90, and did not run
  on 7. An exact result is right in all of them, with weaker evidence in the 90.
- 37 pairs merge cleanly to something other than what landed. Whether they
  fail typecheck together is only collected with `--check`.
- The merge under test runs in a process of its own with an empty folder. It
  gets a path and three texts, never a case id, a commit, or an answer. It is
  not a sandbox: a module written to cheat could read the cache.
- Without `--salt-file`, the output holds every case with its answer. Whoever
  tunes a merge should get only the output of a run with `--salt-file <path>`.
  The file holds the salt, and the end of its line does not count. There is no
  `--salt` any more, as it showed in the list of processes. Keep the file where
  the merge under test and its author do not look.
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

### What counts as equivalent, corrected after a first score

A first run of the merge from issue 1538 gave 45 wrong files in 38 open cases.
In 32 of those cases every wrong file had exactly the landed lines in another
order. **The scorer was changed after that score was seen**, so scores from
before and after cannot be compared. The merge was not read or run for this.
The rule is still the approved one: exactly the landed code, or the same after
ignoring only formatting and the order of independent additions to one list.

To count what each change moved, two texts that know nothing of that merge were
scored with the old and the new code, over the first 505 cases: Git's own
`merge-file --union`, ours first (655 files), and the landed text with each
neighboring pair of one side's and the other's added lines swapped (502 files).

| | Exact | Equivalent | Wrong, same lines | Wrong, other lines |
| --- | --- | --- | --- | --- |
| Union, before | 61 | 183 | 31 | 380 |
| Union, after | 61 | 195 | 22 | 377 |
| Swapped, before | 0 | 141 | 361 | 0 |
| Swapped, after | 0 | 180 | 322 | 0 |

41 files in 40 cases went from wrong to equivalent in one or both, and none the
other way. Every one was looked at: the script files line by line, the Markdown
files by where each moved entry starts and ends. No harmful one was found.

| Change | Files moved |
| --- | --- |
| A Markdown paragraph with the lists, code and tables after it is one item | 13 |
| TypeScript the parser cannot read is covered before parsing: `let a!: T`, `a is T` of an arrow function, a comment alone in JSX | 11 |
| An import, specifier, union member or property signature that replaced another counts as added, as its order means nothing | 8 |
| The change above, or: a removal elsewhere in a list no longer stops its additions from moving. Either is enough | 5 |
| A `const` whose value runs nothing and reads no member may move past what does not use it | 3 |
| Switch cases that end by leaving, with literal labels, may move | 1 |
| A second import from a module the file already imports counts as added | 0 |

The last moved none here, but it is what the import cases pull-320-9ef47a82c and
main-030066ca4-798470ad1 needed. Before the second change, 76 of the 386 landed script files could
not be read, so they could only be exact or wrong; now 8 cannot.

Stricter than before, though no file changed for it: a class may not pass one it
uses, nor a field one it reads; `a` and `"a"` are one key; both versions of an
item must be free to move; and what one side added together in Markdown stays
together. Statements that run something, spreads, computed keys, overloads,
`default` and cases that fall through, numbered lists, and CSS that can override
stay strict. Each looser rule has a pair in
`tests/replay-landing-compare.test.ts` that is now equal and pairs that must stay
wrong. Another test takes every equal pair and loses, doubles and changes each
line of it: always wrong, but for a doubled `;` alone on its line, which is an
empty statement and counts as formatting.

Still wrong on purpose, of the cases named in the request:
main-ee7c1aef8-e72302d70 and pull-540-4630a7aa9-19a260e88. One side added a `##`
section and the other a paragraph below the section before it. In the other order
that paragraph stands under another heading, which is not the order of one list.
In the union text of main-e45ce880f-46bfbd0f9 a `describe` stands outside the one
it landed in, so that is wrong too.

**Cases a person also edited** are now left out when the landed text has a word
more often than any merge could give it, and not only when a word is new. The
rule looks at the base, ours, theirs and the landed text. A merge can have what
is outside the conflicts with both sides' parts, or what the base has with all
that each side added. Six cases left, each a real edit made while rebasing, for
"the landed text has words neither side has": pull-68-2d30e38e8-f5dfd8a15,
pull-646-11bb20317-2f2a25362, pull-646-af3c62378-ea3d91b65,
pull-643-e4b2d607c-5555b3c0c, pull-699-510effcfb-93024e4bd and
pull-542-cdfcdff25-2d260c395. An edit that only removes or reorders known words
is still not noticed. The main cases are the same under `diff -r`. The cases have
a new cache folder (`-v2`), so the next run builds them again.

Checks: the six `tests/replay-landing-*.test.ts` files, 184 pass, 0 fail;
`bun run typecheck` and `bun run check:fallow:quick`, no issues. Not run:
`--check` over the results, so nothing equivalent has become right yet. One
comparison is slow, about 85 s (`docs/design.md` in pull-1172, as before).

### Cases nobody could have written, left out after a second score

**These rules came after a second score of the merge from issue 1538 was seen.**
They look only at how a case was built, never at a merge's answer, and the merge
was not read or run. They left out 24 cases in total, all from `main`:

| Rule | Pairs | Cases that were in the set |
| --- | --- | --- |
| B wrote inside A's addition | 31 | 23 |
| "Theirs" of a script does not parse, though base, ours and the landed file do | 1 | 1 |

Of the other 8 pairs of the first rule, 7 were left out before for another reason
(B also changed a line A added), and 1 merged cleanly.

"B without A" takes out the lines A added. When B wrote among them, B's lines
stayed behind on their own, as a lone `<SettingsGear />` between two functions in
main-c8c808827-0e0e12c65. The hunks alone decide it: the lines A added no longer
stand together in B's file.

A line B wrote directly above or below A's block does not count as inside. That
place is there without A too, so taking the block out leaves a file with one
reading, and two additions at one place are the very conflict the replay is for.
Where such a line needed A's block after all, the second rule finds it if the
file no longer parses. One that parses and makes no sense is still not noticed.

The first rule is strict where Git could draw A's block in two places, as over a
blank line that stands above and below it: in 2 of the 23 cases B's lines are at
the edge of the other drawing. They are left out too, as in doubt.

main-03fdbe0c0-3e75626ae, main-464d46a96-b6a6a5ec9 and main-f425e1ab4-b84d31381
went by the first rule, main-01889af98-a1df9e0d9 by the second. The pull requests'
cases are real commits; the second rule was applied to them alike and left out
none. The cases have a new cache folder (`-v3`).

**"Own headings"** is a mark on a wrong Markdown file, and changes no score. The
answer holds exactly the landed blocks, and each stands under the headings, of
all levels, that its own side gave it, while an added one landed under others. A
block is a paragraph with the lists and code after it. The mark is stricter than
that in two ways: the blocks must also be in their own side's order, and what one
side added in one piece must still be in one, so that nothing else can hide
behind it. The summary, `report.json` (`ownHeadings` in the totals, `mark` on the
file) and the page count the cases with nothing else wrong. Both
main-ee7c1aef8-e72302d70 and pull-540-4630a7aa9-19a260e88 get it when each side's
addition is put under its own heading.

Checks: the seven `tests/replay-landing-*.test.ts` files, 204 pass, 0 fail;
`bun run typecheck` and `bun run check:fallow:quick`, no issues. Highest summed
RSS: 1104 MB for a rebuild with plain `git merge` (117 s), and 847 MB for a run
from the cache with Git's union text for every file (393 s). That run marked no
file: a union puts both additions where they meet, under one heading.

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

The cases and scores were the same after that change as before it:

- The same 505 cases in the same order, and every input and answer file is the
  same under `diff -r`, as are the CI states and the counts of what was left
  out.
- `report.json` and `index.html` are byte for byte the same, once "1 conflicts"
  is read as "1 conflict" in the old ones. They were made before that wording
  was fixed.
- 37 clean pairs from pull requests name another merged commit with the same
  tree. That commit holds the time it was made, so it differs in every build.

Checks: the six `tests/replay-landing-*.test.ts` files, 124 pass, 0 fail.

Measured again after the change to what is equivalent, the second with a merge
that gives Git's union text for every file, so that all of them are compared and
shown:

| Run | Summed RSS | Summed PSS | Largest process | Time |
| --- | --- | --- | --- | --- |
| Rebuild and score, new cache | 1096 MB | 917 MB | 398 MB | 93 s |
| Score the union texts from the cache | 852 MB | 832 MB | 852 MB | 325 s |

The 2.2 GB seen while scoring did not come back here. Its cause was not looked
into: it was another merge, and perhaps the code from before the first change.
Not measured: a run with `--check`, which also runs typechecks and tests in a
checkout.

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

### After review round 1

Six findings, all fixed: a stacked branch that merged main undid later work on
main; its commit got the wrong author; a branch refused because of one set aside
later was never tried again; forgetting during Continue left a landing running;
the worktree was looked at before the wait on the remote; and assistants'
trailers were kept while people named in later commits were lost.

One more was found while fixing the third: the search left out a branch with
nothing to land, so one built on it could be checked without its change and
blamed.

- `bun run test tests/landing-run.test.ts tests/landing-state.test.ts
  tests/landing-order.test.ts tests/mock-landing.test.ts
  tests/land-script.test.ts`: 52 pass, 0 fail. The nine new tests fail on the
  engine from before (38 pass, 9 fail, without `land-script`).
- `bun run test tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts tests/landing-setup.test.ts
  tests/engine-drift.test.ts tests/shutdown.test.ts tests/engine-core.test.ts`:
  347 pass, 1 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: no issues.

A commit made in the landing worktree in the moment between the last look and
Timber's push would still be published: the app cannot hold the worktree still.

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

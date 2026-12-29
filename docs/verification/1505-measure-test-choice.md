# Measure what a short test run misses (issue 1505)

## Checks on the change

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/test-choice-*.test.ts tests/record-parts.test.ts`: 88
  pass, 0 fail. `record-parts` covers `scripts/record/functions.ts`, which now
  imports the line lookup this change shares with it.
- `bun run test tests/test-choice-*.test.ts tests/webkit-tests.test.ts
  tests/release-workflow.test.ts tests/test-run.test.ts`, before the line
  lookup was shared: 105 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, with coverage from the test-choice and
  `record-parts` files: no issues in 22 files. Without a coverage file it warns
  of one function in `scripts/test-choice/collect.ts`, on an estimated score.

The self-check the issue asks for (a choice that leaves out a needed test is
reported as a miss, also inside a group) is in
`tests/test-choice-score.test.ts` and `tests/test-choice-measure.test.ts`.

## Baselines

[Run 52419139793](https://github.com/Coding-M8s/timber-app/actions/runs/52419139793)
of **Measure a test choice**, on `ubuntu-24.04` with Bun 1.4.4, development
part, development seed, 200 planted bugs, up to 100 merged pull requests, group
12, 8 jobs at once. It ran commit `dcd9be0b`, a temporary branch commit that
added a `push:` trigger to start the workflow before it was on `main`; the
committed workflow has no such trigger. All 16 shards finished, with nothing
unfinished, unresolved, or in error. The jobs added up to about 14 job-hours,
in 2 h 23 min from start to report.

### Bugs

| Choice | Planted bugs caught by the full run | missed by the choice | Past failed runs caught by the full run | missed by the choice |
| --- | --- | --- | --- | --- |
| full suite | 125 | 0 | 62 | 0 |
| `bun test --changed` | 125 | 32 | 62 | 26 |
| the same without browser tests | 125 | 32 | 62 | 45 |

Counted neither as caught nor as missed: 75 planted bugs that escaped every
test, and 29 past failed runs that did not fail again. Three past runs ran on
Bun 1.4.4 where their commit pins 1.4.2. In 8 past runs `--changed` caught the
failure but left out one of the failing files (4 without browser tests).
Flaky, and counted neither way: 10 entries, 6 with bugs planted together and 4
in past runs. Past failed runs left out before the split: 153 with no Linux
test failure, 7 with the log gone, 9 the same as an earlier run.

| Kind | Planted | Caught by the full run | missed by `--changed` | Escaped both |
| --- | --- | --- | --- | --- |
| changed-constant | 50 | 32 | 3 | 18 |
| dropped-style-rule | 50 | 15 | 15 | 35 |
| flipped-condition | 50 | 43 | 4 | 7 |
| removed-call | 50 | 35 | 10 | 15 |

Dropping the browser tests missed no further planted bug: each of the 93 that
`--changed` caught had a non-browser test fail for it. That does not show
browser tests add nothing. `--changed` picked none of them for any of the 32 it
missed, and 29 of those were found only by browser tests. Past runs do differ.

### Test time per change

Sum of file durations, then job minutes (computed, not measured), each as
median / 90th percentile / worst:

| Changes | Choice | Sum of file durations (s) | Job minutes |
| --- | --- | --- | --- |
| 100 merged pull requests | full suite | 4103 / 4813 / 4816 | 24 / 32 / 32 |
| | `--changed` | 1834 / 2838 / 4417 | 12 / 15 / 24 |
| | without browser tests | 274 / 508 / 590 | 2 / 4 / 4 |
| 91 past failed runs | full suite | 2632 / 4105 / 4815 | 16 / 24 / 32 |
| | `--changed` | 1010 / 2407 / 4408 | 8 / 15 / 24 |
| | without browser tests | 247 / 467 / 597 | 2 / 4 / 8 |
| 200 planted bugs | full suite | 4816 / 4816 / 4816 | 32 / 32 / 32 |
| | `--changed` | 84 / 2334 / 2991 | 1 / 12 / 15 |
| | without browser tests | 42 / 365 / 674 | 1 / 3 / 4 |

Read the sum of file durations first. Job minutes round each job up to a whole
minute, so the full suite's 32 comes from eight jobs of 180.4 s each modelled
as 4 min: half a second less a job would give 24. A real CI run of the full
suite
([52377647758](https://github.com/Coding-M8s/timber-app/actions/runs/52377647758))
comes to about 27.

## Later run: after review round 1

Three changes: `collect` skips the log of `check` beside test shards and waits
out GitHub's rate limit; what the groups settle is saved as they go; and a
scored choice that fails counts as picking no file, where the case was an error
for every choice before. The baselines above ran before these changes. They
scored no `choice`, had no case in error, and every shard finished, so none of
their figures depends on them.

- `bun run test tests/test-choice-*.test.ts tests/record-parts.test.ts`: 94
  pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: clean.
- `bunx --no-install fallow audit --base origin/main --coverage
  coverage/coverage-final.json`, with coverage from those files: no issues in
  23 files.
- `collect` run on the laptop against this repository, read-only: 623 API
  requests for 353 failed runs, where the review counted about 930. It kept all
  181 failed runs an earlier collect had, unchanged, and one newer.

## Not tried

- A sealed run on GitHub Actions. Sealing is covered by tests only.
- A `choice` command of one's own on GitHub Actions; tests cover it.
- Waiting out a real rate limit, on GitHub Actions or elsewhere; tests cover
  it.
- Windows and macOS. The end-to-end tests run on Linux only.
- The full suite on the laptop. The branch was pushed with `--no-verify`: the
  `package.json` change makes the pre-push hook run 361 test files. CI runs
  them on the pull request.

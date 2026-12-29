# A 2 minute quick run of the tests most likely to fail (issue 1542)

`bun run test:change --quick` ([docs/test-change.md](../test-change.md#quick-run)).

Run on Linux x64 with Bun 1.4.5.

## What was really run

- `bun run test tests/test-change*.test.ts tests/test-reuse*.test.ts`: 223 pass,
  0 fail, 6 files.
- `bun run test tests/test-change*.test.ts tests/test-reuse*.test.ts tests/test-choice-*.test.ts`:
  288 pass, 0 fail, 11 files.
- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main`: no issues.
- `bun run test:change --quick` on this branch before review round 1, with the
  map of `8e634966a`
  (older than the branch's base, so it also took what `main` changed since): 351
  of 658 picked files, 119.3 s of usual test time. 6033 pass, 31 skip, 0 fail,
  in 112 s of wall time. It left out 307 files, 4623.3 s, and said so before the
  run and as its last line.

## Share caught: a replay of recorded results

No test was run for these figures. The failing test files are those
[run 52454370492](https://github.com/Coding-M8s/timber-app/actions/runs/52454370492)
recorded on GitHub Actions for its development cases. A throwaway script rebuilt
each case it caught, in a clone outside the worktree: the planted bug in
`29f4e10f3`, or the past run's merge. There it ran the real command twice, with
the run's recorded map and `--as-recorded`:

```bash
bun scripts/test-change.ts --paths --as-recorded --base <base> --map <map>
bun scripts/test-change.ts --paths --as-recorded --base <base> --map <map> --quick
```

A case counts as caught when a recorded failing file is in the second list.
Only the choosing ran, on the laptop.

The past runs were then chosen for again with a second script. Many of their
commits had a stale `tests/timings.json`, so that 51 of the 62 summed times were
not the run's recorded ones: a file without a time counts as the median, and
slow browser tests looked quick. The second script keeps the picks and their
tiers, takes a missing time from `29f4e10f3`'s timings as the recorded run did,
and sorts and cuts by those. The "quickest test that loads it" picks stay as the
old times chose them.

| | Planted bugs | Past failed runs | Past runs, missing times as the median |
| --- | --- | --- | --- |
| Caught by the full run | 123 | 62 | 62 |
| Failing file in the whole picked list | 123 | 62 | 62 |
| Failing file in the quick run | 115 (93.5%) | 33 (53.2%) | 44 (71.0%) |
| Median quick run | 16 files, 105 s | 163 files, 119 s | 232.5 files, 119 s as counted |
| Quick runs past 120 s | 0 | 7 (up to 269 s) | 1 (183 s as counted) |
| Caught only by a changed test | 0 | 4 | 4 |

- Check of the rebuilds: the number of picked files equals the run's recorded
  number in all 185 cases, and their summed time in all 123 planted bugs and,
  with times filled in, all 62 past runs.
- The 115 planted bugs are what the issue's estimate found. 121 have a failing
  file within 5 minutes of the list, also as estimated.
- Missed planted bugs: 5 dropped style rules, 2 changed constants, 1 removed
  call. All 8 fail only browser tests.
- Missed past runs: 29. 24 involve a browser test; the others are
  `tests/timings.test.ts` three times, `tests/theme.test.ts`, and
  `tests/no-agent-credentials.test.ts`.

The limits of the figures are in
[docs/test-change.md](../test-change.md#what-it-catches).

Not tried: macOS, Windows, the full suite (CI runs it), and a real run of the
quick set for any planted bug or past failure.

## Review round 1

A test that differs from the map's commit and that the branch did not change now
takes the turn it would have unchanged, and the last one where nothing else
picks it. A test the branch changed that was not picked runs too. The replay
above was not run again: in each of its cases the changed tests are the branch's
own, so the cut is the same.

- `bun run test tests/test-change*.test.ts tests/test-reuse*.test.ts tests/test-choice-*.test.ts`:
  292 pass, 0 fail, 11 files.
- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run test:change --quick` on this branch, map of `8e634966a`: 351 of 660
  picked files, 119.3 s of usual test time. 6034 pass, 31 skip, 0 fail, 110 s of
  wall time. It left out 309 files, 4623.6 s.

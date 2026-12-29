# The release's tests in shards (pull request 1547)

Run on 2026-12-29, on GitHub's runners.

## Before

Release run 52622200751, for `v0.1.0`: `bun run test` ran 1179 files in the
Linux build job. The first attempt took 947.54 s and failed on one browser
test that timed out; the second took 1276.92 s and passed. The build began
only after that.

## After

The test jobs run on a tag only. To try them without one, a temporary commit
(a39dc951, removed again) took away that condition on the pull request.
Release run 52629284310:

- Every job passed, in 4 minutes 52 seconds from start to end.
- `test-linux`: 1192 files over the eight shards, 18173 tests, 42 skipped, as
  many as in the one job before. The slowest shard's job took 4 minutes
  45 seconds.
- `test-windows`: 1192 files over the two shards. The slower job took
  2 minutes 43 seconds.
- `git ls-files` lists 1192 test files, so no shard left one out.

`bun run test tests/release-workflow.test.ts`: 24 pass, 0 fail.
`bun run typecheck` and `bun run check:fallow:quick`: no errors.

## Not tried

A tag with the new workflow, so the release job after the shards has not run.
It was skipped in the trial, as on every pull request.

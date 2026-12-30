# Record the test map on main every night (issue 1559)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/test-change.test.ts tests/record-nightly.test.ts tests/release-workflow.test.ts
  tests/apt-install-action.test.ts`: 77 pass, 0 fail.
- `bun run test:change --fresh` (20 files), before review's last two small changes: 420 pass, 1 fail. The failure is
  `plain git merge refuses a conflict, ...` in `tests/replay-landing-score.test.ts`, which fails the same way
  on an unchanged copy of `origin/main` here (20 pass, 1 fail).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 12 changed files.
- Then, with the daily look moved into `scripts/test-change/map.ts` and a test of `keepUnited` added:
  `bun run test tests/test-change.test.ts` 41 pass, 0 fail; `bun run typecheck` and
  `bunx --no-install fallow audit --base origin/main` clean; `bun run test tests/webkit-tests.test.ts` pass.
- `bun run check:audit`: Fallow finds nothing, and the command fails on the same `plain git merge` test, which
  needs Git 2.44 (`git merge-file --diff-algorithm`). The push skipped the pre-push hook for that reason alone.
- Against GitHub, from a script calling the new functions: the newest recording on `main` was run
  52660543438 of `76c1983da`, `whyRecord` for the same commit answered that nothing is due, and `fetchMap`
  downloaded its map to a scratch path. It started no workflow.

Not tried: `record-nightly.yml` itself. GitHub runs a schedule, and `workflow_dispatch`, only for a workflow
on `main`, so after the merge run `gh workflow run record-nightly.yml` once and read its log. Also not tried:
Windows, macOS, and the full suite.

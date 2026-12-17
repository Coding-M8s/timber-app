# On a pull request, the release builds only build (issue 973)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/release-workflow.test.ts`: 18 pass, 0 fail.
- The same file with the tag condition taken off `bun run typecheck:desktop`
  in `build-linux`: the new test fails, 17 pass, 1 fail. Condition put back.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 4 changed files.
- Not tried: a tag. Pushing one makes a draft release. The skipped steps use
  the same condition as the tag check, which already runs on a tag and skips
  on a pull request.
- Not tried: the full suite.

## The pull request's Release run

Release run 49938042245 on commit 36e49323, the first push of pull request
974 (`gh run view 49938042245 --json jobs`):

- `build-linux`: success in 1 min 14 s (00:06:18 to 00:07:32 UTC), down from
  about 10.8 min on average over the last 7 passing runs before this change.
  Install, Install Timber, the build, the update-file check, and the upload
  succeeded; the tag check, `bun run typecheck`, `bun run typecheck:desktop`,
  and `bun run test` were skipped.
- `build-windows`: success in 1 min 28 s. Install, the build, the update-file
  check, and the upload succeeded; the tag check, `bun run typecheck`, and
  `bun run test` were skipped.
- `release`: skipped, as on every pull request.

Amending this record re-runs the workflow on the new commit; the times above
are from the run named here.

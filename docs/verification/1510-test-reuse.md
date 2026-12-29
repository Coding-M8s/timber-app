# Reusing a result another worktree has (issue 1510)

## The key

A result's key holds every file of the working tree, ignored files too. The
question of a narrower key, holding only what a test's record names, was put to
the person through the app, who answered "make it not miss it". A record was
made at the map's commit, and changed code may read what it does not name. So
results are shared only between worktrees with identical files: two branches
with different edits share nothing, and neither do two runs with any edit
between them.

## Local checks

Linux x64, Bun 1.4.5.

- `bun run typecheck`: no errors.
- `bun run test tests/desktop-app-support.test.ts tests/desktop-restart.test.ts
  tests/fetch-chrome.test.ts tests/record-parts.test.ts tests/record.test.ts
  tests/test-change-code.test.ts tests/test-change-styles.test.ts
  tests/test-change-pick.test.ts tests/test-change.test.ts
  tests/test-reuse-key.test.ts tests/test-reuse.test.ts tests/test-run.test.ts`:
  278 pass, 2 skip, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no findings but two
  `weakened-tests` warnings for `test.skip`, which is text in a fixture that
  `tests/test-reuse.test.ts` writes.
- Making the keys of the 1167 records that have one, of a map of 1175: 1.1 s in
  a fresh worktree, 2.7 s in a checkout with build output.

## Two worktrees

[Run 52564439235](https://github.com/Coding-M8s/timber-app/actions/runs/52564439235),
on GitHub Actions (ubuntu-24.04, Bun 1.4.4), with a map recorded by
[run 52556667332](https://github.com/Coding-M8s/timber-app/actions/runs/52556667332).
A temporary workflow, since removed, made a second worktree with `timber new`,
put the same one-line edit of `src/shared/timber-config.ts` in both, and ran
`bun run test:change --map <map>`. It chose 69 of 1177 test files.

| Run | Wall time | Files run | Results taken |
| --- | --- | --- | --- |
| First worktree | 265 s | 69 | 0 |
| Second worktree | 58 s | 10 | 59 |
| Second worktree, `--fresh` | 254 s | 69 | 0 |
| Second worktree, after another edit (`--list`) | 3 s | 0 | 0 |

- Every run passed. The first kept 63 results.
- The 10 files run in the second worktree are 4 run anyway to check their kept
  result, and 6 whose records are unknown.
- Reuse saved 207 s of 265 s, about 3 job minutes.

### The 2 minute goal

It is judged with no reuse, by the `--fresh` run and by
[the figures of issue 1509](1509-test-change.md#time), where the median past
change needs 21 job minutes. **It is not reached, and reuse does not change
that:** reuse helps only where the same files were tested before.

## Not tried

- Two agent sessions on one laptop reusing each other's results, through a
  whole `bun run test:change` run. Two Codex sessions were compared on the
  machine part of the key alone (see "After review round 1"). Two Claude Code
  sessions were not compared.
- An environment variable that names another worktree's folder stops reuse
  between the two. It did in the first measurement, through the workflow's own
  variables.
- macOS, Windows (where every test runs, so nothing is reused), WebKit (where
  reuse is off), and the desktop build.

## After the first CI run

`test-windows` failed in `takes writes from several processes at once`: two of
the four writers ended with an error. Windows refuses a rename onto a file that
another process is renaming onto. `writeResult` now keeps what is there under
the same key and removes its own temporary file.

- `bun run test tests/test-reuse.test.ts tests/test-reuse-key.test.ts`
  (Linux): 78 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- Every other check of that run passed: the eight Linux test shards, WebKit,
  Fallow, the build, the desktop test, and the record of all test files.

## After review round 1

The review found that two Codex sessions never share a result: Codex puts a
`codex-arg0*` folder with a new name per session on `PATH`, and sets variables
of its own session.

Observed with Codex 0.179.0 on Linux, each session started by `codex exec`
with an otherwise empty environment:

- The folder is `~/.codex/tmp/arg0-linux/codex-arg0XXXXXX` here, not
  `tmp/arg0/` as in the review. The key takes both for what they hold.
- Between two sessions, only `CODEX_SESSION_ID`, `CODEX_THREAD_ID`,
  `CODEX_TOOL_CALL_ID`, and `PATH` differed. The three variables are now left
  out of the key. `CODEX_TOOL_CALL_ID` also changes with each tool call.
- After the fix, `machineState` of this worktree hashed the same in two Codex
  sessions.
- It took about 2.1 to 2.3 s in a Codex session and 0.5 to 1.0 s without the
  folder: the folder's links lead to the Codex binary, which is hashed.

Checks:

- `bun run test tests/test-reuse.test.ts tests/test-reuse-key.test.ts
  tests/record-parts.test.ts tests/test-change.test.ts
  tests/fetch-chrome.test.ts`: 137 pass, 0 fail. The three new or extended
  tests failed before the fix.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: the same two
  `weakened-tests` warnings for `test.skip` text in a fixture.

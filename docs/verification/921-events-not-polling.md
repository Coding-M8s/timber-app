# Events instead of polling (issue 921)

Run on Linux x64 (Fedora 44, AMD Ryzen 7 7840U) with Bun 1.4.5 and Git 2.56.1.

## Tests

One worker each (`--parallel=1`):

- `bun run test tests/worktree-edits.test.ts tests/refresh-policy.test.ts
  tests/local-file-system.test.ts tests/slack-socket.test.ts
  tests/desktop-requests.test.ts`: 142 pass, 0 fail.
- `bun run test tests/bots-panel.test.tsx tests/mock-slack.test.ts
  tests/slack-format.test.ts`: 46 pass, 0 fail.
- After the fixes from the review, `bun run test tests/worktree-edits.test.ts
  tests/refresh-policy.test.ts tests/folder-walk.test.ts`: 94 pass, 0 fail.
  With `refresh-policy.ts` and `worktree-edits.ts` as they were before those
  fixes, the 5 new tests for them fail.
- After the last fix (a changed index lists the folders again),
  `bun run test tests/worktree-edits.test.ts`: 61 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes the gate. It
  warns that `attend` in `refresh-policy.ts`, already above the limit, went
  from 13 to 14.

## CPU while idle

`bun run build` of main (3159072f) and of this branch, each started on a
private headless Weston with its own home and settings. One repository (a
clone of this one on tmpfs) with six linked worktrees, the window visible, no
agents and no terminals. 90 seconds to settle, then 300 seconds measured: the
CPU of the app's processes and of the Git runs they finished, from `/proc`,
and the Git runs from `GIT_TRACE`.

| | CPU in 300 s | Of one core | `git status` runs | `git rev-parse` runs |
| --- | --- | --- | --- | --- |
| Before | 23.65 s | 7.88% | 63 | 68 |
| After | 7.02 s | 2.34% | 10 | 15 |
| After, with the review's fixes | 4.43 s | 1.48% | 10 | 15 |

The two runs after made the same Git runs, so the difference between them is
the machine's other load, not the fixes. The counts are the steadier number.
The last fix came after the third run. It acts only when the index changes,
which did not happen while idle.

## Not tried

- macOS, Windows, WSL, network folders: there the 4 second check stays.
- `tests/bots-browser.test.ts` passed before the rebase onto 3159072f and was
  not run after it. Left to CI, with the phone browser tests that build the
  refresh policy.
- A real Slack workspace: the sockets in the tests are fakes.
- The full suite.

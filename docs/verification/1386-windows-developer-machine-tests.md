# Tests that fail on a Windows developer machine (issue 1386)

Run on Windows 11 Home 10.0.26300 x64 (a normal account, no Developer Mode)
with Bun 1.4.5, Git 2.50.1.windows.1, and the installed Timber 0.5.9. The
machine was busy with other programs, at about 90 to 100 percent CPU.

## Before, on origin/main (50419878)

- `bun run test tests/engine-contract/bun.test.ts`: 110 pass, 41 skip, 6 fail.
- `bun run test` with `worktree-subfolder`, `agent-conversations`,
  `agent-conversations-split`, `agent-worktrees-read`, `cli-first-setup`,
  `agent-skill`, `phone-uploads`, and `backups`, beside the run above: 124
  pass, 25 skip, 13 fail. Three of the 13, in `agent-conversations`, are not
  in the issue: a search's 150 ms budget ran out on the busy machine. Alone,
  that file failed only its two link cases, three times of three.

Why CI passes, from the log of its Windows job (run 52205693539): the cases
with the installed Timber are skipped there, since it has none, and the link
cases are not skipped and pass, so that account may make symbolic links.

## What each was

- App bug: `readBase` answered where a branch is checked out with Git's
  forward slashes. Fixed in `src/bun/base-refs.ts`, tested in
  `tests/base-refs.test.ts`.
- App bug: `~/` in a Config folder gave a path with both kinds of slash, so a
  row set to `~/.claude` was not seen as the default folder and Timber's skill
  ran for it twice. Fixed in `expandConfigFolder`, tested in
  `tests/agent-row-pick.test.tsx` and `tests/agent-skill.test.ts`.
- Test setup: backup storage made by hand had no private access list; `/bin/sh`
  is not on Windows; the setup scripts' `pwd` prints `/tmp/...`; links to
  folders are now junctions, which need no rights, so none is skipped.
- Skipped on Windows for the main process's engine: a session asking to add a
  task (issue 1343). No session gets a crew folder there.
- Time limits: `tests/done.test.ts` starts a stand-in 130 times in one case,
  at 0.35 seconds or more each here, over its 60 seconds on origin/main's code
  too. It took 133 seconds with the machine at its busiest.

## After

- The new tests failed before the fixes and pass after.
- `tests/engine-contract/bun.test.ts`, in four parts with `-t`: 115 pass, 0
  fail. Its dispatch and questions suites again after the last edit: 26 pass.
- The files above without `agent-conversations-split`, with `base-refs` and
  `agent-row-pick`, beside those parts: 156 pass, 38 skip, 0 fail.
- `tests/engine-contract/mock.test.ts` and `desktop.test.ts`: 105 pass, 1
  skip, 0 fail.
- `tests/done.test.ts` in three parts: 38 pass, 1 skip, 1 fail. The failure
  is `timber ls` going over the app's 10 seconds on the busy machine, in a
  case that passed in the two runs before.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.

- The first `git push`, with the pre-push hook: refused. `check:audit` had
  10079 pass, 1289 skip, 2 fail in 889 seconds, and no Fallow finding. Both
  failures were cases over their 60 seconds, one in `tests/done.test.ts` and
  one in the contract's dispatch suite. Each passes when run again with fewer
  files beside it, so both got a longer limit on Windows.
- The second `git push`, with those limits: the hook passed. `check:audit` had
  10094 pass, 1289 skip, 0 fail in 858 seconds, and no Fallow finding.

## Not covered

- `tests/phone-live-browser.test.ts` and `tests/phone-page-browser.test.ts`
  each fail "Chrome is found" here: the tests look for Chrome on the PATH only,
  and its Windows installer does not put it there. The pre-push hook leaves
  browser tests out.
- Not tried: Linux, macOS, and the full suite, which CI runs.

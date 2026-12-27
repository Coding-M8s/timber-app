# Done ends a worktree's sessions before Timber removes it (issue 1367)

Run on Windows 11 Home 10.0.26300 x64 with Bun 1.4.5 and Git 2.50.1.windows.1.
The tests that need the real Timber used Timber 0.5.9 (the one `realTimber` in
`tests/support/timber.ts` finds on this machine); the development build below
bundles Timber 0.5.7.

## The bug, reproduced by the new test

`tests/done-sessions.test.ts` opens a real ConPTY with cmd.exe in a new linked
worktree of a temporary repository, runs `ping -n 600 127.0.0.1` in it, and runs
Done with the installed Timber. With `endSessions` taken out of its `createDone`
for one run (the code before this change), the test failed as the issue says:

```
"outcome": "failed", "ran": true,
"diagnostic": "Could not complete worktree removal at ...\sample-worktrees\busy 1: Git refused or failed to remove it. The worktree path still exists. Git no longer lists the worktree. Local branch feat/busy-1 remains at c37baca.... Inspect Git worktrees and refs before retrying."
```

With the change in place:

- `bun run test tests/done-sessions.test.ts`: 2 pass, 0 fail. The worktree's
  folder and branch are gone, its session ended, and a session in another
  worktree still runs. A request with no approved preview ends nothing.
- `bun test tests/done-sessions.test.ts`, run 10 times in a row: 2 pass, 0 fail
  each time. No delay between a shell's exit and the folder becoming deletable
  was seen.

## Tests, type check, and Fallow

- `bun run test tests/done.test.ts tests/done-sessions.test.ts tests/worktree-sessions.test.ts tests/done-background.test.tsx tests/clean-up-merged.test.tsx tests/sessions.test.tsx tests/store.test.ts tests/store-phone-removals.test.ts tests/phone-removal.test.ts tests/phone-done-discard.test.tsx tests/phone-clean-up.test.tsx tests/engine-drift.test.ts tests/done-review.test.tsx tests/clean-up-merged-group.test.tsx tests/picked-worktrees.test.tsx`:
  438 pass, 23 skip, 0 fail across 15 files. Among the skips is the phone's
  Done on real repositories in `tests/phone-removal.test.ts`, which skips on
  Windows; the other skips were not looked at one by one.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit code 0.

## After rebasing onto origin/main (59c00996)

The refusal for a session that did not end was reworded ("End what still runs
there, then remove the worktree again"), since a session whose close timed out
has already left the app's list, and the `applyDone` comment in
`src/shared/engine.ts` now says that sessions end first. Then:

- `bun run typecheck`: no errors.
- The same `bun run test` command with the same 15 files: 440 pass, 23 skip,
  0 fail across 15 files.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit code 0.

## The pre-push hook on this machine

`git push` ran the hook's `bun run check:audit`: 6698 pass, 8 fail, so the push
was refused. Six of the failures are in `tests/engine-contract/bun.test.ts`
(readBase answers a path with forward slashes, readBackups, deleteBackup, a
session asking to add a task, and the saved agents of Dispatch). They fail the
same way on origin/main (59c00996) on this machine: `bun test
tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts` in a
clean checkout of that commit gave 102 pass, 6 fail, the same six. The other
two passed when run again alone:

- "nothing that Timber printed is written to a log" in `tests/done.test.ts`
  timed out at its 20 seconds while the hook ran several hundred files; it runs
  the real Timber five times. It passes in the runs above.
- "a session started after the preview does not stop its removal, and a
  preview that expired while others ran fails only its own row" in
  `tests/clean-up-merged.test.tsx`: its previews expire after 150 ms while each
  removal takes 100 ms, so a loaded machine can let the first one expire too.
  The mock now reads a preview again only when the worktree has a session to
  end, which leaves this test's removals as fast as before. `bun test
  tests/clean-up-merged.test.tsx -t "a session started after the preview"`,
  5 times: 1 pass, 0 fail each time; `bun test tests/clean-up-merged.test.tsx
  tests/done-background.test.tsx`: 54 pass, 0 fail.

## By hand, in a development build

Built from this branch with `APP_IDENTIFIER` in `src/shared/app-info.ts`
changed for the run only to `com.codingm8s.timber-app-wintest-1367` (put back
before the commit), so the installed app's settings and data were not touched:

```
bun scripts/fetch-timber.ts && bunx --no-install electrobun prepare && bunx --no-install vite build && bun run build:phone && bun run build:host && bunx --no-install electrobun build --env=dev
```

It finished with "electrobun build complete". `build/dev-win-x64/Timber-dev/bin/launcher.exe`
was started with every `TIMBER_*` and `ELECTROBUN_*` variable removed, no
`timber-app` folder on the Path, `APPDATA` and `XDG_CONFIG_HOME` in a private
scratch folder whose settings list one throwaway repository, and
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9347`. All input
went through that debugging port (clicks, typed text, and screenshots), not a
person at the keyboard.

1. A linked worktree `feat/locked` was made with `git worktree add`, selected,
   and Open terminal started Windows PowerShell 5.1 in its folder. `ping -n 600
   127.0.0.1` was typed and ran. The process table showed powershell.exe
   (child of the build's bun.exe) and PING.EXE under it.
2. More, Done... opened the Done dialog. It said: "A session is running in this
   worktree. Remove ends it and everything running in it first, and it stays
   ended if the removal then fails."
3. Remove. The toast said "Removed feat/locked", the row left the sidebar, and
   `git worktree list` listed only the primary checkout, `git branch --list`
   only `main`, and the folder `demo-worktrees\feat-locked` no longer existed.
   Neither the powershell.exe nor the PING.EXE process was still running.

The test app was then stopped by its process id, with its child processes.

## Not tried

- macOS and Linux. The new real-terminal test is written for both (sh and
  `sleep 600`), but ran only on Windows here. CI's Windows job has no Timber,
  so it skips that test there.
- Clean up merged by hand: it needs pull requests merged on GitHub. It goes
  through the same `applyDone`, and `tests/clean-up-merged.test.tsx` covers it
  with the mock engine.
- A phone's Done by hand, and a kept session (one that runs in the session
  host). Both reach the same `apply` in `src/bun/done.ts`, which closes a kept
  session through `terminals.close` as the quit and the arena pick do.
- A session that does not end: only with stand-ins
  (`tests/worktree-sessions.test.ts`, `tests/done.test.ts`).
- The full test suite.

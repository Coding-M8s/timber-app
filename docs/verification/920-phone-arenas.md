# A phone follows an arena, compares its attempts, and keeps one (issue 920)

Run on Linux x64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, Google Chrome 157.0.8103.78, and Timber 0.5.2,
after the rebase onto `main`:

- `bun run test tests/phone-arena-browser.test.ts tests/phone-arenas-real.test.ts tests/phone-demo-engine.test.ts tests/phone-bridge.test.ts tests/arena-dashboard.test.tsx --parallel=1`:
  186 pass, 2 fail. Both failures were counts of the demo's agents, which the
  sample arena adds to. With the counts updated,
  `bun run test tests/phone-demo-engine.test.ts --parallel=1`: 18 pass, 0 fail.
- `bun run test tests/phone-screens-browser.test.ts --parallel=1`: 17 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-phone-browser.test.ts --parallel=1`:
  1 pass. It took `tests/screens/phone-workspace.png` again, which now shows the
  sample arena's header and attempts.

After the review's fixes:

- `bun run test tests/phone-arena-browser.test.ts tests/phone-arenas-real.test.ts tests/phone-arena-screens.test.tsx tests/phone-workspace-reads.test.ts tests/arenas.test.ts --parallel=1`:
  88 pass, 1 fail, none skipped. The failure was in a new test, which did not
  let the pull request reads it held answer. With that fixed,
  `bun run test tests/phone-workspace-reads.test.ts --parallel=1`: 35 pass, 0 fail.
- `bunx --no-install fallow audit --base origin/main` then failed on functions this
  change made too complex, so they were split, with no change to what they do.
  After that: exit 0, with warnings. `baseOf` in `src/bun/file-changes.ts` is a
  little more complex than before.
- `bun run test tests/phone-arena-browser.test.ts tests/phone-arena-screens.test.tsx tests/phone-arena-compare.test.ts tests/phone-demo-engine.test.ts tests/working-agents.test.tsx --parallel=1`,
  after the split: 83 pass, 0 fail.
- `bun run test tests/phone-diff-screens.test.tsx --parallel=1`: 4 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
  `bun run typecheck:desktop`, before the split: no errors.

CI's first run on the pull request then failed four test files this change had
not updated: the phone's allowlist, the WebKit list, the list of the phone's text
fields, and the demo's worktree count. After the fix:

- `bun run test tests/phone-field-size-browser.test.ts tests/webkit-tests.test.ts tests/phone-protocol.test.ts --parallel=1`: 18 pass, 0 fail.
- `bun run test tests/phone-commit-browser.test.ts --parallel=1`: 5 pass, 0 fail.
- `bun run typecheck`: no errors.

CI's second run passed every test shard. Its Fallow audit, which uses measured
coverage, failed on functions that only the browser tests reached. Their
decisions are now plain functions with unit tests:

- `bun run test tests/phone-arena-screens.test.tsx tests/phone-arena-compare.test.ts tests/phone-arena-browser.test.ts --parallel=1`: 54 pass, 0 fail.
- `bun run test tests/phone-field-size-browser.test.ts --parallel=1`: 11 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main` (estimated coverage): exit 0.

The third run's audit still refused `deeperScreen` in `src/phone/App.tsx`, so
its two arena screens moved into a function of their own:
`bun run test tests/phone-arena-browser.test.ts --parallel=1`: 8 pass, 0 fail.

After the rebase onto `main` with issues 817, 823, 855, 911, 912, 913, 914, 916,
918, and 919, each command with `--parallel=1`:

- `bun run test tests/phone-arena-moves.test.tsx tests/phone-arena-screens.test.tsx tests/phone-moves.test.ts tests/phone-move-drag.test.ts tests/phone-move-rows.test.tsx`:
  91 pass, 5 fail. The failures were in the new `tests/phone-arena-moves.test.tsx`,
  whose sample attempts were primary worktrees, which are never attempts. With the
  sample fixed, that file: 6 pass, 0 fail.
- `bun run test tests/phone-demo-engine.test.ts tests/phone-handlers.test.ts tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/desktop-requests.test.ts`: 226 pass, 0 fail.
- `bun run test tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx tests/phone-rows.test.tsx tests/phone-color-sheet.test.tsx tests/phone-appearance.test.ts`: 93 pass, 0 fail.
- `bun run test tests/phone-arenas-real.test.ts tests/arenas.test.ts tests/window-pick.test.ts tests/file-changes-attempt-base.test.ts tests/session-layout.test.ts`: 184 pass, 0 fail.
- `bun run test tests/arena-dashboard.test.tsx tests/arenas-view.test.tsx tests/mock-sleeping-agents.test.ts tests/phone-arena-compare.test.ts tests/phone-arena-params.test.ts`: 108 pass, 0 fail.
- `bun run test tests/phone-workspace-reads.test.ts tests/working-agents.test.tsx tests/webkit-tests.test.ts tests/arena-sessions.test.ts tests/phone-arena-browser.test.ts`: 95 pass, 0 fail.
- `bun run test tests/phone-arena-browser.test.ts`, two more times for its new case
  (a press and hold on an attempt): 10 pass, 0 fail, each time.
- One file at a time: `tests/phone-colors-browser.test.ts` 18 pass,
  `tests/phone-screens-browser.test.ts` 17, `tests/phone-commit-browser.test.ts` 5,
  `tests/phone-field-size-browser.test.ts` 14, `tests/phone-move-browser.test.ts` 12,
  `tests/phone-places-browser.test.ts` 12, `tests/phone-repositories-browser.test.ts` 6,
  `tests/phone-sideways-browser.test.ts` 14, `tests/phone-actions-browser.test.ts` 27; 0 fail.
- `bunx --no-install fallow audit --base 60fa3ae8` refused `DiffScreen` (cognitive
  16), so its choice of neighbors moved into `Steps`. After that the audit's verdict is
  "warn", with no error, and
  `bun run test tests/phone-diff-screens.test.tsx tests/phone-arena-screens.test.tsx tests/phone-arena-browser.test.ts`: 37 pass, 0 fail.
- `bun run test tests/phone-arena-compare.test.ts tests/phone-diff-browser.test.ts`: 40 pass, 0 fail.
- `bun run test tests/button-look.test.ts tests/dialog-dismiss.test.ts tests/endless-animations.test.ts tests/no-agent-credentials.test.ts tests/phone-files-params.test.ts`: 30 pass, 0 fail.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-app-parts.test.ts tests/file-changes-base.test.ts tests/phone-workflows.test.tsx tests/phone-places.test.ts`: 145 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/button-look.test.ts`: 69 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors. The
  first desktop typecheck refused a type in the new moves test, which was fixed.

After a phone's Keep was made to stop while the desktop holds text that is not
saved, or once its phone is gone, each command with `--parallel=1`:

- `bun run test tests/arena-dashboard.test.tsx tests/arena-sessions.test.ts tests/window-pick.test.ts tests/arenas.test.ts tests/phone-arenas-real.test.ts`:
  96 pass, 1 fail. A new case in `tests/arenas.test.ts` expected the attempts in
  another order than Timber lists them. With that fixed, that file: 24 pass, 0 fail.
- `bun run test tests/review-artifact-format.test.ts tests/phone-handlers.test.ts tests/phone-bridge.test.ts tests/review-tab-view.test.tsx tests/markdown-reader.test.tsx`: 239 pass, 0 fail.
- `bun run test tests/arena-dashboard.test.tsx` with the window's check taken out:
  25 pass, 2 fail, the two new cases, since the pick ran. With the check back,
  `bun run test tests/arena-dashboard.test.tsx tests/store.test.ts tests/desktop-requests.test.ts tests/phone-demo-engine.test.ts tests/phone-arena-compare.test.ts`: 200 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/phone-repositories.test.ts`: 80 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors.
  `bunx --no-install fallow audit --base 60fa3ae8`: verdict "warn", exit 0.

After the rebase onto `main` at `751acb74`, with issue 914 merged:

- `bun run test tests/phone-bridge.test.ts tests/phone-repositories.test.ts tests/phone-handlers.test.ts tests/window-pick.test.ts tests/phone-arenas-real.test.ts --parallel=1`: 220 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.

After the security review's findings (a pick from an old sheet or dialog, this
phone's own edits, a lost connection, and what a refusal says), each command with
`--parallel=1`:

- `bun run test tests/arenas.test.ts tests/arena-sessions.test.ts tests/phone-arenas-real.test.ts tests/phone-demo-engine.test.ts`:
  87 pass, 3 fail at first, then 89 pass, 1 fail: new cases that expected a
  `ran` a kept pick does not have, and a case in `tests/arenas.test.ts` that took the
  last question for running sessions to be the winner's. With those fixed,
  `bun run test tests/arenas.test.ts tests/phone-arena-compare.test.ts tests/phone-arena-screens.test.tsx tests/phone-edit-session.test.ts tests/markdown-reader.test.tsx`: 130 pass, 0 fail.
- With the fixes taken out, the new cases fail:
  `bun run test tests/arenas.test.ts tests/arena-sessions.test.ts tests/phone-arenas-real.test.ts tests/markdown-reader.test.tsx`
  90 pass, 6 fail, three of them real picks with Timber 0.5.2 that let an old sheet keep
  another attempt; `bun run test tests/phone-arena-compare.test.ts tests/phone-keep-browser.test.ts`
  27 pass, 6 fail. With only the check of the connection taken out,
  `tests/phone-keep-browser.test.ts`: 3 pass, 1 fail.
- `bun run test tests/mock-arenas.test.ts tests/terminal-sessions.test.ts tests/store.test.ts tests/arena-dashboard.test.tsx tests/phone-demo-engine.test.ts`: 211 pass, 0 fail.
- `bun run test tests/arenas-view.test.tsx tests/review-tab-view.test.tsx tests/window-pick.test.ts tests/button-look.test.ts`: 80 pass, 0 fail.
- `bun run check:fallow:quick` and the audit refused a second export called
  `NOT_CONNECTED` and the size of `useKeep`. The export has another name and the
  hook is split. After that `check:fallow:quick`, `bun run typecheck`, and
  `bun run typecheck:desktop` report no errors, and the audit's verdict is "warn", exit 0.
- `bun run test tests/phone-keep-browser.test.ts`: its first run failed 4 of 4, because the
  test did not wait for its page to be ready. After that 4 pass, 0 fail, six times,
  three of them after the split.
- `bun run test tests/phone-arena-browser.test.ts tests/phone-arena-compare.test.ts tests/phone-arena-screens.test.tsx`: 62 pass, 0 fail.
- `bun run test tests/webkit-tests.test.ts tests/phone-keep-browser.test.ts`, with the new browser
  test added to the list of those not run on WebKit: 6 pass, 0 fail.

The refusals were not tried with a phone and a running desktop app.

`listSleepingAgents` has no case in `tests/engine-contract/`: it answers from the
session layout, which `createEngineCore` does not hold. `tests/session-layout.test.ts`
and `tests/mock-sleeping-agents.test.ts` check the two engines' answers.

CI's run on `71cd4701` failed only `tests/screens-phone-browser.test.ts`, as
expected: `tests/screens/phone-workspace.png` was still `main`'s picture. The new one
is that run's own. Two things differ: the summary counts one more working and one
more done agent, and the Timber repository counts 7 worktrees, not 4. The sample
arena itself is below what the picture shows.

`tests/phone-arenas-real.test.ts` runs the real Timber in temporary
repositories. A pick through the phone's handlers goes through the window's own
pick module (`src/mainview/store/arena-sessions.ts`), and leaves the same
worktrees, branches, archive refs, and files as the desktop's command, with and
without the arena's name. With the name, the winner's session sleeps first and
wakes in the new folder; that session is a stand-in, not a real terminal.

Left to CI: the other tests this change touches, such as
`tests/phone-arena-params.test.ts`,
`tests/window-pick.test.ts`, `tests/file-changes-attempt-base.test.ts`,
`tests/session-layout.test.ts`,
`tests/arenas-view.test.tsx`, `tests/phone-handlers.test.ts`, and
`tests/phone-rows.test.tsx`.

Not tried: the full suite, which CI runs, Windows, macOS, a real phone, and a
pick from a phone in a running desktop app.

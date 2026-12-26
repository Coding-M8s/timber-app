# The orchestrator's plan card (issue 1238)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Timber 0.5.7, and Chrome:

- `bun run test tests/crew.test.ts tests/crew-plan.test.tsx tests/crew-plan-runner.test.ts tests/dispatch-runner.test.ts tests/dispatched-workers.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-drift.test.ts tests/settings.test.ts tests/dispatch-queue.test.ts tests/orchestrator.test.tsx tests/orchestration-board.test.tsx tests/orchestration-plan-browser.test.ts tests/orchestration-crew-browser.test.ts tests/orchestration-board-browser.test.ts tests/store.test.ts tests/bots.test.ts tests/dispatch-offer.test.ts tests/webkit-tests.test.ts`: 817 pass, 4 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn. No finding
  introduced; two inherited complexity findings got worse (`made` in
  `dispatch-runner.ts`, `writeRepositoryLook` in `settings.ts`).

## The real commands

Once, with the installed Timber 0.5.7, `timber crew` ran against a crew folder
made by `createCrewAsks` (src/bun/crew.ts), answered by the plan runner over a
Dispatch whose worktree and terminal parts only record what they are asked:

- `timber crew propose plan.json`, approved while it waited: exit 0, printed
  `{"decision":"approved","text":"..."}` with the approved plan.
- `timber crew delegate GH-12 brief.txt --role implementer`: exit 0,
  "The Timber app accepted it."
- `timber crew status --json`: exit 0, the worker `GH-12` as `running`, with
  the app's extra `plan` and `paused` fields.
- `timber crew wait`, after the worker's pull request was read: exit 0,
  `{"type":"finished","worker":"GH-12",...}`.

## Provider terms

The recorded provider rules (#1227) were checked against the providers' current
terms before building. No change that bans what they allow was found.

## Not tried

The built desktop app with a real agent as orchestrator, a real tracker
creating an issue, a phone, Windows, macOS, WebKitGTK, and the full suite.

## After the rebase on main

Rebased on 4260c461, which brought issue 1241 (start from a blocker's branch,
conflicts in the dispatch files) and issue 1269 (pre-push audit with measured
coverage). The files above plus `tests/dispatch-stacked.test.ts`,
`tests/stacked-start.test.ts`, `tests/stacked-start-window.test.tsx`,
`tests/dispatch-plan-wiring.test.ts`, and `tests/merge-base.test.ts`: 864 pass,
4 skip, 0 fail. The measured audit then found one failing test
(`tests/engine-core.test.ts`) and three untested functions; after tests for
them:

- `bun run check:audit`: 8687 pass, 24 skip, 0 fail over the 444 related test
  files, and no introduced issue.

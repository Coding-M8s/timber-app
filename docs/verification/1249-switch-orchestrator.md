# Switching the orchestrator to another agent (issue 1249)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock
engine, fake parts, and real temporary folders.

## Commands

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit` (the related tests with coverage, then the audit):
  9100 pass, 24 skip, 0 fail across 466 files; no introduced issues in 43
  changed files.
- `bun run test` on the browser tests of orchestration, crews, dispatch and
  settings (`tests/dispatch-dialog-browser.test.ts`,
  `tests/orchestration-{board,crew,limit,plan,question}-browser.test.ts`,
  `tests/phone-{dispatch,field-size,live-changes,orchestration,orchestration-plan,orchestration-question,settings-gear}-browser.test.ts`,
  `tests/screens-settings-browser.test.ts`,
  `tests/settings-search-browser.test.ts`): 133 pass, 0 fail.

## What was seen

A screenshot of the board in the browser build: "Switch orchestrator" opens a
panel under the orchestrator's tile with whom the new one takes over from, what
it gets, the command, and "Continue with Codex". The window does not scroll.

## Provider terms

Read again on 2026-12-26 before building, against the rules recorded for issue
1227: Claude Code's legal and compliance page, OpenAI's terms of use (in effect
since 2026-01-01), and Antigravity's terms. Nothing read differed from the
recorded rules. OpenAI bars getting round rate limits, which the rule of never
using a second account of a used-up provider covers.

## Not tried

Windows, macOS, a packaged desktop build, a real agent at a real plan limit,
and the full suite.

## After the implementation review

The review's fixes: a sleeping orchestrator is refused before anything is
closed, a switch that could not be saved keeps who led before, the new one is
told the agent that has a worker now, and the panel's working warning is kept
current.

- `bun run typecheck`: no errors.
- `bun run test tests/orchestrator-switch.test.tsx tests/crew-plan-runner.test.ts tests/crew.test.ts tests/orchestrator.test.tsx tests/orchestration-limit-browser.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts`:
  391 pass, 4 skip, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warns on inherited
  findings only, in 44 changed files.

## After the rebase on main

Main had gained the failing checks sent back (issue 1246) and phone plan limits
(issue 1193). Both sides of each conflict were kept; the press hook this change
had added gave way to main's `useCardPress`.

- `bun run typecheck`: no errors.
- The pre-push hook runs the related tests with coverage and the audit, and CI
  runs every test.

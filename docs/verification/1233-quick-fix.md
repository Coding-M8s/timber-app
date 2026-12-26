# A quick fix without an issue (issue 1233)

Run on Linux x64 with Bun 1.4.5:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run test --coverage --coverage-reporter=lcov --coverage-dir=coverage <files>`
  over the 311 test files that name Dispatch, Orchestration, the queue, the
  settings file, the store, or the phone's workspace reads: 6479 pass, 1 skip,
  1 fail. The failure is in `tests/phone-orchestration-browser.test.ts`
  ("upright the cards are square and only the board scrolls down"), which fails
  the same way on an untouched export of `origin/main` at `9c9d8fa9`.
- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`:
  no introduced issues.
- `tests/dispatch-dialog-browser.test.ts`, in headless Chrome over the mock
  engine: 7 pass. Its new case adds two typed tasks, makes an issue for one
  only on "Create issue" (Enter in the title does nothing), dispatches both,
  starts the queued quick fix, and finds its tile with "Copy brief", with the
  page at the window's height throughout.
- Timber 0.5.7 in a temporary repository with no tracker: `timber new --
  fix-typo` made an unlinked worktree on `fix-typo`; an existing branch was
  refused and nothing was made; `fix/typo` made the folder `fix-typo` on
  branch `fix/typo`.
- The providers' terms were read again on 2026-12-26: unchanged from what
  issue 1227 recorded.

Not tried: the built desktop app, a real agent or tracker, a real phone,
WebKit, Windows, macOS, the full suite.

## After a rebase onto `6e016667` (issues 1230, 1023, 1254)

The plan hold of issue 1230 now covers quick fixes too: it judges any queued
task, and `tests/quick-fix.test.ts` has a case where a held quick fix starts on
"Start anyway".

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- The same coverage run over 359 test files, the plan, preferences, and mock
  terminal ones added: 7246 pass, 6 skip, 0 fail. The phone browser case that
  failed before passed this time.
- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`:
  no introduced issues.

## After a rebase onto `b7d2a8b1` (issues 1231, 1263)

A typed task now starts on the crew's implementer (issue 1231), with its model
and effort, as a row does; `tests/quick-fix-window.test.tsx` has the case.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- The same coverage run over 361 test files, the crew ones added: 7291 pass,
  6 skip, 0 fail.
- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`:
  no introduced issues.

# Merge a plan's pull requests by itself once they are ready (issue 1554)

Run on Linux x86_64 (Pop!_OS 24.04, kernel 7.3.9) with Bun 1.4.5, Git 2.56.1,
gh 2.108.0, and Timber 0.5.10, after a rebase onto `origin/main` at 23d2a390.

## Commands

- `bun run test` on 115 test files and `tests/engine-contract` (119 files in
  all): 2372 pass, 0 fail. The files: `tests/auto-merge*.test.ts`,
  `tests/merge-controls.test.tsx`, `tests/mock-*.test.ts`,
  `tests/crew-*.test.*`, `tests/orchestration-*.test.*`,
  `tests/follow-up*.test.ts`, `tests/check-return-runner.test.ts`,
  `tests/review-loop*.test.*`, `tests/dispatch-*.test.*`,
  `tests/engine-drift.test.ts`, `tests/phone-protocol.test.ts`,
  `tests/phone-bridge.test.ts`, `tests/phone-crew.test.tsx`,
  `tests/phone-orchestration*.test.*`, `tests/phone-field-size-browser.test.ts`,
  `tests/phone-plan-limits-browser.test.ts`, `tests/phone-appearance.test.ts`,
  `tests/plan-limits-*-browser.test.ts`, `tests/settings*.test.*`,
  `tests/screens-settings-browser.test.ts`, `tests/preferences.test.ts`,
  `tests/store.test.ts`, `tests/theme*.test.*`,
  `tests/desktop-stylesheets.test.ts`, and `tests/webkit-tests.test.ts`.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:build`: exit 0.
- `bun run check:fallow:quick`: exit 0, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn
  (no dead code or duplication introduced; complexity warnings scored without
  coverage).

## In the built app, on a throwaway GitHub repository

The development build ran on a private X display, in a sandbox HOME with a
saved plan of three workers approved and the tick off. Each worker was a real
worktree made with `timber new`, with a real pull request in a private
repository (`timber-merge-trial-1554`) whose one check sleeps 15 seconds. No
agent ran in the worktrees. The person's own `gh` sign-in read and merged.

First run, on the build before the review's fixes, pull requests 4, 5, and 6:

- The plan card showed "Merge when ready", off, with what it means. Ticked
  with the mouse.
- The app merged one, then rebased the next onto the new main, pushed it with
  a lease, waited for its check again, and merged it, and the same for the
  third. All three merged in about 8 minutes, each with `--match-head-commit`.
- The log showed each push twice: the pull requests read right after a push
  still showed the old commit. Fixed, with a test.

Second run, on the final build, pull requests 10, 11, and 12:

- Ticked "Merge when ready", then, on the third worker's card, "Do not merge
  this one". The card changed to "Not merged by the app: you kept it back."
- The app merged 10, rebased 11 with `timber rebase`, pushed it once, and
  merged it about three minutes later, once its check had passed again. 12
  stayed open.
- With the box cleared again, 12's card read "Next to merge", and the app
  rebased, pushed, and merged it in about three minutes.
- GitHub's timeline of 11 and 12 shows one force push each.

## What was not tried

- Conflicts, a refusal by GitHub, a landing, Pause, and a quit in the middle
  were tried by tests only, not on GitHub.
- The phone was tried by tests only, not on a real phone.
- Windows, macOS, and the full test suite.

## After a rebase onto c6d95d36

`main` gained issues 1558 and 1603. One conflict, in `tests/preferences.test.ts`,
kept both sides.

- `bun run test` on the files above, `tests/landing*.test.*`,
  `tests/land-script.test.ts`, `tests/review-send*.test.*`,
  `tests/removals.test.ts`, `tests/session-wakes.test.ts`,
  `tests/engine-core.test.ts`, `tests/screens-*-browser.test.ts`, and
  `tests/engine-contract`: 2614 pass, 0 fail, across 138 files.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn.
- `bun run check:build` failed: the window's main chunk was 3,153.57 kB, over
  `chunkSizeWarningLimit` of 3150 (3,125.30 kB on `main`). The 28 kB is this
  change: the chunk holds the mock engine, which runs the real merge runner.
  Raised to 3180, and `check:build` then exited 0.
- The built app was not tried again after this rebase.

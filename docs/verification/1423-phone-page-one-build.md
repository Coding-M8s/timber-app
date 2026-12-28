# The phone browser tests share one build of the phone page (issue 1423)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, Timber 0.5.9, and
Google Chrome 151.0.7922.137 (the screenshot tests use the pinned Chrome).

## Build time saved

54 test files each built the phone page before this change: 29 by themselves,
20 through `setUpPhonePage`, and 5 through `setUpPhoneTerminal`. Now a run
builds it once, so 53 builds are saved.

One build took 1.03 to 1.21 s (five builds, one after another, under
`NODE_ENV=test`), with the laptop loaded by other work (1-minute load 55).
The issue's figure for a developer machine is about 0.45 s. Each file now
hashes the sources instead, 33 to 41 ms under the same load. So a run saves
about 22 s of build time at the issue's figure (53 builds less 54 hashes), and
about 56 s at the loaded one. CI shards are separate machines, so each shard
builds once.

## Commands

- Before the change, `bun run test --parallel=4 --timings tests/timings.json`
  on the files listed below: 543 pass, 0 fail, 299 s.
- After it, with `node_modules/.cache/timber-test-phone-page` removed first,
  the same files and `tests/build-cache.test.ts`: 548 pass, 0 fail, 413 s. The
  two wall times are not comparable: other work loaded the laptop during the
  second run.
- After that run the cache held one folder of 1322 files, all written within
  0.4 s of each other: no file was added or changed after the build.
- `bun run test tests/screens-settings-browser.test.ts`, which builds the
  desktop test pages: 20 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

Not tried: Windows, macOS, the full suite.

After a rebase onto c0612d3e, `bun run typecheck`, `bun run check:fallow:quick`,
and `bunx --no-install fallow audit --base origin/main`: no issues. The tests
were not run again here.

## Files run

The 59 files of the run before the change, all in `tests/`:

`file-icons.test.ts`, `phone-actions-browser.test.ts`,
`phone-answer-browser.test.ts`, `phone-arena-browser.test.ts`,
`phone-attachments-browser.test.ts`, `phone-badge-browser.test.ts`,
`phone-bots-browser.test.ts`, `phone-changes-browser.test.ts`,
`phone-chops-browser.test.ts`, `phone-colors-browser.test.ts`,
`phone-commit-browser.test.ts`, `phone-conflicts-browser.test.ts`,
`phone-connection-browser.test.ts`, `phone-connection-log-browser.test.ts`,
`phone-crew-questions.test.tsx`, `phone-desktop-size-browser.test.ts`,
`phone-diff-browser.test.ts`, `phone-direct-typing-browser.test.ts`,
`phone-dispatch-browser.test.ts`, `phone-edit-browser.test.ts`,
`phone-field-size-browser.test.ts`, `phone-files-browser.test.ts`,
`phone-files-search-browser.test.ts`, `phone-first-load.test.ts`,
`phone-history-browser.test.ts`, `phone-home-screen-browser.test.ts`,
`phone-issues-browser.test.ts`, `phone-issue-writes-browser.test.ts`,
`phone-later-screens-browser.test.ts`, `phone-live-browser.test.ts`,
`phone-live-changes-browser.test.ts`, `phone-move-browser.test.ts`,
`phone-new-worktree-browser.test.ts`,
`phone-new-worktree-sources-browser.test.ts`,
`phone-orchestration-browser.test.ts`,
`phone-orchestration-plan-browser.test.ts`,
`phone-orchestration-question-browser.test.ts`, `phone-page-browser.test.ts`,
`phone-pinch-browser.test.ts`, `phone-places-browser.test.ts`,
`phone-plan-limits-browser.test.ts`, `phone-pull-request-browser.test.ts`,
`phone-report-browser.test.ts`, `phone-repositories-browser.test.ts`,
`phone-row-layout-browser.test.ts`, `phone-screens-browser.test.ts`,
`phone-settings-gear-browser.test.ts`, `phone-sideways-browser.test.ts`,
`phone-sw-build.test.ts`, `phone-tap-choice-browser.test.ts`,
`phone-terminal-browser.test.ts`, `phone-terminal-dictation-browser.test.ts`,
`phone-terminal-input-browser.test.ts`, `phone-terminal-links-browser.test.ts`,
`phone-terminal-select-browser.test.ts`, `phone-terminal-size-browser.test.ts`,
`phone-wake-browser.test.ts`, `phone-workflows-browser.test.ts`,
`test-pages.test.ts`.

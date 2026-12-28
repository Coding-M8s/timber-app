# Phone browser tests share one Chrome per test file (issue 1421)

Run on Linux x64 (18 threads) with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137.

## Checks

- `bun run test` with every test file that opens a phone page (the 60 of
  `git grep -lE "openPhonePage|openPhoneTestPage|support/phone-page|support/phone-terminal\"" -- 'tests/*.test.ts' 'tests/*.test.tsx'`
  before the change, and the new `tests/phone-shared-chrome-browser.test.ts`):
  541 pass, 0 fail, in 254 s.
- `bun run test tests/phone-shared-chrome-browser.test.ts
  tests/browser-cleanup-browser.test.ts tests/release-workflow.test.ts
  tests/webkit-tests.test.ts`: 34 pass, 0 fail.
- `bun run test:serial tests/phone-shared-chrome-browser.test.ts
  tests/browser-cleanup-browser.test.ts tests/phone-tap-browser.test.ts
  tests/phone-live-changes-browser.test.ts`: 20 pass, 0 fail. No process of a
  test Chrome was left.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: no issues.

The first run of the phone files with a shared Chrome had 539 pass and 1 fail,
in `tests/phone-live-changes-browser.test.ts`. Dropping a browser context with
a WebSocket open reached the test's server 2 to 6 ms after the page's `close`
had returned; ending a Chrome of its own had reached it before. The page's
`close` now closes its WebSockets and waits for the answer.

## Time

`bun run test <file>` for one file at a time, with `tests/support/browser.ts`
as on main (before) and as changed (after, with the hanging up of WebSockets),
taken in turns for three rounds.
Measured on main at a88688d4, before the branch was rebased. Bun's own
duration, in seconds:

| Round | Version | phone-actions | phone-pinch | phone-terminal-size | Total  |
| ----- | ------- | ------------- | ----------- | ------------------- | ------ |
| 1     | before  | 54.39         | 45.13       | 11.06               | 110.58 |
| 1     | after   | 43.47         | 43.12       | 10.00               | 96.59  |
| 2     | before  | 52.90         | 44.68       | 12.23               | 109.81 |
| 2     | after   | 43.54         | 41.98       | 10.18               | 95.70  |
| 3     | before  | 52.02         | 45.92       | 11.19               | 109.13 |
| 3     | after   | 44.17         | 42.26       | 10.05               | 96.48  |

The mean total fell from 109.84 s to 96.26 s, by 12.4% (11.6% to 12.8% in the
single rounds), above the issue's 10%. Every run passed. The 1-minute load was
2.3 to 5 at the start of each, except 13.5 and 8.5 for the two phone-actions
runs of round 1, which followed the run of all the phone files.

## Not tried

The full suite, Windows, and macOS.

## After the rebase

Rebased onto main at c436b2ba with no conflicts. `bun run typecheck` and
`bunx --no-install fallow audit --base origin/main` were run again; the tests
were left to the pre-push hook and CI.

## CI on the pull request

`tests/session-chips-wrap-browser.test.ts` (from issue 1380, not changed by
this issue until now) failed twice in CI shard 7 with "Escape closed the
menu", on the pane's Paste menu. The test pressed Escape once the menu's text
was in the page, and the menu takes the keyboard in an effect that runs after
that. The pane's menu opens after an import, outside the click, which is why
only that one failed. The test now waits until the menu has the keyboard.
`bun run test tests/session-chips-wrap-browser.test.ts` passed locally before
and after; the failure was not reproduced here.

A later CI run failed in shard 5 in the new test: after Chrome was killed,
its test asked for an empty temporary folder, and CI's Chrome had left three
hidden `.com.google.Chrome.*` entries there that no profile names. The test
now asks that each Chrome's profile and socket folder are gone.
`bun run test tests/phone-shared-chrome-browser.test.ts` and
`bun run typecheck` passed locally.

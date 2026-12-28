# Closing a phone test page no longer searches its memory for WebSockets (issue 1478)

Run on Linux x64 (18 threads) with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137.

## Checks

- `bun run test tests/phone-shared-chrome-browser.test.ts`: 9 pass, 0 fail.
- The same file with the recording script left out of the page: the two tests
  that expect the server to have heard the page hang up fail, the other seven
  pass.
- `bun run test` with every test file that opens a phone page (the 62 of
  `git grep -lE "openPhonePage|openPhoneTestPage|support/phone-page|support/phone-terminal\"" -- 'tests/*.test.ts' 'tests/*.test.tsx'`)
  and `tests/webkit-tests.test.ts`: 534 pass, 0 fail, in 280 s.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- `git grep queryObjects -- . ':!docs'`: nothing.
- Not tried: Windows, macOS, the full suite.

## Time of the hang-up step

The time spent in `hangUp` for each page a file closed, with
`tests/support/browser.ts` as on main (before) and as changed (after), in a
copy of the tree with a timer around the call:

| File                     | Pages | Before, total | Before, each | After, total | After, each |
| ------------------------ | ----- | ------------- | ------------ | ------------ | ----------- |
| phone-actions            | 14    | 2.74 s        | 196 ms       | 0.03 s       | 2 ms        |
| phone-terminal-dictation | 20    | 5.20 s        | 260 ms       | 0.85 s       | 42 ms       |

Whole files, one at a time, in turns for three rounds. The machine was also in
other use, and the rounds differ by more than the gain. Bun's own duration, in
seconds:

| Round | Version | phone-actions | phone-terminal-dictation |
| ----- | ------- | ------------- | ------------------------ |
| 1     | before  | 34.57         | 50.32                    |
| 1     | after   | 26.01         | 46.27                    |
| 2     | before  | 27.85         | 47.46                    |
| 2     | after   | 27.20         | 49.82                    |
| 3     | before  | 43.02         | 67.37                    |
| 3     | after   | 29.65         | 62.44                    |

## CI durations of the phone files

The duration of each phone file, in seconds, from the `timings-<shard>`
artifact of the shard that ran it. Before: the six `main` runs 52340361430
(b22c7e54, the branch's base), 52338605847, 52330947724, 52330845350,
52252103280, and 52244407154. After: the pull request's run 52340809297.

The total fell from a median of 1551 s to 1504 s. That is one run after, and
the runs before differ by 342 s among themselves, so CI does not show the gain
either way. The shared Chrome test file has two more tests than before.

| File | Before, median | Before, range | After |
| --- | --- | --- | --- |
| browser-cleanup-browser | 3.1 | 2.7 to 3.7 | 4.1 |
| build-cache | 0.5 | 0.4 to 0.6 | 0.5 |
| phone-actions-browser | 43.7 | 38.8 to 55.3 | 47.0 |
| phone-answer-browser | 11.0 | 8.6 to 13.1 | 10.4 |
| phone-arena-browser | 18.9 | 15.4 to 24.9 | 20.8 |
| phone-attachments-browser | 23.1 | 17.5 to 30.2 | 20.7 |
| phone-badge-browser | 6.0 | 4.8 to 7.1 | 5.8 |
| phone-bots-browser | 12.2 | 9.7 to 16.1 | 11.5 |
| phone-changes-browser | 33.0 | 27.2 to 43.2 | 35.0 |
| phone-chops-browser | 17.3 | 13.9 to 21.1 | 12.6 |
| phone-clean-up-browser | 8.3 | 5.6 to 11.3 | 6.6 |
| phone-colors-browser | 47.2 | 41.9 to 60.2 | 45.6 |
| phone-commit-browser | 9.9 | 8.1 to 13.9 | 10.3 |
| phone-conflicts-browser | 3.8 | 3.1 to 5.3 | 4.0 |
| phone-connection-browser | 17.2 | 13.5 to 21.3 | 18.6 |
| phone-connection-log-browser | 9.8 | 7.8 to 12.2 | 9.6 |
| phone-crew-questions.test.tsx | 0.4 | 0.2 to 0.6 | 0.3 |
| phone-desktop-size-browser | 20.4 | 16.9 to 24.2 | 20.3 |
| phone-diff-browser | 61.7 | 57.9 to 93.4 | 62.3 |
| phone-direct-typing-browser | 50.7 | 48.0 to 70.7 | 49.7 |
| phone-dispatch-browser | 17.2 | 15.4 to 24.0 | 15.6 |
| phone-edit-browser | 38.3 | 35.9 to 55.6 | 39.7 |
| phone-field-size-browser | 29.6 | 26.7 to 43.3 | 27.5 |
| phone-files-browser | 24.1 | 22.4 to 36.3 | 25.1 |
| phone-files-search-browser | 62.3 | 58.5 to 94.4 | 65.4 |
| phone-history-browser | 29.9 | 27.3 to 44.5 | 30.7 |
| phone-home-screen-browser | 19.6 | 17.6 to 26.5 | 18.2 |
| phone-issue-writes-browser | 16.5 | 15.4 to 22.0 | 16.7 |
| phone-issues-browser | 13.3 | 12.5 to 19.8 | 12.9 |
| phone-keep-browser | 9.1 | 8.1 to 13.4 | 8.9 |
| phone-later-screens-browser | 2.8 | 2.5 to 4.1 | 3.2 |
| phone-live-browser | 7.8 | 7.6 to 11.3 | 9.2 |
| phone-live-changes-browser | 24.5 | 23.6 to 34.3 | 25.0 |
| phone-move-browser | 31.1 | 29.4 to 45.7 | 31.9 |
| phone-new-worktree-browser | 4.8 | 3.1 to 6.8 | 4.0 |
| phone-new-worktree-sources-browser | 7.9 | 4.2 to 11.9 | 6.7 |
| phone-orchestration-browser | 16.9 | 13.8 to 18.7 | 13.5 |
| phone-orchestration-plan-browser | 19.2 | 17.9 to 20.0 | 18.6 |
| phone-orchestration-question-browser | 17.1 | 14.4 to 22.7 | 15.2 |
| phone-page-browser | 16.8 | 12.8 to 20.3 | 13.5 |
| phone-pinch-browser | 70.2 | 59.6 to 79.4 | 60.3 |
| phone-places-browser | 46.1 | 36.5 to 55.1 | 37.0 |
| phone-plan-limits-browser | 35.9 | 24.9 to 43.0 | 27.4 |
| phone-pull-request-browser | 11.5 | 8.4 to 16.6 | 9.4 |
| phone-report-browser | 8.8 | 7.1 to 9.9 | 7.6 |
| phone-repositories-browser | 14.5 | 9.5 to 17.4 | 11.2 |
| phone-row-layout-browser | 10.0 | 7.6 to 11.4 | 7.6 |
| phone-screens-browser | 35.4 | 27.3 to 41.7 | 28.4 |
| phone-settings-gear-browser | 32.5 | 26.2 to 38.9 | 30.6 |
| phone-shared-chrome-browser | 9.5 | 7.5 to 13.3 | 12.5 |
| phone-sideways-browser | 63.3 | 52.6 to 72.5 | 53.7 |
| phone-tap-browser | 19.8 | 15.4 to 21.7 | 14.6 |
| phone-tap-choice-browser | 33.2 | 28.6 to 37.2 | 28.2 |
| phone-terminal-browser | 44.9 | 36.8 to 51.2 | 47.4 |
| phone-terminal-dictation-browser | 78.7 | 67.5 to 88.9 | 83.8 |
| phone-terminal-input-browser | 54.7 | 43.3 to 63.9 | 58.3 |
| phone-terminal-links-browser | 41.2 | 35.3 to 46.9 | 45.0 |
| phone-terminal-select-browser | 71.2 | 58.2 to 79.5 | 73.9 |
| phone-terminal-size-browser | 20.6 | 16.5 to 27.8 | 27.6 |
| phone-wake-browser | 15.3 | 12.0 to 19.8 | 17.7 |
| phone-workflows-browser | 22.6 | 18.3 to 23.9 | 21.9 |
| screens-phone-browser | 3.4 | 2.9 to 3.7 | 3.3 |
| **Total (62 files)** | 1551.0 | 1470.2 to 1812.3 | 1504.4 |

## The phone-terminal screenshot that failed now and then

`tests/screens-phone-browser.test.ts` failed with "9 pixels changed" in CI,
on the pinned Google Chrome for Testing 159.0.8154.112, twice on this pull
request (run 52341850777) and once on `main` before it
(run 52336880177), with the same current image byte for byte all three times.
The changed pixels are the lower corners of the ring around the terminal's
cursor.

- Not the runner's processor: on a temporary branch, run 52345107831 took the
  screen on 8 runners (Intel 8370C and 8573C, AMD 9V45 and 9V74) and matched
  the kept image on each.
- Painting the rows down to the cursor's again, on the developer machine, gave
  CI's current image byte for byte (SHA-256 starting `9ed1bdda`). Chrome
  rasters only the damaged strip, which cuts across the ring. The likely
  trigger in CI, not observed there, is load that draws the rows a frame after
  the ring.
- With `--disable-partial-raster` in `STILL_FLAGS` (`tests/support/still.ts`),
  repainting two rows, the rows to the cursor, or all rows gave one image.
- The screen test now paints those rows again and compares a second time.
  `bun run test tests/screens-phone-browser.test.ts`: without the flag, fails
  with "9 pixels changed"; with it, 1 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-settings-browser.test.ts tests/screens-phone-browser.test.ts
  tests/screens.test.ts` with the flag: 38 pass, 0 fail, no kept image changed.

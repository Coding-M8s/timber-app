# Balanced test shards and two WebKit runners (pull request 1261)

Run on Linux x64 with Bun 1.4.5, on 2026-12-26:

- `bun run test tests/release-workflow.test.ts tests/webkit-tests.test.ts --parallel=1`: 21 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- Bun's split, tried on empty files with the names of the real ones: the five shards held all 992 test files, and the two WebKit halves all 24 listed files (15 and 9).

## Job times in CI, in seconds

Before is run 51974041676. After is run 51975892705, the first of this pull request.

| Job | Before | After |
|---|---|---|
| test 1 to 5 | 211, 274, 368, 146, 163 | 199, 265, 216, 209, 264 |
| webkit | 307 | 209 and 167 |

- The slowest shard went from 368 to 265 seconds, the slowest WebKit job from 307 to 209.
- The two WebKit halves ran 101 and 84 tests, 185 together, as many as the one job ran before.
- Fallow was skipped in both runs so far, as a test failed (below), so the time of a passing `check` is not measured here.
- Not tried: the full suite and `bun run test:webkit` on this machine.

## The Orchestration board test that failed

"with twelve workers, a tile scrolled out of view draws no screen until it comes into view", in tests/orchestration-board-browser.test.ts, failed with "Never happened: the first tile's screen drawn" in both runs here (51975892705 and 51976737484), and before this change on main (run 51972056364) and in run 51974512129.

- Measured with a temporary probe: with its shared files listed, the first card was 1,620 pixels tall in a board of 492. Scrolled to its middle, the card's screen was 203 to 363 pixels above the window. xterm draws nothing there, so the test passed only when a draw came first.
- The probe cleared the drawn rows with the card still centered: they were not drawn again, and the test failed with CI's error.
- The old scroll without the probe passed here once, so the failure itself was not seen here unforced.
- Waiting for the shared files and scrolling to the card's top, where its screen is, fixed it. Pull request 1259 merged that same fix first, so this one no longer changes the test. Before that, its first four tests, `--parallel=1 --rerun-each=10`: 40 pass, 0 fail. The whole file: 9 pass, 0 fail.

Run 51976737484 also failed on Windows, which `check` does not need: tests/clean-up-merged.test.tsx, "a session started after the preview does not stop its removal, and a preview that expired while others ran fails only its own row". It passed on Windows in run 51975892705. Its cause was not looked into.

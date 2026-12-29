# A swipe scrolls an agent's chat about as far as the finger (issue 1492)

Run on Pop!_OS 24.04 x86_64 with Bun 1.4.5, Git 2.43.0, Google Chrome 151, Claude Code
2.1.358 and codex-cli 0.179.0. No phone was used.

## The cause

Both agents were run in a pseudo terminal of 120 by 40, read by xterm, against a local
stand-in for their API, with `TERM_PROGRAM=timber-app` for the swipes below. Each was
sent mouse wheel reports and the rows its screen moved were counted.

- Codex moves 1 row for each report, at any spacing.
- Claude Code moves 1 row for each report that comes 50 ms or more after the last. At
  33 ms or less it moves further after the first few: 15 reports moved 39 rows, and 20
  in one write moved 67. The first report after a change of direction moved nothing.

The phone sent 1 report for 3 rows of travel.

## Rows moved for the same swipe

A script made each swipe frame by frame (60 a second, a row of 15 px) with the phone's
own `liftSpeed`, `glideStep`, and `wheelTurns`, and sent the reports to the agent, one
write a frame. "Before" is 3 rows a report. All numbers are phone rows.

"Not wrapped" is a screen whose rows the phone shows as they are. "Wrapped in two" is
computed, not measured through the phone: the rows the agent moved times two, with a
report for each two rows of travel.

| Agent | Screen | Swipe | Finger | Before | After |
| --- | --- | --- | --- | --- | --- |
| Claude Code | not wrapped | 150 px in 2 s | 10 | 3 | 9 |
| Claude Code | not wrapped | 300 px in 500 ms | 20 | 5 | 61 |
| Claude Code | not wrapped | 300 px in 200 ms, gliding | 59 | 25 | 245 |
| Claude Code | wrapped in two | 150 px in 2 s | 10 | 4 | 8 |
| Claude Code | wrapped in two | 300 px in 500 ms | 20 | 10 | 18 |
| Claude Code | wrapped in two | 300 px in 200 ms, gliding | 59 | 50 | 140 |
| Codex | not wrapped | 150 px in 2 s | 10 | 3 | 10 |
| Codex | not wrapped | 300 px in 500 ms | 20 | 6 | 20 |
| Codex | not wrapped | 300 px in 200 ms, gliding | 59 | 19 | 59 |
| Codex | wrapped in two | 150 px in 2 s | 10 | 6 | 10 |
| Codex | wrapped in two | 300 px in 500 ms | 20 | 12 | 20 |
| Codex | wrapped in two | 300 px in 200 ms, gliding | 59 | 38 | 58 |

Claude Code's speed-up on quick swipes is its own, as with a fast wheel on the desktop.
It was chosen to leave it, over spacing the reports out, which lags behind the finger.

## Commands

- `bun run test tests/phone-swipe.test.ts tests/phone-swipe-browser.test.ts tests/phone-pinch-browser.test.ts tests/phone-direct-screens.test.tsx`:
  43 pass, 0 fail. The new browser test counts the reports of one swipe for a shell, for
  Claude Code with short lines, and for Claude Code with wrapped prose. With the wrapping
  left out of the count it fails on the prose.
- `bun run test tests/phone-wrapped-pane.test.ts tests/phone-tap-choice-browser.test.ts tests/phone-sideways-terminal-browser.test.ts`:
  24 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:build`: exit 0, no warnings.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base origin/main`:
  no issues.

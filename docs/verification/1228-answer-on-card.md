# Issue 1228: answer an agent's question on its Orchestration card

## Machine

Pop!_OS 24.04 LTS, Linux 7.3.9 x86_64, Bun 1.4.5, Git 2.43.0, Google Chrome
151.0.7922.137 (headless, for the browser tests).

## Commands and results, 2026-12-26

```
bun run test tests/card-question.test.tsx tests/orchestration-question-browser.test.ts \
  tests/phone-agent-question.test.ts tests/phone-answer-buttons.test.ts \
  tests/phone-answer-screens.test.tsx tests/phone-answer-browser.test.ts \
  tests/terminal-answer.test.ts tests/orchestration-board.test.tsx \
  tests/orchestration-board-browser.test.ts tests/arena-dashboard.test.tsx \
  tests/arena-dashboard-browser.test.ts tests/phone-orchestration.test.tsx \
  tests/desktop-stylesheets.test.ts tests/phone-terminal-keys.test.ts \
  tests/phone-direct-input.test.ts tests/phone-direct-typing.test.ts \
  tests/phone-direct-typing-browser.test.ts tests/phone-direct-screens.test.tsx \
  tests/phone-terminal-browser.test.ts tests/phone-sideways.test.ts \
  tests/phone-key-row.test.ts tests/phone-key-row-screens.test.tsx \
  tests/phone-key-touch.test.ts tests/engine-drift.test.ts \
  tests/engine-contract/mock.test.ts
```

504 pass, 1 skip, 0 fail across 25 files.

`bun run typecheck` and `bun run check:fallow:quick` passed.
`bunx --no-install fallow audit --base origin/main` passed: no dead code, and
no finding the change introduced.

On WebKitGTK, the desktop app's engine on Linux, through WebKitWebDriver under
`xvfb-run`:

```
bun run test:webkit tests/orchestration-question-browser.test.ts \
  tests/orchestration-board-browser.test.ts tests/arena-dashboard-browser.test.ts
```

27 pass, 0 fail, and `bun run test tests/webkit-tests.test.ts` 2 pass. The
new file is in `WEBKIT_TESTS`, so CI's webkit job runs it.

With the card's moved-buttons guard switched off by hand,
`orchestration-question-browser.test.ts` failed its second-click case on both
Chrome and WebKitGTK: the card that slid into the answered one's place got the
digit. With it on, the case passes. That second click is made in the page on
the frame the other card arrives: WebKitWebDriver's own next click came 519 ms
after it, past the half second the card guards.

A screenshot of the board in the browser test showed a Codex card with the
command it asks about and its three choices under the tile.

## Not checked

- No answer was given to a real Claude Code or Codex from a card. The tests
  draw the screens recorded for issue 1163 on the mock engine.
- The desktop app was not built or run. Only the browser build was.

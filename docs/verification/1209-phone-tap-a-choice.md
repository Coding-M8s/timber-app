# A tap on a choice in the phone's terminal answers it (issue 1209)

Run on Linux x64 with Bun 1.4.5 and the test browser's headless Chrome.

Recordings, on 2026-12-27: Claude Code 2.1.358, Grok Build 1.0.116, and OpenCode 2.4.1
were run in a pseudo terminal against a stub model server on the same machine, with a
throwaway home folder for Grok and OpenCode. Their screens are in
`tests/fixtures/agent-question-taps`. No model was asked anything.

- `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts tests/phone-tap-choice-browser.test.ts tests/phone-answer-browser.test.ts tests/phone-answer-buttons.test.ts tests/phone-answer-screens.test.tsx tests/phone-agent-question.test.ts tests/card-question.test.tsx tests/terminal-answer.test.ts tests/session-input.test.ts tests/terminals.test.ts tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-swipe.test.ts tests/phone-tap-move.test.ts tests/phone-terminal-output.test.ts tests/phone-direct-input.test.ts tests/phone-direct-screens.test.tsx tests/engine-drift.test.ts tests/webkit-tests.test.ts`: 666 pass, 0 fail.
- `bun run test tests/phone-field-size-browser.test.ts tests/phone-tap-browser.test.ts tests/phone-terminal-browser.test.ts tests/phone-terminal-dictation-browser.test.ts tests/phone-terminal-input-browser.test.ts tests/phone-terminal-links-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-terminal-size-browser.test.ts tests/orchestration-question-browser.test.ts`: 119 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:audit` (the fallow audit with measured coverage): no issues.
- Not tried: a real iPhone or Android phone, WebKit on this machine, Windows, macOS, the
  full suite.

After the fixes from the implementation review and a rebase onto `origin/main`, which
brought issue 1365's `page.until` that waits for a promise:

- `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts tests/phone-tap-choice-browser.test.ts`: 44 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:audit`: no issues in the changed files.

CI on pull request 1389 then failed twice. On Linux, the browser test that ticks two boxes
and taps "Submit" lost a tick: a finger put down while the screen was being drawn was
dropped without a word. On Windows, `tests/question-taps.test.ts` split file paths at `/`
only. After fixing both, on Linux:

- `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts`: 39 pass, 0 fail.
- `bun run typecheck`: no errors.
- The browser test was left to CI.

After the review of that fix, a tap that does not go says why, and "Submit" is not taken
for a second after one:

- `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts`: 46 pass, 0 fail.
- `bun run typecheck`: no errors.

The last review fixes then passed `bun run typecheck`, `bun run check:audit`, and the two
unit files above (46 pass). CI on that commit, `63a0d5e1`, passed every check, the browser
test among them, on Linux, in WebKit, and on Windows. This record is the only change after
it.

CI then showed, with what the screen said, that a tick was still refused when the finger
went down and up while the screen was being drawn. Such a tap now waits for the next drawn
screen. `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts` and
`bun run typecheck` pass; the browser test is left to CI.

Review then found that such a tap could be a row off after a scroll. The cell is now asked
again from the finger's point on that drawn screen.

A second review asked for Claude Code's typed choice to be read by its words and not only by
its place, and for this record to name the runs. After those changes:
`bun run typecheck` and `bun run typecheck:desktop` pass, `bun run check:audit` finds no
issues (9598 pass, 0 fail in its related tests; a first run of it had a failing test that did
not fail again, and its name was not kept), and `bun run test tests/question-taps.test.ts tests/phone-tap-answer.test.ts
tests/phone-tap-move.test.ts tests/card-question.test.tsx tests/phone-agent-question.test.ts`
passes (93 tests). The browser test is left to CI. On `41a57b0a`, CI passed it on Linux and
in WebKit; `test (2/8)` failed there on the crew plan test of issue 1343, which `main` also
failed once, at `ad564702`.

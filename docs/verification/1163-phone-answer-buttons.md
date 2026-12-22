# Answer buttons for an agent's question on the phone (issue 1163)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and Chrome 157. Each run used `--parallel=1`.

## How the prompts were recorded

Claude Code 2.1.355 and Codex CLI 0.179.0, each with its own throwaway configuration
folder, ran on 2026-12-22 in a pseudo terminal against a local stand-in model server that
asked for a command, an edit, a plan, and questions. The screen xterm drew and its cursor are in
`tests/fixtures/agent-questions`, with folder names replaced. Digits were typed to see
what each does:

- A digit answers a permission, a plan, and a question with one answer at once, in both.
- In a Claude Code question with several answers it only ticks one.
- In a text field (Claude Code after Tab, Codex notes) it is a letter of the text.
- Claude Code reports nothing new between two questions asked together, and prints
  nothing more once the second is drawn.
- While it waits, Claude Code blinks a dot over a permission every 0.6 seconds, and Codex
  writes the window's title every second.

## Commands and results

- `bun run test tests/phone-answer-buttons.test.ts tests/phone-answer-screens.test.tsx tests/phone-direct-screens.test.tsx tests/phone-agent-question.test.ts tests/phone-answer-browser.test.ts`: 43 pass, 0 fail.
  The last file is the page as it ships over the real bridge and terminal sessions, with a
  stand-in pseudo terminal: the switch off, upright, sideways, one tap, an answer on the
  desktop, and the demo.
- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-samples.test.ts tests/phone-direct-input.test.ts tests/phone-direct-screens.test.tsx`: 219 pass, 0 fail.
- `bun run test tests/engine-contract/*.test.ts -t terminals`: 38 pass, 1 skip, 0 fail.
- `bun run test tests/terminal-answer.test.ts`: in a run with four of the files above, 37 pass, 0 fail.
- Before the rebase onto issue 1161, 0 fail: `bun run test tests/phone-appearance.test.ts tests/phone-rows.test.tsx tests/button-look.test.ts tests/theme.test.ts tests/phone-terminal-keys.test.ts` 112 pass, `phone-screens-browser` 16 pass, `phone-sideways-browser` 17 pass. After it: `phone-terminal-browser` 60 pass.
- `bun run test tests/terminals.test.ts tests/engine-drift.test.ts tests/webkit-tests.test.ts tests/phone-appearance.test.ts tests/phone-terminal-output.test.ts`: 310 pass, 1 fail.
  The one that fails, "one whose subfolder is gone comes back in the worktree" (issue 953),
  fails the same with main's `src/bun/terminals.ts`: this machine's bash 5.3 turns
  bracketed paste off right before what `pwd` prints.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

The full suite was not run here.

## After the review

A click, or a swipe on the phone, that made a still question print nothing left its
buttons refusing for good. The wheel no longer counts as typed, and a key or click that
printed nothing holds an answer back for 3 seconds at most. Run again:

- `bun run test tests/terminal-answer.test.ts tests/phone-answer-buttons.test.ts tests/phone-answer-screens.test.tsx`: 15 pass, 0 fail.
- `bun run test tests/terminals.test.ts -t "phone's answer" --rerun-each=10`: 10 pass, 0 fail.
- `bun run test tests/phone-answer-browser.test.ts`: 3 pass, 0 fail. `bun run typecheck`: no errors.

## Not tried yet

Nothing was tried on a real phone. What to try is under "Not checked on a real phone" in
[Issue 1163](../phone.md#issue-1163-answering-an-agents-question).

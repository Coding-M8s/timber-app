# A session at the phone's width, and a tap that moves the cursor (issue 1161)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and headless Chrome at a phone's size, with real touches,
against the real phone bridge and terminal sessions with a stand-in pseudo terminal. No phone was used:
nothing here says how an iPhone behaves.

## Looked at in the real programs

Before the code was written, Claude Code 2.1.355 and Codex 0.179.0, each with a throwaway configuration and no
account, and bash and zsh, ran 51 columns wide in tmux.

- Both agents draw the prompt between two rows of `─`, the first row with a mark and the others indented by 2. The
  terminal's cursor is at the caret; Claude Code hides it, Codex shows it.
- Up and Down go by drawn rows, Left and Right by characters, and a wide character is one press.
- Left on an empty prompt opens another screen in both, so no key ever goes left of the text.
- bash and zsh have bracketed paste on at their prompt and off while a command runs.
- The arrow keys that `arrowsTo` works out were sent to both prompts for 14 taps each, over several rows with
  short, long, and wide text: every one ended at the cell that was tapped.

After the review, `createTapMoves` itself was run on an xterm fed by the real programs. A tap in these sends nothing
now, where it went wrong before: Claude Code with a picture in the prompt, Codex with a long pasted text, zsh and fish
with a completion list open, and bash and zsh across a tab character. With a pasted tab in the prompt of Claude Code
and Codex the cursor went to the cell that was tapped.

## Commands

Each was run with `--parallel=1`.

- `bun run test tests/phone-terminal-width-browser.test.ts`: 6 pass, 0 fail. Off, nothing is asked for and lines run off
  the edge as before. On, lines wrap at every text size with nothing to scroll; Back, use on the desktop, and a closed
  page give the width back; two phones; and a tap in a shell's line.
- `bun run test tests/terminal-lent-browser.test.ts`: 4 pass, 0 fail. The window's narrow drawing, its note, and a click.
- `bun run test tests/phone-cursor-move.test.ts tests/phone-direct-typing.test.ts tests/phone-direct-input.test.ts tests/phone-sideways.test.ts tests/phone-turn-repair.test.tsx`:
  91 pass, 0 fail.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-demo-engine.test.ts tests/phone-direct-screens.test.tsx tests/phone-tap-move.test.ts tests/phone-lend-columns.test.ts`:
  92 pass, 0 fail.
- `bun run test tests/phone-bridge.test.ts tests/mock-terminals.test.ts tests/phone-demo-engine.test.ts tests/phone-socket-engine.test.ts tests/store.test.ts`:
  413 pass, 0 fail.
- `bun run test tests/phone-direct-screens.test.tsx tests/terminal-view-parts.test.ts tests/engine-drift.test.ts tests/phone-protocol.test.ts tests/webkit-tests.test.ts`:
  107 pass, 0 fail.
- `bun run test tests/terminals.test.ts tests/terminals-kept.test.ts`: 252 pass, 1 fail (below).
- The phone's other terminal screens, one file at a time: `phone-terminal-browser` 60 pass, `phone-direct-typing-browser`
  13, `phone-pinch-browser` 15, `phone-terminal-select-browser` 17, `phone-sideways-browser` 17,
  `phone-terminal-links-browser` 9, `phone-screens-browser` 16, `phone-field-size-browser` 17, `screens-phone-browser` 1. None fails.
- After the review's fixes: `bun run test tests/phone-cursor-move.test.ts tests/phone-tap-move.test.ts tests/phone-lend-columns.test.ts tests/phone-bridge.test.ts tests/phone-width-store.test.ts`,
  209 pass, 0 fail, and `tests/phone-terminal-width-browser.test.ts`, 6 pass, 0 fail.
- After the second round, which leaves commands and skills alone and lets an act count until the desktop heard of it:
  `bun run test tests/phone-cursor-move.test.ts tests/phone-lend-columns.test.ts tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts tests/phone-demo-engine.test.ts`,
  275 pass, 0 fail, and `tests/phone-terminal-width-browser.test.ts`, 6 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no issues.

## Fails here without this change too

`tests/terminals.test.ts`, "one whose subfolder is gone comes back in the worktree, and says so (issue 953)", waits for a
line break before the output of `pwd`. This machine's bash 5.3 prints only a carriage return there. It fails
the same way on e76184e2, the commit this change was built on.

## Not tried yet

On a real iPhone, in Safari and in the home-screen app. What to try is under "Not checked on a real phone" in
[Issue 1161](../phone.md#issue-1161-a-session-at-the-phones-width-and-a-tap-that-moves-the-cursor).

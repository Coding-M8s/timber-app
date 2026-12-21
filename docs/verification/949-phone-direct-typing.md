# The phone types straight into the terminal (issue 949)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, and Chrome 157,
against the real phone bridge and terminal sessions with a stand-in pseudo
terminal. The bytes were tried by hand against Claude Code 2.1.353 and Codex
0.179.0.

## Commands

Each file was run with `--parallel=1`.

- `bun run test tests/phone-direct-typing.test.ts tests/phone-direct-input.test.ts tests/phone-direct-screens.test.tsx`: all pass, 0 fail.
- `bun run test tests/phone-direct-typing-browser.test.ts`: 9 pass, 0 fail.
- After the review's fixes (Alt with the keyboard's Return, a key of the row in the
  middle of a composed word, a Return there during an upload, Stop while dictating)
  and CI's (a source scan, and a shell test that expected output on a line of its
  own), `bun run test tests/phone-direct-typing.test.ts tests/phone-direct-input.test.ts tests/phone-direct-screens.test.tsx tests/phone-direct-typing-browser.test.ts`:
  66 pass, 0 fail, with the second review's fixes in (`^C` while dictating, Safari's way
  of ending a composed word, a correction that brings its own space), and `tests/terminals.test.ts` with `-t "a phone.s files"`: 9 pass, 0 fail.
- `bun run test tests/phone-field-size-browser.test.ts`: 15 pass, 0 fail.
- The other phone browser files that use this screen, one at a time, 0 fail each:
  `phone-attachments` (6 pass), `phone-terminal` (61), `phone-terminal-links` (9),
  `phone-terminal-select` (17), `phone-sideways` (14), `phone-places` (13).
- `bun run test tests/phone-uploads.test.ts tests/terminals.test.ts tests/phone-upload-params.test.ts tests/engine-drift.test.ts tests/phone-protocol.test.ts`:
  310 pass, 1 fail. The failure is "one whose subfolder is gone comes back in the
  worktree, and says so (issue 953)". It is not from this change: run alone, it
  failed 3 of 3 times here and 3 of 3 times on an unchanged copy of the base
  commit. This machine's `sh` prints a carriage return, not a new line, before
  the folder the test looks for.
- `bun run test tests/webkit-tests.test.ts tests/phone-appearance.test.ts tests/phone-rows.test.tsx tests/phone-dictation-rows.test.tsx tests/phone-attachment-screens.test.tsx`: 64 pass, 0 fail.
- `bun run test tests/phone-attachment-store.test.ts tests/phone-socket-engine.test.ts tests/phone-terminal-output.test.ts tests/phone-terminal-select.test.ts tests/phone-sideways.test.ts tests/phone-places.test.ts`: 0 fail, over several runs.
- `bunx tsc --noEmit`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no errors, warnings only,
  with estimated coverage.

## What the tests check

- `tests/phone-direct-typing.test.ts`: what a change of the hidden field sends
  (corrections, swiped words, emoji, accents, composed words, a held Backspace
  past what was typed, a clipboard's several lines), pastes that cannot end early,
  Ctrl and Alt, a real keyboard's keys, Clear's bytes, the visible part above the
  keyboard, and which touches are taps.
- `tests/phone-direct-input.test.ts`: the order of words, files, and Return with a
  stand-in clock: a Return waits for uploads and goes once, and typing, Clear,
  Stop, or a session that takes nothing drops it and says so.
- `tests/phone-direct-typing-browser.test.ts`, the page as it ships in Chrome at
  390 by 844 with touch: a tap opens the field and a link, a scroll, and a long
  press do not; typing, composing, Ctrl, Clear, Paste, dictation, a picture with
  Return, and a lost connection reach the terminal as said, once; the screen is
  exactly the part the keyboard leaves; with the switch off the field and Enter
  are there.
- The last test there, "opening the attach sheet ends listening", is the cause of
  the picture that arrived as its own message. With the one
  line of the fix taken out it failed (the field was empty, the words had been sent
  alone), and with it back it passed.
- `tests/terminals.test.ts` and `tests/phone-uploads.test.ts`: files typed without
  Enter, and refused by an agent that is not at its prompt.

## Tried by hand against the real programs

In a private tmux, with throwaway configuration folders:

- N Backspaces in one write erase N characters in both, and Backspaces followed at
  once by a paste give the corrected text.
- Clear's bytes emptied a prompt of many lines with the cursor in its middle, and
  did nothing to an empty one, in both. `^E ^U` cleared bash, zsh, and `cat`.
- A picture's path pasted alone became a picture in both prompts, and Backspace
  removed it. Words, a 10 MB picture, and a Return arrived as one message.
- A Return sent right behind a picture, with no wait, was swallowed by Claude Code:
  the words and the picture stayed in the prompt. So Return waits.

## Not tried

- A real iPhone or Android phone, any keyboard on one, Safari, the home-screen
  app, macOS, Windows, the desktop build, and the full suite.
- Safari's events at the end of a composed word. They are written from memory of how
  WebKit does it, in a unit test.
- Clear while an agent is working, or on one of its menus.

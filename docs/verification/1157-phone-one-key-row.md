# The phone's Terminal has one key row and no text box (issue 1157)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, and Chrome 157,
against the real phone bridge and terminal sessions with a stand-in pseudo
terminal.

## Commands

Each run used `--parallel=1`, with one browser file at a time.

- `bun run test tests/phone-direct-typing.test.ts tests/phone-direct-screens.test.tsx tests/phone-direct-input.test.ts tests/phone-terminal-keys.test.ts tests/phone-attachment-store.test.ts`: 0 fail.
- `bun run test tests/phone-attachments.test.ts tests/phone-desktop-dictation.test.ts tests/phone-dictation.test.ts tests/phone-dictation-rows.test.tsx tests/phone-terminal-output.test.ts`: 0 fail.
- `bun run test tests/phone-sideways.test.ts tests/phone-attachment-screens.test.tsx`: 0 fail.
- `bun run test tests/phone-appearance.test.ts tests/phone-rows.test.tsx tests/webkit-tests.test.ts tests/theme.test.ts tests/button-look.test.ts`: 94 pass, 0 fail.
- Browser files, one run each: `phone-direct-typing-browser` 13 pass,
  `phone-terminal-browser` 60, `phone-attachments-browser` 6,
  `phone-sideways-browser` 14, `phone-terminal-links-browser` 9,
  `phone-pinch-browser` 8, `phone-field-size-browser` 16,
  `phone-actions-browser` 34, `phone-places-browser` 13, all with 0 fail.
- `phone-terminal-select-browser`: 16 pass, 1 fail. The one that failed counted the
  page's text fields and did not know the hidden one. With that count corrected, that
  test passes when run alone; the other 16 were not run again.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-phone-browser.test.ts`: 1 pass;
  only `tests/screens/phone-terminal.png` changed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

## After the rebase onto issue 1159

That change also reads the visible part of the page, so the two were joined: in an
iPhone's home-screen app a page with no text field in focus counts as whole. Run again:

- `bun run test tests/phone-turn-repair.test.tsx tests/phone-direct-typing.test.ts tests/phone-direct-screens.test.tsx tests/phone-sideways.test.ts`: 0 fail.
- `phone-sideways-browser`, `phone-direct-typing-browser`, and
  `phone-terminal-browser`, one run each: 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and `fallow audit`: no errors.

## After the review

Letters typed while dictation listens now go in after the words heard, not before them.
In the home-screen app a page that iOS moves up after the keyboard closed is scrolled
back at every later reading, not only once. Run again:

- `bun run test tests/phone-direct-input.test.ts tests/phone-direct-typing.test.ts tests/phone-direct-screens.test.tsx tests/phone-attachments.test.ts tests/phone-attachment-store.test.ts`: 84 pass, 0 fail.
- One run each, 0 fail: `phone-sideways-browser` 17 pass, `phone-terminal-browser` 60,
  `phone-attachments-browser` 6, `phone-direct-typing-browser` 13.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

A second look found that a letter still being composed (Hangul, an accent) was not changed
any more once the words had gone in before it. It is now. After that fix:

- `bun run test tests/phone-direct-input.test.ts`: 18 pass, 0 fail.
- `phone-direct-typing-browser`: 13 pass, 0 fail. `phone-terminal-browser` with
  `-t "dictation"`: 23 pass, 0 fail.
- `bun run typecheck`: no errors. `fallow audit`: no introduced issues.

## Found on the way

- Clear while listening typed the words heard behind the bytes Clear sends. It drops
  them now, as the text box's x did. `phone-terminal-browser` covers it.

## Not tried yet

The full suite was not run here. Nothing was tried on a real phone. A person with an
iPhone still has to check, in Safari and in the home-screen app:

- No text box on the Terminal screen, also on a phone that had "Type straight into the
  terminal" off.
- Typing shows at the cursor in Claude Code, Codex, and a shell.
- The key row is within 8px of the iPhone's own bar as the keyboard opens and closes,
  while typing, and after switching to another app and back. Nothing is covered, and
  nothing is under the clock.
- With the keyboard closed there is no large empty space over or under the row.
- The keyboard's own dictation and the voice button type at the cursor.
- File and Enter work from the row.

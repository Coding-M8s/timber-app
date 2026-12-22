# Swiping and pinching the phone's terminal (issue 1160)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and headless Chrome at a phone's size, with real
touches, against the real phone bridge and terminal sessions with a stand-in pseudo terminal. No phone
was used, and neither Claude Code nor Codex was run: nothing here says how an iPhone behaves.

## Commands

Each was run with `--parallel=1`.

- `bun run test tests/phone-swipe.test.ts tests/phone-pinch.test.ts tests/phone-direct-screens.test.tsx tests/phone-turn-repair.test.tsx`:
  44 pass, 0 fail.
- `bun run test tests/phone-pinch-browser.test.ts`: 11 pass, 1 fail. The one that failed reached its zoomed
  page by a pinch on the terminal, which no longer zooms. It now pinches the header, and passes run alone
  (`-t "turned while zoomed"`).
- `bun run test tests/phone-terminal-select-browser.test.ts`: 17 pass, 0 fail.
- `bun run test tests/phone-terminal-links-browser.test.ts`: 8 pass, 1 fail. Its finger lifted while it moved
  fast, so the pane now glides on. The finger now rests first, and the test passes run alone.
- `bun run test tests/phone-terminal-browser.test.ts -t "text size"`: 9 pass, 0 fail. The rest of the file was left to CI.
- `bun run test tests/phone-direct-typing-browser.test.ts`: 13 pass, 0 fail.
- `bun run test tests/phone-sideways-browser.test.ts -t "erminal"`: 6 pass, 0 fail.
- `bun run test tests/button-look.test.ts tests/phone-appearance.test.ts tests/phone-rows.test.tsx tests/theme.test.ts tests/desktop-stylesheets.test.ts`:
  100 pass, 0 fail.
- After the review's fixes (a program that takes the whole screen and leaves while the person reads back, and a
  swipe over a program while text is selected), `bun run test tests/phone-pinch-browser.test.ts` in two parts,
  `-t "one finger that swipes"` and `-t "two fingers on the phone"`: 8 and 7 pass, 0 fail.
- After one decision moved to `src/phone/terminal-place.ts`, `bun run test tests/phone-terminal-place.test.ts`:
  0 fail, and the test of a program that takes the whole screen and leaves: 1 pass.
- `bun run typecheck` and `bunx --no-install fallow audit --base origin/main`: no issues.

## A repair of another test

CI failed once on `tests/search-files-browser.test.ts`, "a selection on a diff's line fills the box", which this
change does not touch: the box was empty. A probe of the page showed that the language's colors load after the diff
shows and draw its text again, which drops the selection. The test allowed 200 ms for that. It now waits
for the colors. `bun run test tests/search-files-browser.test.ts -t "the text it starts with" --parallel=1`:
6 pass, 0 fail.

## Not tried yet

On a real iPhone, in Safari and in the home-screen app. What to try is under
"Not checked on a real phone" in [Issue 1160](../phone.md#issue-1160-a-swipe-through-the-history-and-a-pinch-with-no-switch).

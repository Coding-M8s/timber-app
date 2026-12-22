# Arranging the phone's key row (issue 1158)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and Chrome 157, against the real phone
bridge and terminal sessions with a stand-in pseudo terminal that records what is typed.
Each run used `--parallel=1`.

- `bun run test tests/phone-key-row.test.ts tests/phone-key-touch.test.ts tests/phone-key-row-screens.test.tsx tests/phone-direct-screens.test.tsx`: 36 pass, 0 fail.
- `bun run test tests/phone-key-touch.test.ts tests/phone-key-row-screens.test.tsx tests/phone-appearance.test.ts tests/phone-commit-screens.test.tsx tests/button-look.test.ts`: 58 pass, 0 fail.
- `bun run test tests/phone-turn-repair.test.tsx tests/phone-color-sheet.test.tsx tests/phone-terminal-keys.test.ts tests/phone-move-drag.test.ts tests/phone-direct-typing-browser.test.ts`: 88 pass, 0 fail.
  The last file holds the browser tests of this issue, with real touches: the switch
  off, the hold, the drag, the edge of the row, minus, plus, Reset, Done, a tap outside,
  sideways, Settings, and Reduce Motion.
- One run each, 0 fail: `phone-screens-browser` 16 pass, `phone-sideways-browser` 17 pass,
  `phone-terminal-browser` with `-t "key"` 12 pass.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

The full suite was not run here.

## After the review

A finger that rested on a minus did nothing, since the rest lifted the key. It takes the
key away now. A real keyboard's Tab reached the field that types into the terminal while
the keys were arranged. The focus going there now ends the arranging first, and a held
Ctrl or Alt is let go as it starts. Run again:

- `bun run test tests/phone-key-touch.test.ts tests/phone-key-row-screens.test.tsx tests/phone-direct-typing-browser.test.ts`: 38 pass, 0 fail.
- `bun run typecheck`: no errors. `fallow audit`: no introduced issues.

## Found on the way

- A key held close to the row's right end was hidden behind "+" and "Done", which take
  room from the row. The row now scrolls so that the held key stays in sight.

## Not tried yet

Nothing was tried on a real phone. The list for an iPhone is under "Not checked on a
real phone" in [Issue 1158](../phone.md#issue-1158-arranging-the-key-row).

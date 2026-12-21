# A pinch on the phone's terminal, and turning while zoomed (issue 954)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and headless Chrome, against the
real phone bridge and a terminal session with a stand-in pseudo terminal. No
phone was used: neither fault was reproduced on one, and nothing here says how an
iPhone or an Android phone behaves.

## Commands

Each was run with `--parallel=1`.

- `bun run test tests/phone-pinch.test.ts tests/phone-pinch-browser.test.ts tests/phone-sideways.test.ts tests/phone-direct-typing.test.ts tests/phone-direct-screens.test.tsx`:
  66 pass, 0 fail.
- `bun run test tests/phone-pinch-browser.test.ts`, three more times after its wait
  for a scrolled place was made sure: 8 pass, 0 fail each time.
  Before that the test of the place failed once in two runs: it scrolled while the page
  still settled.
- The neighbours that use the same screen, one at a time: `phone-sideways-browser` (14 pass),
  `phone-direct-typing-browser` (12), and `phone-terminal-browser` with `-t "text size"`
  (9), 0 fail each.
- `bun run test tests/webkit-tests.test.ts`: 0 fail.
- After the review's fixes (a third finger, fingers on the pane itself, a page turned
  back while still zoomed), `bun run test tests/phone-pinch.test.ts tests/phone-sideways.test.ts tests/phone-pinch-browser.test.ts`:
  27 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.

## What the tests check

- `tests/phone-pinch.test.ts`: the size from two fingers, its limits, the whole
  size it ends at, one drawn size a frame, touches the browser keeps, a page that is
  zoomed, selected text, and that nothing listens without the switch.
- `tests/phone-pinch-browser.test.ts`, with two real touches in Chrome at 390 by 844:
  with the switch off a pinch on the terminal zooms the page and back, and the text
  stays 12px. With it on the text follows the fingers, the size is kept, the last
  lines or the row at the top stay, the page is not zoomed, nothing is focused or
  selected, and the pseudo terminal is never sized. Fit to width ends with a pinch
  and not with two still fingers. A pinch opens no keyboard while typing goes
  straight into the terminal. Workspace still zooms, and a zoomed page can be zoomed
  out on the terminal.
- The same file turns a page that was zoomed with the keyboard open. Without the
  repair in `viewportReader` that test fails: "Never happened: the
  screen was as tall as the page".

## Not tried yet

- Both faults on a real iPhone, in Safari and in the home-screen app, and on a real
  Android phone. The list is in [docs/phone.md](../phone.md), under issue 954.
- Why the home-screen app was seen not to turn. MDN's compatibility data lists the
  manifest's `orientation` as not supported in Safari on iOS, and Chromium maps both
  no orientation and `any` to one that follows the person's rotation setting, so
  the manifest was left as it is.

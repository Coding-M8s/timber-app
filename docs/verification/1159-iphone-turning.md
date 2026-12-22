# An iPhone that does not turn, and the home-screen app after a turn (issue 1159)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and headless Chrome 157. No iPhone
was used: the fault was not reproduced, no cause is confirmed, and nothing here
says how an iPhone behaves.

## Read on 2026-12-22

- WebKit bugs 322083, 336381, 336399, 336511, 336512, 298405, 259902, 218983, and
  211062, through bugs.webkit.org: all still open.
- The manifest of 322083's test page, `kranners.github.io/pwa-viewport-repro`:
  `display` is `standalone` and there is no `orientation`.
- WebKit's `ApplicationManifestParser.cpp`: it reads `orientation`. What iOS does
  with it was not found in any published source.
- Apple's [Rotate the screen](https://support.apple.com/118226): Portrait Orientation Lock.

## Commands

Each test run had `--parallel=1`.

- `bun run test tests/phone-turn-repair.test.tsx tests/phone-sideways.test.ts tests/phone-direct-typing.test.ts`:
  56 pass, 0 fail.
- `bun run test tests/phone-sideways-browser.test.ts`: 16 pass, 0 fail.
- `bun run test tests/phone-turn-repair.test.tsx tests/phone-sideways.test.ts tests/phone-appearance.test.ts tests/phone-rows.test.tsx`,
  after the page's size got its own function: 73 pass, 0 fail.
- After the review's fixes (a touch whose element left the page, and the words for an
  empty strip), `bun run test tests/phone-turn-repair.test.tsx tests/phone-fingers.test.ts tests/phone-sideways-browser.test.ts`:
  35 pass, 0 fail.
- After the home-screen app's check moved to `src/phone/own-app.ts`, `bun run test tests/phone-turn-repair.test.tsx tests/phone-sideways.test.ts tests/phone-sideways-browser.test.ts`:
  39 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: two complexity warnings on
  `viewportReader` and `watchTurns`, scored with no measured coverage. The unit tests
  above run both.

## What the tests check

- `tests/phone-turn-repair.test.tsx`: when a page counts as short, the two equal
  looks, the tag written and put back, at most two repairs, no repair with a finger
  down or in a text field, a closed keyboard's stale height, a height below zero,
  and the words in Settings for an iPhone's tab, its app, and another phone.
- `tests/phone-sideways-browser.test.ts`, with `navigator.standalone` set by hand: a
  stand-in keyboard height kept after a turn leaves no gap, with the typed text and
  the text size kept; a page that says it is short gets its viewport tag written and
  put back, on the same screen.

Both faults are stood in for in Chrome, which does not have them.

## Not tried yet

- Everything on a real iPhone, in Safari and in the home-screen app: the list is in
  the pull request, and in [docs/phone.md](../phone.md) under issue 1159.
- Whether writing the viewport tag again helps on an iPhone other than the one in
  the bug report.

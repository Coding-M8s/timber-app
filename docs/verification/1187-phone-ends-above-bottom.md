# An iPhone's home-screen app ends above the bottom (issue 1187)

Run on Linux x64 with Bun 1.4.5 and headless Chrome:

- `bun run test tests/phone-sideways.test.ts tests/phone-turn-repair.test.tsx tests/phone-appearance.test.ts tests/phone-sideways-browser.test.ts`:
  62 pass, 0 fail.
- `bun run test tests/phone-page-browser.test.ts tests/phone-home-screen-browser.test.ts tests/phone-terminal-input-browser.test.ts tests/phone-direct-typing-browser.test.ts`:
  56 pass, 0 fail.
- The new browser test "a root taller than a viewport that never grows" was run
  once with `overflow: hidden` taken out of the rule: it failed (`scrollY` 62),
  and passed with it back.
- `bun run typecheck`, `bun run check:fallow:quick`,
  `bunx --no-install fallow audit --base origin/main`: no issues.

Chrome does not know `-webkit-touch-callout`, so no test applies the rule as an
iPhone does: the browser test stands its effect in, and the other reads the
stylesheet.

Not tried: an iPhone (the home-screen app or Safari), Android, WebKit, the full
suite.

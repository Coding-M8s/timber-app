# A slim Terminal header with the phone's keyboard open (issue 1490)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome 151:

- `bun run test tests/phone-{answer,attachments,desktop-size,direct-typing,kept-typing,pinch,settings-gear,plan-limits,sideways,sideways-terminal,terminal,terminal-dictation,terminal-input,terminal-links,terminal-microphone,terminal-select,terminal-size}-browser.test.ts tests/theme*.test.ts* tests/phone-appearance.test.ts tests/screens-phone-browser.test.ts`:
  247 pass, 1 fail. The failure was a test in `phone-settings-gear-browser` that
  made its page 380px high at the same width, which the page reads as an open
  keyboard, so the gear it tapped was hidden. It now changes the width too.
- `bun run test tests/phone-settings-gear-browser.test.ts tests/phone-actions-browser.test.ts`:
  27 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues.
- `bun run check:build`: built.

Two tests in `phone-terminal-browser` now use a stand-in keyboard of 336px, not
300px: with the slim header the pane holds more than the program's 24 rows at
300px.

Measured by hand at 390 by 844, with a 47px safe area, a stand-in keyboard of
336px, and 12px text, before and after the change:

| | Before | After |
|---|---|---|
| Header | 135px | 91px |
| Terminal pane | 260px | 304px |
| Rows of chat | 16 | 19 |
| Stop | 36px | 44px |

Not tried: a real iPhone, Safari or the home-screen app, WebKit, Windows, macOS,
the full suite.

After review, the place-kept test also waits for the keyboard mark:
`bun run test tests/phone-terminal-browser.test.ts`: 21 pass, 0 fail.

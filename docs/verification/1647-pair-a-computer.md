# Pair a computer, not only a phone (issue 1647)

Run on Linux x64 with Bun 1.4.5, and the pinned Google Chrome for Testing for
the browser tests:

- `bun run test tests/phone-pairing.test.ts tests/phone-bridge.test.ts tests/phone-offer.test.ts tests/phone-saved-desktop.test.ts tests/phone-mock.test.ts tests/phone-section.test.tsx tests/connect-phone-dialog.test.tsx tests/phone-confirm-screen.test.tsx tests/phone-app-parts.test.ts tests/palette.test.ts tests/phone-done-discard.test.tsx tests/phone-done-discard-taps.test.ts tests/phone-handlers.test.ts tests/phone-moves.test.ts tests/phone-issue-writes.test.ts tests/phone-dispatch-rules.test.ts tests/phone-file-saves.test.ts tests/phone-current-desktop.test.ts tests/phone-switch.test.ts tests/phone-protocol.test.ts tests/engine-drift.test.ts tests/phone-settings-format.test.ts tests/settings-search-format.test.ts tests/settings-search-target.test.ts tests/settings-search-view.test.tsx tests/settings-search-browser.test.ts tests/settings-buttons-browser.test.ts tests/settings-buttons-dark-browser.test.ts tests/settings-buttons-dark-wide-browser.test.ts tests/settings-buttons-light-browser.test.ts tests/settings-buttons-light-wide-browser.test.ts tests/phone-page-browser.test.ts tests/phone-field-size-browser.test.ts tests/settings-phone-browser.test.ts tests/connect-phone-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-connection-browser.test.ts tests/dialog-fit-browser.test.ts tests/screens-settings-browser.test.ts tests/screens-phone-browser.test.ts tests/phone-clean-up-browser.test.ts tests/phone-issue-writes-browser.test.ts tests/phone-dispatch-browser.test.ts`: 947 pass, 0 fail across 43 files, plus `tests/dialog-frame.test.ts` and `tests/dialog-frames.test.ts` run after: 52 pass, 0 fail.
- `bun run test:change --quick`: 515 pass, 0 fail; it left 807 files to CI.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `tests/screens/settings-phone.png` was drawn again for the two new groups.

`tests/phone-page-browser.test.ts` pairs a computer from a headless browser
through the real bridge: the link from a computer's offer, the typed name,
listed as a computer, then revoked.

Not tried: a real second computer, the built desktop app, Windows, macOS, the
full suite.

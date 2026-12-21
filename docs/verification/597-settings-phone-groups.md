# Settings, Phone in groups, with the shared header, switches, cards, and buttons (issue 597)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine:

- `bun run test tests/phone-section.test.tsx tests/phone-settings-format.test.ts tests/settings-phone-browser.test.ts tests/settings-search-format.test.ts tests/settings-search-target.test.ts tests/settings-search-browser.test.ts tests/desktop-stylesheets.test.ts tests/settings-timber-browser.test.ts tests/timber-settings.test.tsx`:
  157 pass, 1 fail. The failure was a new expectation with the wrong case
  ("last seen never" after "Added from iPhone"), corrected in the test.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts -t "Settings, phone"`:
  1 pass, which wrote `tests/screens/settings-phone.png`, the only kept
  image that changed.
- `bun run test tests/screens-settings-browser.test.ts tests/phone-section.test.tsx`:
  42 pass, 0 fail, so moving `.settings-card-title` to `SettingsSection.css`
  changed no other section's picture.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues,
  with styling advisories only.
- Looked at screenshots of the section with phones allowed, an https
  address, two paired phones, and a failed Revoke, at 1280 and 420 wide: the
  failure shows once, in Connection, in view.
- Not tried: a real phone, the desktop build, Windows, macOS, the full suite.

After the review (the address and the bridge's problem describe the switch,
with a test):

- The ten files above, `tests/screens-settings-browser.test.ts` included, in
  one `bun run test`: 178 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit 0 each.

After CI failed on `tests/webkit-tests.test.ts`, which wants every browser
test in one of the WebKit lists: `tests/settings-phone-browser.test.ts` is in
`NOT_ON_WEBKIT_YET`, as its 360 pixels are narrower than MiniBrowser's window
goes. It was not run on WebKit.

- `bun run test tests/webkit-tests.test.ts tests/settings-phone-browser.test.ts`:
  all pass. `bun run typecheck`: no errors.

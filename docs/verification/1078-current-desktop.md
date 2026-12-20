# One current desktop module for the phone page (issue 1078)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, headless Chrome for the browser tests.

Before the change, on the branch as it came from main:

- `bun run test tests/phone-connection-browser.test.ts tests/phone-page-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-reconnect.test.ts tests/phone-demo-engine.test.ts`: 68 pass, 0 fail (490 expect() calls).

After moving the connection and demo switching into `src/phone/current-desktop.ts`, before trimming the browser tests:

- `bun run test tests/phone-connection-browser.test.ts tests/phone-page-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-places-browser.test.ts tests/phone-home-screen-browser.test.ts tests/phone-files-search-browser.test.ts tests/phone-issues-browser.test.ts tests/phone-keep-browser.test.ts tests/phone-connection-log-browser.test.ts tests/phone-live-browser.test.ts`: 86 pass, 0 fail.

After adding `tests/phone-current-desktop.test.ts` and trimming the browser cases it covers:

- `bun run test tests/phone-current-desktop.test.ts tests/phone-app-parts.test.ts tests/phone-reconnect.test.ts tests/phone-demo-engine.test.ts tests/phone-recent-files.test.ts tests/phone-connection-browser.test.ts tests/phone-page-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-home-screen-browser.test.ts`: 138 pass, 0 fail.

After the final review's fixes (a forget ends a demo start still loading, three more unit cases, and the Disconnect-in-the-demo and unreachable-desktop browser paths kept as smoke tests):

- `bun run test tests/phone-current-desktop.test.ts tests/phone-page-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-connection-browser.test.ts tests/phone-recent-files.test.ts tests/phone-files-search-browser.test.ts`: 82 pass, 0 fail.
- `bun run typecheck`: exit 0, no errors.
- `bun run check:fallow:quick`: exit 0, no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in 15 changed files.
- Em dash check (`U+2014`) across the diff and the new files: none found.
- Not tried: Windows, macOS, the full test suite, a desktop build, a real phone.

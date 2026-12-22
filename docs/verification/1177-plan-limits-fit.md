# Plan limits fit without a scrollbar, and a count of the rest (issue 1177)

Run on Linux x64 with Bun 1.5.0, Git 2.98.0, and Chromium 159.0.8154.112:

- `bun run test tests/plan-limits-fit-browser.test.ts
  tests/plan-limits.test.tsx tests/plan-limits-resets-browser.test.ts
  tests/settings-layout-browser.test.ts
  tests/titlebar-agent-status-browser.test.ts tests/app-shell.test.tsx
  tests/sidebar-row-width-browser.test.ts tests/webkit-tests.test.ts`:
  111 pass, 0 fail.
- With `PlanLimits.tsx`, `PlanLimits.css`, and `TitleBar.css` as they were
  before the change, `tests/plan-limits-fit-browser.test.ts`: 0 pass, 5 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the
  changed files.
- `bun run test tests/screens-desktop-browser.test.ts`: every screen matched
  but Rebase, which differs by 31 pixels. It fails the same way, by the same
  31 pixels, on `origin/main` (c16d6026) with this machine's Chromium.
- Looked at in screenshots of the sample app, 900 by 420 pixels, with four
  accounts at the foot of the sidebar: two accounts and an amber "+2" with
  the warning triangle, and the popover inside the window with its own
  scroll bar.
- The app's zoom is the webview's page zoom, so a higher zoom gives the page
  fewer CSS pixels and nothing else. The tests lay the sidebar out at every
  seventh width from 200 to 420 pixels, and the title bar at 1200, 500, and
  260; zoom itself was not turned.
- Not tried: the desktop window, WebKit (WebKitWebDriver is not installed
  here), macOS, Windows, and the full suite.

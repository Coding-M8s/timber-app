# Desktop stays quiet for a session that a phone is showing (issue 1342)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/alert-actions.test.ts tests/status-alerts.test.ts tests/phone-bridge.test.ts`: 220 pass, 0 fail.
- `bun run test tests/alert-actions.test.ts tests/status-alerts.test.ts tests/phone-bridge.test.ts tests/phone-push.test.ts tests/session-host-alerts.test.ts tests/status-hooks.test.ts tests/check-return.test.ts tests/phone-switch.test.ts tests/phone-terminal-browser.test.ts tests/phone-secure.test.ts`:
  385 pass, 0 fail. `phone-terminal-browser` asks a real page in a headless
  browser whether it shows a session.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  12 changed files; 3 inherited findings excluded.

The desktop's alerts are tested with the real alert runner and hand-given
phone answers, and the bridge's question with real WebSocket clients.

Not tried: a real phone (iPhone in Safari or the home-screen app, or Android),
a built desktop app, Windows, macOS, and the full suite.

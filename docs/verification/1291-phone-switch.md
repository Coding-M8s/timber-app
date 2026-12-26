# The phone bridge's switch moves out of index.ts (issue 1291)

Run on Pop!_OS 24.04 x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137:

- `bun run test tests/phone-switch.test.ts tests/phone-secure.test.ts
  tests/phone-bridge.test.ts tests/phone-live-browser.test.ts
  tests/phone-live-changes-browser.test.ts tests/phone-section.test.tsx
  tests/settings-phone-browser.test.ts tests/secret-store.test.ts
  tests/engine-drift.test.ts`: 368 pass, 0 fail.
- `bun run typecheck`: no errors. It leaves out `src/bun/index.ts`.
- `bun run typecheck:desktop`, which includes it: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

A check from a replaced bridge is ignored because the switch stops that
bridge's keeper, which then says nothing more. The switch's own test of the
bridge behind `onDone` is a second line that cannot be reached through the
switch, so no test covers it by itself.

A development build (`electrobun build --env=dev`) was run under Xvfb in the
desktop test's sandbox, with `TIMBER_PHONE_HOST=127.0.0.1` and a stand-in
`tailscale` that reports nothing, and driven with the mouse:

- Settings, Phone, Let phones connect on: the address `127.0.0.1:7420`, a
  pairing code, and the desktop's key showed; the log said `Phone bridge on at
  127.0.0.1:7420.`; `GET /` answered 200.
- Off: the address and the pairing code went, and nothing listened.
- On again: a new pairing code, the same key, and it listened again.
- Quit with it on: nothing listened afterwards.
- A launch with the choice already saved: the bridge started, and `GET /`
  answered 200.

Not tried: a real phone, Tailscale's https address in the built app, a locked
keyring in the built app, Windows, macOS, the full suite.

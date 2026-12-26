# Phone: a notification switch changed during connect is kept (issue 1283)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

Red first: with the connect moved into `followPush` but the event still dropped,
`bun run test tests/phone-push-state.test.ts` gave 34 pass, 3 fail (a switch
heard while the read was open, both ways, and one heard later in the connect).

With the fix:

- `bun run test tests/phone-push-state.test.ts`: 37 pass, 0 fail.
- `bun run test tests/phone-badge-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-commit-screens.test.tsx tests/phone-color-sheet.test.tsx tests/phone-page-browser.test.ts`: 52 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 4 changed files.
- Not tried: this race in a browser or on a real phone, the full suite, Windows, macOS.

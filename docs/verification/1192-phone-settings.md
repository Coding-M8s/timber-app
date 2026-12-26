# Phone Settings from every screen, and a Settings key (issue 1192)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7, and headless Google Chrome 151:

- `bun run test` with every `tests/phone-*browser.test.ts` and the `tests/` files that
  name a changed module (80 files): 891 pass, 0 fail.
- `bun run fetch:chrome`, then `bun run test tests/screens-phone-browser.test.ts
  tests/phone-settings-gear-browser.test.ts` (the kept screens, with the pinned Chrome
  159): 10 pass, 0 fail.
- After the review's fixes, `bun run test tests/phone-settings-gear-browser.test.ts
  tests/phone-settings-gear.test.ts tests/phone-connection-log-browser.test.ts
  tests/phone-issues-browser.test.ts tests/phone-sideways-browser.test.ts
  tests/phone-diff-browser.test.ts`: 51 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings only.

The gear's browser test found that changing "Fit terminals to this phone" over an open
terminal blanked the page: the lender measured the xterm that had just been disposed.
A disposed terminal now measures 0 wide, so no columns are asked for.

Not tried: an iPhone (Safari or the home-screen app), so the issue's live check is open
and it stays open. Also not tried: macOS, Windows, the full suite.

## After the rebase onto issue 1243

Main brought `ScreenHeader` and the two plan screens. The gear moved into
`ScreenHeader`, and the gear's browser test opens the plan start screen too.

- `bun run test tests/phone-settings-gear-browser.test.ts
  tests/phone-settings-gear.test.ts tests/phone-orchestration-plan-browser.test.ts
  tests/phone-orchestration-browser.test.ts tests/phone-orchestration.test.tsx
  tests/phone-crew.test.tsx`: 67 pass, 0 fail.
- `bun run typecheck`: no errors. The pre-push audit passed.

## After the rebase onto issues 1188 and 1242

Main had made the back gesture go to the topmost sheet too (`holdBack`), so its
hook was taken, with one fallback kept: the gesture still closes the newest
sheet after an address with a # came over it. The new switch is in the problem
report's list of switches, and the report screen needs no gear of its own.

- `bun run test` on the gear tests, `phone-back-closes`, the problem report
  tests, `phone-connection-log-browser`, `phone-page-browser`, and
  `phone-key-row`, 12 files: 295 pass, 1 fail (the list of switches in
  `phone-report-queue`), which passed after its expected list gained the new one.
- `bun run typecheck`: no errors.
- `fallow audit --base origin/main` then failed on `SettingsScreen`'s
  complexity. With its last row split out it passed with warnings, and the gear
  tests and the tests naming `SettingsScreen`, 5 files, passed: 53 pass, 0 fail.
- After review, `bun run test tests/phone-settings-gear-browser.test.ts`, with a
  new case for a problem report over Settings: passed.

## Windows time limit, unrelated to this issue

CI's `test-windows` failed twice on `mock engine: dispatch > a request that
cannot start whole is refused with why`, at 30 s. The same test took 28.1 s in
main's passing run at 16a21cf9. Its time limit is now 60 s.

- `bun run test tests/engine-contract/mock.test.ts
  tests/engine-contract/bun.test.ts -t "cannot start whole"`: passed.

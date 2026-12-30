# Mass-merge on the phone (issue 1549)

Run on Linux x64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, and
headless Chromium 156:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no dead code.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict `warn`.
  Without a coverage file it scores two functions as new complexity (`Foot` in
  `LandingScreen.tsx`, `write` in `landing-reads.ts`); the pre-push hook and CI
  score them from measured coverage.
- `bun run test` with `tests/phone-landing.test.tsx`,
  `phone-landing-reads.test.ts`, `phone-landing-rules.test.ts`,
  `phone-landing-params.test.ts`, `phone-rows.test.tsx`,
  `phone-section.test.tsx`, `settings-search-format.test.ts`,
  `store.test.ts`, `engine-drift.test.ts`, `phone-bridge.test.ts`,
  `phone-protocol.test.ts`, `phone-demo-engine.test.ts`,
  `phone-socket-engine.test.ts`, `phone-navigation.test.ts`,
  `phone-pairing.test.ts`, `connect-phone-dialog.test.tsx`,
  `phone-action-plan.test.ts`, `phone-clean-up.test.tsx`,
  `phone-mock.test.ts`, `phone-repository-screens.test.tsx`,
  `landing-screen.test.tsx`, `landing-screen-format.test.ts`,
  `landing-colors.test.ts`, `landing-words.test.ts`,
  `landing-runner.test.ts`, `landing-state.test.ts`, `mock-landing.test.ts`,
  and the four files of `tests/engine-contract/`: all pass (one test is
  skipped).
- `bun run test tests/phone-landing-browser.test.ts
  tests/landing-screen-browser.test.ts`: 8 pass, 0 fail. The phone test pairs
  a 320px page with the mock engine through the real bridge and goes through
  Pick, Run, Review, a resolved conflict, Approve, and the opened pull
  request. On each page it checks that nothing scrolls sideways, the page is
  the window's height, and no button is under 44px. The pictures it saves at
  390px, dark and light, were looked at. They showed tiles keeping the other
  theme's color after a light or dark change; fixed, and the test now checks it.
- Not tried: a real iPhone or Android phone, the built desktop app with a
  paired phone, Windows (#1633), macOS, the full suite.

## First CI run

CI found four things the hand-picked files did not cover, each fixed after:

- The phone build's largest chunk was 717 kB against a limit of 700 (main: 693.6). It grew by the Mass-merge row, its reads and its state words, which the first load needs, so the limit in `vite.phone.config.ts` is now 725.
- The check command's field had no name the field-size test knows. It has `name="landing-check"` and a test that opens it.
- The Orchestration row test did not expect the Mass-merge row, which is on by default.
- The kept `phone-workspace` screenshot lacked the row.

Run after the fixes, all passing: `bun run check:build`, and `bun run test tests/phone-field-size-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-first-load.test.ts tests/screens-phone-browser.test.ts` (30 pass, 0 fail).

The second run found one more: `LandingSquares.tsx` imported `Landing.css`, which gave the later screens a stylesheet of their own, and `tests/phone-later-screens-browser.test.ts` then saw the placeholder stay on "Loading". `src/phone/main.tsx` imports it now. Run after: that test with the phone Mass-merge, screenshot, field-size and first-load tests (39 pass, 0 fail).

## After the rebase onto main (issues 1554 and 1526)

Main gained two commits that touched the same lines: `changeCrewMerge` in the phone's method lists, `orchestration.landingChanged` where the main process tells a mass-merge changed, and the kept Workspace screenshot. Both sides were kept.

- `bun run typecheck`: clean.
- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/engine-drift.test.ts tests/phone-rows.test.tsx tests/phone-landing.test.tsx --parallel=1`: 370 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-phone-browser.test.ts --parallel=1`: 1 pass; only `tests/screens/phone-workspace.png` changed, and it shows main's rows with the Mass-merge row.

Not run again after the rebase: the other test files listed above, and the Fallow checks, which the pre-push hook and CI run.

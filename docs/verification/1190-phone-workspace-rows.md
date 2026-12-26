# Phone Workspace rows: merged color and even spacing (issue 1190)

Run on Linux x64 with Bun 1.4.5 and Google Chrome 151.0.7922.137:

- `bun run test <123 files>`: every `tests/phone-*.test.ts(x)` browser and unit
  file, the files that import what changed, `tests/screens-phone-browser.test.ts`,
  `tests/webkit-tests.test.ts`, `tests/store.test.ts`, `tests/event-hub.test.ts`,
  `tests/sidebar-state.test.ts`, `tests/sidebar-arrangement.test.ts`,
  `tests/mock-sidebar-changes.test.ts`, `tests/engine-drift.test.ts`, and
  `tests/desktop-requests.test.ts`: 1883 pass, 3 fail. The three were the order
  of the phone allowlist, a contrast pair not yet listed for the merged color
  (both then fixed), and the kept screen `tests/screens/phone-workspace.png`,
  which changes on purpose and is refreshed from CI.
- `bun run test tests/phone-appearance.test.ts tests/phone-protocol.test.ts
  tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts
  tests/engine-contract/bun.test.ts`: 222 pass, 1 skip, 0 fail.
- After the review fixes, `bun run test tests/phone-row-layout-browser.test.ts
  tests/phone-pull-request-browser.test.ts tests/phone-colors-browser.test.ts
  tests/phone-tap-browser.test.ts tests/phone-live-browser.test.ts
  tests/phone-commit-browser.test.ts tests/phone-rows.test.tsx
  tests/phone-appearance.test.ts`: 90 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

`tests/phone-row-layout-browser.test.ts` lays the rows out at 320, 360, 390,
402, and 430 pixels wide upright, and at 568 by 320, 640 by 360, 844 by 390, 874
by 402, and 932 by 430 sideways.

Screenshots of the list at 390, 320, and 844 by 390 were looked at. They showed
the Push box covering the end of the second line, which was then fixed.

Not tried: a real iPhone, in Safari or the home-screen app, which the issue
leaves to the assignee. Also not tried: Windows, macOS, and the full suite.

The first CI run of the pull request (Google Chrome 158.0.8127.88) failed only on
the kept screen `tests/screens/phone-workspace.png`, in `test (4/5)`. Its
`phone-workspace.now.png` was looked at and copied over the kept image.

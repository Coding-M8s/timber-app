# Phone: report a problem (issue 1188)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43, and the installed Timber. The
browser tests ran on Google Chrome 151.0.7922.137, and the screenshot tests on
the pinned Chrome 159.0.8154.112, all headless. No iPhone was used.

- `bun run test` with every `tests/phone-*.test.ts(x)` but the live pairing one,
  the three `tests/engine-contract/*.test.ts`, `tests/store.test.ts`,
  `tests/engine-drift.test.ts`, `tests/webkit-tests.test.ts`,
  `tests/settings-buttons*browser.test.ts`,
  `tests/settings-phone-browser.test.ts`, and `tests/settings-search*`
  (223 files): 3411 pass, 1 skip, 4 fail. All four were lists that must name a
  new part of the phone page: the methods (twice), the theme colors, and the
  text fields.
- After naming them, `tests/phone-protocol.test.ts`,
  `tests/phone-bridge.test.ts`, `tests/phone-appearance.test.ts`,
  `tests/phone-field-size-browser.test.ts`, and
  `tests/phone-report-browser.test.ts`: 225 pass, 0 fail.
- `tests/screens-settings-browser.test.ts` and
  `tests/screens-phone-browser.test.ts`: Settings, Phone differed by the new
  Problem reports group. With its kept image replaced,
  `tests/screens-settings-browser.test.ts`: 20 pass, 0 fail.
- After the review's fixes, `tests/phone-back-closes.test.ts`,
  `tests/phone-report-log.test.ts`, `tests/phone-report-queue.test.ts`,
  `tests/phone-current-desktop.test.ts`, and
  `tests/phone-report-browser.test.ts`: all pass.
- Then, for what Back closes: `tests/engine-drift.test.ts`,
  `tests/phone-turn-repair.test.tsx`, `tests/webkit-tests.test.ts`, and the
  phone browser tests `connection-log`, `terminal`, `issues`, `clean-up`,
  `conflicts`, `chops`, `actions`, `colors`, `move`, `workflows`, `pinch`,
  `page`, and `field-size`: 247 pass, 0 fail in 16 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: 6663 pass, 0 fail in 335 files, and the audit passes.
  It warns of `startBridge` in `tests/support/phone-page.ts`, a test file, which
  it does not gate.
- After a rebase onto main at `013dc318` (issue 1289), with no conflicts:
  `bun run typecheck`, no errors; `tests/phone-issue-board.test.ts`,
  `tests/phone-issues-browser.test.ts`, `tests/issue-board-session.test.ts`,
  and `tests/phone-issue-writes-browser.test.ts`, 55 pass, 0 fail; and
  `bunx --no-install fallow audit --base origin/main`, passes.
- After a second rebase, onto `c8c80882` (issue 1243): the conflicts were in
  lists of requests, and its new `PlanReviewScreen.tsx` needed its import of
  `fitsOneMessage` pointed at `protocol.ts`. `bun run typecheck`, no errors;
  the engine drift, core and contract tests, the phone bridge, protocol,
  handler, report, Back, current desktop, navigation, appearance, field size,
  crew and orchestration tests, `tests/store.test.ts` and
  `tests/webkit-tests.test.ts`: 852 pass, 1 skip, 0 fail in 24 files.
- Not tried: an iPhone, in Safari or as a home-screen app; WebKit; Windows;
  macOS; the full suite.

Still to try on a real iPhone, in Safari and in the home-screen app: a turn with
the keyboard open and closed, then a report; a screenshot picked from Photos,
and whether the page survives the picker; the flag button's place beside the
notch; and a report made while the desktop is off.

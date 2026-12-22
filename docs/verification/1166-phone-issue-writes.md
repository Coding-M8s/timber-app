# Making, commenting on, and assigning issues from the phone (issue 1166)

Run on Linux x64 with Bun 1.4.5, headless Chrome, and the mock engine's sample
issues. No real tracker was written to.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no finding this change
  introduces.
- `bun run test tests/phone-issue-params.test.ts tests/phone-attempts.test.ts
  tests/phone-issue-writes.test.ts tests/phone-issue-board.test.ts
  tests/phone-issue-screens.test.tsx`: the requests' shapes, an attempt that runs
  once, what stays typed, and the screens with the switch off and on. Pass.
- `bun run test tests/phone-handlers.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/phone-protocol.test.ts
  tests/engine-drift.test.ts`: the allowlist, the permission, a phone that was
  removed, and what each call sends. Pass.
- `bun run test tests/phone-section.test.tsx tests/phone-pairing.test.ts
  tests/phone-mock.test.ts tests/phone-demo-engine.test.ts
  tests/phone-action-plan.test.ts`, and `tests/store.test.ts`,
  `tests/phone-samples.test.ts`, `tests/desktop-requests.test.ts`,
  `tests/phone-files-params.test.ts`, `tests/webkit-tests.test.ts`,
  `tests/phone-repository-screens.test.tsx`, `tests/phone-appearance.test.ts`,
  `tests/phone-rows.test.tsx`, `tests/phone-dispatch.test.tsx`,
  `tests/phone-dispatch-rules.test.ts`, and the four `tests/settings-search-*`
  files: pass.
- `bun run test tests/phone-issue-writes-browser.test.ts`: 6 pass. The page over
  the real bridge: nothing shows until the switch is on; an issue is made once
  and shows on the board; the bridge stopped while an issue is made and started
  again, with the typed title kept and one issue made; a comment; an assignment
  and one taken off; every control at least 44px and the page still at 844 by
  390 and 568 by 320.
- `bun run test tests/phone-issues-browser.test.ts`,
  `tests/phone-field-size-browser.test.ts`,
  `tests/phone-sideways-browser.test.ts`, and
  `tests/screens-settings-browser.test.ts`: pass, with no picture changed.

No case in `tests/engine-contract/` for `createIssue` and `listIssuePeople`: the
suites' repository has no tracker, as for `updateIssue`.

## Not tried yet

On a real iPhone, with "Allow making and changing issues from phones" on:

- Make an issue from the board. It shows on the board.
- Write a comment with the keyboard open. The box and Comment stay in reach, and
  the comment shows.
- Assign an issue to yourself, to someone else, then Unassigned.
- Press Create issue and turn Wi-Fi off at once, then on again. The text stays,
  then it says the issue was created, and the tracker holds one.
- The same screens with the phone sideways.

Not tried: the full suite.

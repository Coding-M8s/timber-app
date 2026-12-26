# Pick the implementer by issue label (issue 1240)

Run on Linux x86_64 with Bun 1.4.5 and Google Chrome's headless mode:

- `bun run typecheck`: no errors.
- `bun run test` on `tests/label-rules.test.tsx`, `tests/crews.test.tsx`,
  `tests/dispatch-dialog.test.tsx`, `tests/dispatch-runner.test.ts`,
  `tests/dispatch-offer.test.ts`, `tests/phone-dispatch.test.tsx`,
  `tests/phone-dispatch-rules.test.ts`, `tests/preferences.test.ts`,
  `tests/orchestrator.test.tsx`, `tests/orchestration-board.test.tsx`,
  `tests/engine-contract/mock.test.ts`, `bun.test.ts`, `desktop.test.ts`,
  `tests/dispatch-dialog-browser.test.ts`,
  `tests/phone-dispatch-browser.test.ts`, the five
  `tests/settings-buttons*browser.test.ts` files,
  `tests/settings-search-browser.test.ts`, and
  `tests/screens-settings-browser.test.ts`: 511 pass, 1 skip, 0 fail across
  22 files.
- Before the last edit (one shared Model and Effort part),
  `tests/orchestration-board-browser.test.ts` and
  `tests/screens-phone-browser.test.ts` passed with the other browser files.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warnings only.
- By eye, from headless Chrome screenshots at 1280 by 800 and 720 by 700: a
  crew with two rules, their fields and buttons.

The provider records in the agent registry, read 2026-12-26, were relied on.
The providers' pages were not read again.

Not tried: the built desktop app, a real agent started by a rule, a real phone,
a real tracker's labels, WebKit, macOS, Windows, and the full suite.

After the review's fixes (a saved rule's new label, and the label's note after
"The workflow's agent"), on the same machine:

- `bun run typecheck`: no errors.
- `bun run test` on `tests/label-rules.test.tsx`, `tests/crews.test.tsx`,
  `tests/dispatch-dialog.test.tsx`, `tests/phone-dispatch.test.tsx`,
  `tests/phone-dispatch-rules.test.ts`, `tests/dispatch-runner.test.ts`,
  `tests/dispatch-dialog-browser.test.ts`,
  `tests/phone-dispatch-browser.test.ts`, the five
  `tests/settings-buttons*browser.test.ts` files,
  `tests/settings-search-browser.test.ts`,
  `tests/screens-settings-browser.test.ts`,
  `tests/orchestration-board-browser.test.ts`, and
  `tests/screens-phone-browser.test.ts`: 213 pass, 0 fail across 17 files.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.

After a rebase onto issue 1233, with conflicts resolved in `dispatch-format.ts`,
`DispatchDialog.tsx`, `engine-parts.ts`, and `docs/design.md`, and the shared
Model and Effort part moved into `DispatchAgentFields.tsx`:

- `bun run typecheck`: no errors.
- `bun run test` on `tests/label-rules.test.tsx`, `tests/crews.test.tsx`,
  `tests/dispatch-dialog.test.tsx`, `tests/quick-fix.test.ts`,
  `tests/quick-fix-window.test.tsx`, `tests/dispatch-runner.test.ts`,
  `tests/dispatch-offer.test.ts`, `tests/dispatch-queue.test.ts`,
  `tests/phone-dispatch.test.tsx`, `tests/phone-dispatch-rules.test.ts`,
  `tests/orchestration-board.test.tsx`, `tests/engine-contract/mock.test.ts`,
  `bun.test.ts`, `desktop.test.ts`, `tests/dispatch-dialog-browser.test.ts`,
  and `tests/phone-dispatch-browser.test.ts`: 460 pass, 1 skip, 0 fail across
  16 files.
- `bun run check:fallow:quick`: no issues.

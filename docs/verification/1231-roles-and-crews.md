# Roles and saved crews (issue 1231)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7, and Google
Chrome 151.0.7922.137:

- `bun run typecheck`: no errors.
- `bun run test` with the 91 test files under `tests/` that import a changed
  module (found by `grep` on the module names),
  `tests/engine-contract/mock.test.ts`, `bun.test.ts`, `desktop.test.ts`, and
  `tests/webkit-tests.test.ts`: 2271 pass, 1 skip, 0 fail across 95 files.
- `bun run test` with `tests/screens-settings-browser.test.ts`, the five
  `tests/settings-buttons*browser.test.ts` files, and
  `tests/settings-search-browser.test.ts`, after
  `tests/screens/settings-orchestration.png` was taken again for the new Crews
  group: 63 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: pass, nothing
  introduced.
- By eye, from headless Chrome screenshots at 1280 by 800 and 720 by 700: the
  Crews group with a crew added, its roles' fields, and the default and
  per-repository lists.

After the review's fixes, on the same machine:

- `bun run typecheck`: no errors.
- `bun run test` with the same files and, besides,
  `tests/dispatch-dialog-browser.test.ts`,
  `tests/orchestration-board-browser.test.ts`, and
  `tests/screens-settings-browser.test.ts`: 2313 pass, 1 skip, 0 fail across
  98 files.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0 with three
  complexity warnings (`notes` in `PlanDialog.tsx`, `rowPlan` in
  `dispatch-format.ts`, `whyNotPicked` in `phone-dispatch.ts`), scored without
  measured coverage; each is covered by the tests above.

Not tried: the built desktop app, a real agent started from a crew, a real
phone, WebKit, macOS, Windows, and the full suite. The providers' pages
recorded in the agent registry were not read again; xAI's was never read.

After a rebase onto issues 1023 and 1254, with a conflict resolved in
`src/shared/dispatch-offer.ts`: `bun run typecheck` had no errors, and
`tests/screens/settings-orchestration.png` was taken again. The tests were
left to CI.

After a rebase onto issue 1230, with conflicts resolved in fifteen files:
`bun run typecheck` had no errors, and
`bun run test tests/screens-settings-browser.test.ts` had 20 pass, 0 fail,
with that branch's `settings-orchestration.png`, since the Crews group now
starts below the fold. The other tests were left to CI.

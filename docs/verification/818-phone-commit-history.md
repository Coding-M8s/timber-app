# Phone: browse a worktree's commit history (issue 818)

## Before the commit graph (issue 836)

These runs checked the change when it had Git reads of its own. It now uses the
graph's reads, so the test files named here that are no longer in the tree went
with the old ones.

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, and headless Google Chrome, on
`8782f039`:

- `bun run test tests/commit-history.test.ts tests/commit-history-parse.test.ts
  tests/mock-commit-history.test.ts tests/phone-history-screens.test.tsx
  tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts
  tests/phone-changes-params.test.ts tests/phone-commit-list.test.ts
  tests/phone-diff-screens.test.tsx tests/phone-commit-screens.test.tsx
  tests/phone-hold-place.test.ts tests/phone-handlers.test.ts
  tests/phone-protocol.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/desktop-requests.test.ts
  tests/file-changes-base.test.ts tests/phone-demo-engine.test.ts
  tests/store.test.ts`: 473 pass, 0 fail.
- `bun run test tests/phone-history-browser.test.ts
  tests/phone-diff-browser.test.ts tests/phone-changes-browser.test.ts
  tests/phone-live-changes-browser.test.ts
  tests/phone-sideways-browser.test.ts`: 49 pass, 0 fail. The first drives the
  history against the real handlers and a real temporary repository of 120
  commits, and finds the repository unchanged after it.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, `bunx --no-install fallow audit --base
  origin/main`, and `bun run build:phone`: exit 0.

After a rebase onto `db1b7cff`, where issues 813 and 815 had changed the same
worktree screen:

- `bun run typecheck`: no errors.
- `bun run test tests/phone-history-browser.test.ts
  tests/phone-history-screens.test.tsx tests/phone-action-screens.test.tsx
  tests/phone-commit-screens.test.tsx tests/phone-handlers.test.ts
  --parallel=1`: 61 pass, 0 fail.
- CI then failed two jobs. The Changes screenshot differed by 38 pixels, all in
  the dotted underline of the "7 ports" button, and the desktop test timed out
  waiting for the app's page. Neither is code this change touches.

After a rebase onto `af84eeba`, with phone-history-browser added to
`NOT_ON_WEBKIT_YET`:

- `bun run typecheck`: no errors.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/webkit-tests.test.ts --parallel=1`: 13 pass, 0 fail, the Changes
  screenshot among them.

After a rebase onto `71afbd45`, which changed only documentation:
`bun run typecheck`, no errors.

## On the commit graph's reads

After a rebase onto `9b496830`, where issue 836 had added `readCommitHistory`,
`readCommitFiles`, and `readCommitFileDiff`, the phone moved onto those. Run on
Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.4, and headless Google Chrome
157, each with `--parallel=1`:

- `bun run test tests/phone-commit-list.test.ts
  tests/phone-history-params.test.ts tests/phone-history-screens.test.tsx
  tests/phone-handlers.test.ts tests/phone-history-browser.test.ts`: 66 pass,
  0 fail.
- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts
  tests/phone-socket-engine.test.ts tests/phone-done-discard.test.tsx
  tests/phone-commit-screens.test.tsx`: 274 pass, 0 fail.
- `bun run test tests/phone-diff-screens.test.tsx tests/webkit-tests.test.ts
  tests/phone-appearance.test.ts tests/phone-rows.test.tsx
  tests/desktop-requests.test.ts`: 69 pass, 0 fail.
- After functions over Fallow's limits were split, `bun run test
  tests/phone-commit-list.test.ts tests/phone-commit-screens.test.tsx
  tests/phone-history-screens.test.tsx tests/phone-diff-screens.test.tsx
  tests/phone-history-browser.test.ts`: 54 pass, 0 fail.
- Each alone: `tests/phone-history-browser.test.ts` twice more, 7 pass each time;
  `tests/phone-changes-browser.test.ts`, 8 pass;
  `tests/phone-diff-browser.test.ts`, 15 pass;
  `tests/phone-live-changes-browser.test.ts`, 6 pass;
  `tests/phone-places-browser.test.ts`, 12 pass. None failed.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, and `bunx --no-install fallow audit --base
  9b496830`: exit 0.
- The demo's engine answered a first page of 50 commits, a commit's files, and
  a text diff.

Not tried: a real phone, two phones reading one worktree's history at once, the
built desktop app, the full suite.

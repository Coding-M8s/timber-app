# Align a worktree with its rewritten upstream (issue 1458)

Linux x64, Bun 1.5.0, Git 2.98.0. The runs below are on the branch
rebased on `origin/main` at 68cfe420, each with `--parallel=2`, three side by
side.

Align itself, the sync actions, Sync base, the dialogs, and the phone's
handlers: 339 pass, 0 fail.

```sh
bun run test \
  tests/align.test.ts tests/align-ui.test.tsx tests/base-refs.test.ts \
  tests/base-ref.test.ts tests/dialog-containers.test.tsx \
  tests/dialogs-parts.test.tsx tests/mock-listed-worktree.test.ts \
  tests/new-worktree-start-from.test.tsx tests/phone-handlers.test.ts \
  tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts \
  tests/sync-action-dialog-parts.test.ts tests/sync-actions-parse.test.ts \
  tests/sync-actions-split.test.ts tests/sync-actions.test.ts \
  tests/sync-action-ui.test.tsx tests/webkit-tests.test.ts
```

The palette, the menu, the rows, the engine contract, and the phone's writes:
746 pass, 1 skip, 0 fail.

```sh
bun run test \
  tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts \
  tests/engine-contract/mock.test.ts tests/engine-drift.test.ts \
  tests/palette-split.test.ts tests/palette.test.ts \
  tests/phone-bridge.test.ts tests/phone-commit-plan.test.ts \
  tests/phone-rows.test.tsx tests/phone-write-params.test.ts \
  tests/phone-writes.test.ts tests/row-progress.test.tsx \
  tests/worktree-menu.test.tsx tests/worktree-row-parts.test.tsx
```

The store, the fetcher, the Git readers, and the browser tests: 491 pass, 0
fail.

```sh
bun run test \
  tests/align-browser.test.ts tests/fallback-base.test.ts \
  tests/feedback.test.tsx tests/fetcher.test.ts tests/fetch-store.test.tsx \
  tests/force-pushes.test.ts tests/git-engine.test.ts \
  tests/repository-groups-browser.test.ts tests/repository-groups.test.ts \
  tests/repository-header-look-browser.test.ts tests/repository-list.test.ts \
  tests/repository-menu-format.test.ts tests/repository-order.test.ts \
  tests/repository-reader.test.ts tests/repository-reads.test.ts \
  tests/repository-section-parts.test.ts tests/repository-watcher.test.ts \
  tests/store.test.ts tests/sync-action-browser.test.ts
```

- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit 0.
- Before the rebase: `bun run typecheck:desktop`, exit 0, and
  `bun run test:webkit tests/align-browser.test.ts`, 3 pass, 0 fail.
- An earlier run of the contract suite failed once, in "on, it downloads the
  model only when asked, says why a download failed, and can be cancelled"
  (speech to text, which this does not touch). It passed in the
  runs of that group after it, and failed once more under load, see below.

The first push was refused by the pre-push hook. `bun run check:audit`, run
again to see why: 9289 pass, 2 fail, and two functions of the dialog over the
CRAP limit.

- `tests/branch-status.test.ts` compared a sync state that now also has
  `rewrittenBy: "you"`, rightly: its branch published a commit, went back, and
  took another way. The expectation has it now.
- The speech to text test above, again.
- The dialog's choices moved to `sync-action-dialog-parts.ts`, with tests.

After that, `bun run typecheck` and `bun run check:fallow:quick` exit 0, and
`bun run test tests/align-ui.test.tsx tests/branch-status.test.ts
tests/sync-action-dialog-parts.test.ts tests/sync-action-ui.test.tsx
tests/align-browser.test.ts`: 87 pass, 0 fail.

`tests/align.test.ts` uses real repositories: a bare remote, an author's clone,
and a reviewer's worktree. It covers who rewrote the branch (they did, you
did, cannot tell, expired and missing reflogs), the move to a freshly fetched
upstream, the backup and its Undo, a fetch that fails, uncommitted and
untracked files, and a commit made meanwhile.

Looked at by eye, in screenshots of the mock engine in the test browser: the
Align button beside both counts, and the dialog with three commits to keep.

Not tried: the desktop window with a real engine, Windows, macOS, and the full
suite, which CI runs.

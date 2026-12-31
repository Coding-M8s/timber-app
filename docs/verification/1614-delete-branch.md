# Delete branch in the Branches menu (issue 1614)

Run on Linux x64 with Bun 1.4.5.

Timber got `branch delete` (Coding-M8s/timber#391) after its release 0.5.10,
the one this app pins. So with the bundled Timber the entry is off until a
release with the command is pinned, and CI runs the main process's engine
down the refusal path only. The delete itself was run here against a build of
Timber's main branch (`d1f07de` or later) with its version set to 0.5.11.

- `bun run test tests/branch-menu.test.tsx tests/branch-menu-browser.test.ts tests/delete-branch.test.tsx tests/timber-branch-delete.test.ts tests/branch-delete.test.ts tests/done.test.ts tests/done-sessions.test.ts tests/remotes-section.test.tsx tests/remotes-section-browser.test.ts tests/store.test.ts tests/engine-drift.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/engine-contract/desktop.test.ts tests/commit-graph-browser.test.ts tests/stash-actions-browser.test.ts` and the
  stylesheet, theme, dialog, desktop request, focus, and Timber result and run
  tests: 1064 pass, 1 skip, 1 fail. The failure was
  `tests/commit-graph-browser.test.ts` still pressing End for Show in graph;
  after the fix that file alone: 12 pass, 0 fail.
- The build of Timber main first on `PATH`,
  `bun run test tests/engine-contract/bun.test.ts`: 144 pass, 0 fail,
  `spare` previewed and deleted. With the installed Timber 0.5.10,
  `-t "deleting a branch"`: 3 pass, 0 fail, along the refusal.
- `bun run test:change --quick`: 5526 pass, 8 skip, 0 fail; it left out 636
  files.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:build`:
  no errors.
- `bun run check:fallow:quick`: no issues. `bun run check:audit`: exit 0.
- By eye, in headless Chrome over the mock engine: the menu and the dialog.
- Not tried: Windows, macOS, a desktop build, the full suite.

After the implementation review's fixes (a failed delete no longer notes the
branch as deleted, and words in the dialog):

- `bun run test tests/delete-branch.test.tsx tests/branch-menu-browser.test.ts tests/store.test.ts tests/engine-contract/mock.test.ts`: 285 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
  `bun run check:fallow:quick`: no issues. `bun run check:audit`: exit 0, with
  a duplication warning.

After the rebase onto `0c5cf6f8` (four conflicts, all lists that both sides
added names to):

- The same test files as the first run, with the watch tests: 1147 pass,
  1 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
  `bun run check:fallow:quick`: no issues. `bun run check:audit`: exit 0.
- `bun run check:build` failed on the window's chunk size: 3312.77 kB against
  a limit of 3300. `origin/main` alone builds 3303.27 kB, so it was already
  over; this change adds about 10 kB of its own code. With the limit at 3330:
  no warnings.

CI's first run failed in one shard: `tests/changes-sections-browser.test.ts`
also pressed End for Show in graph. After the fix,
`bun run test tests/changes-sections-browser.test.ts tests/stash-actions-view.test.tsx tests/phone-start-from.test.tsx tests/phone-new-worktree-sources-browser.test.ts tests/remotes-section-browser.test.ts`,
the other files that use the branch rows: 48 pass, 0 fail.

After a second rebase, onto `15143f8e` (no conflicts): the branch menu, delete
branch, Done, store, drift, main and mock contract, changes sections, commit
graph, and remotes browser test files, 661 pass, 1 skip, 0 fail;
`bun run typecheck`, `bun run typecheck:desktop`, `bun run check:fallow:quick`,
`bun run check:audit`, and `bun run check:build` pass.

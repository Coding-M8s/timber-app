# One sidebar arrangement module, out of the window store (issue 1079)

Run on Linux x86_64 with Bun 1.4.5, against the mock engine and fake hosts.
No behaviour changes: the store's existing tests for moves, groups, heard
states, removals, icons, port addresses, tags and default agents pass
unchanged.

## Commands

- Before the change, `bun run test tests/store.test.ts tests/sidebar-changes-store.test.ts tests/sidebar-icons-store.test.ts tests/port-addresses-store.test.ts tests/repository-groups-sidebar.test.tsx`:
  181 pass, 0 fail, across 5 files.
- After the change and the review fixes, `bun run test tests/store.test.ts tests/sidebar-changes-store.test.ts tests/sidebar-icons-store.test.ts tests/port-addresses-store.test.ts tests/repository-groups-sidebar.test.tsx tests/sidebar-icons-ui.test.tsx tests/port-addresses-ui.test.tsx tests/latest-read.test.ts tests/repository-agents.test.tsx tests/worktree-tags-ui.test.tsx tests/saved-setting.test.ts tests/sidebar-arrangement.test.ts`:
  302 pass, 0 fail, across 12 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the 10 changed files.

## What the tests check

- `tests/sidebar-arrangement.test.ts` drives the module through a fake host:
  an old list read, or an old read of one repository, that answers after a
  move keeps the moved order; a state heard during a pending move of the
  list or of a worktree, during a removal, or during another list's read
  waits for it, and a repository that is gone is forgotten once the list is
  read; groups read beside a list are dropped when a state was heard since
  or a change of them is on its way; a change of the groups that failed,
  threw, or was overridden puts back the groups last saved (or last heard)
  and the order before it, a refused place puts back the groups only, and a
  refused name is said under the name field and cleared by the next save; a
  failed move reads the list again and then shows a state heard meanwhile,
  and a move of worktrees that was overridden or threw says why and reads
  that repository again; a change of the groups that shows an order keeps
  it over a list read until the latest such change answered, and leaves
  its groups to a later change on screen; saves run one after another, and of overlapping moves
  only the latest saves.
- `tests/saved-setting.test.ts`: a read that began before a change answered
  is dropped, as is one that answers while a change is on its way or after
  an answer heard another way; a failed change counts as answered; the
  answer is shown in the same step as it is counted, and not when the
  change fails.
- `tests/sidebar-changes-store.test.ts`, `tests/sidebar-icons-store.test.ts`
  and `tests/port-addresses-store.test.ts` pass unchanged. The last two test
  the main process's stores (`src/bun/sidebar-icons.ts`,
  `src/bun/port-addresses.ts`), not the window's, so they had nothing to
  slim to wiring checks and are left as they were; so is the first, which
  checks the window's wiring of `sidebarChanged` already.

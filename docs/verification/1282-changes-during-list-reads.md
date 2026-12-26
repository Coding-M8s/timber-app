# 1282: a change made while the issues board reads a list

Linux x86_64, Bun 1.4.5, Git 2.43.0, Timber 0.5.7.

`tests/issue-board-changes.test.tsx` holds list answers as they were when
asked, against the mock engine. With `src/` as on main, 9 of its 10 tests
failed. The one that passed guards the count of reads and needs no change
on main. With the change, all 10 pass.

```
bun run test tests/issue-board-changes.test.tsx tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/issue-moves-board.test.tsx tests/issue-moves.test.ts tests/issue-assign-view.test.tsx tests/issue-fields-view.test.tsx tests/new-issue-view.test.tsx tests/quick-filters-board.test.tsx tests/custom-filters-board.test.tsx tests/saved-filters-board.test.tsx tests/milestone-board.test.tsx tests/start-work.test.tsx tests/orchestration-board.test.tsx tests/dispatch-dialog.test.tsx tests/store.test.ts
```

The same run also took the other non-browser test files that name the
changed store methods: 1385 pass, 0 fail, 46 files.

```
bun run test tests/issue-moves-browser.test.ts tests/issue-assign-browser.test.ts tests/issue-fields-browser.test.ts tests/new-issue-browser.test.ts tests/issues-board-views-browser.test.ts
```

18 pass, 0 fail.

`bun run typecheck`, `bun run check:fallow:quick`, and
`bunx --no-install fallow audit --base origin/main` pass.

Not run: the desktop app against a real tracker.

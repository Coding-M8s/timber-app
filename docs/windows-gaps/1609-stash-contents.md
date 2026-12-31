# Stashes: see what is inside (issue 1609)

- **Try:** make a stash with `git stash push --include-untracked` holding a changed file, a staged new file, and an untracked file in a folder, and click it under Stashes. All three must be listed and each must open its diff. Drop it in a terminal and click it again.
- **Start at:** `readStashFiles` in `src/mainview/store/commit-graph.ts`, `src/bun/commit-history.ts`
- **Tests that skip Windows:** `tests/commit-history.test.ts` (its real repository tests), `tests/stash-actions-browser.test.ts`

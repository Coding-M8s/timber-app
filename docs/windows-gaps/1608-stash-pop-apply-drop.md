# Stashes: Apply, Pop, and Drop (issue 1608)

- **Try:** Pop, Apply, and Drop on a stash with staged, unstaged, and untracked files. Then Pop over a local change to one of its files, with `core.autocrlf` on: the worktree must be left as it was, the stash's untracked files too.
- **Start at:** `src/bun/stash-actions.ts`, `src/mainview/components/StashActionDialog.tsx`
- **Tests that skip Windows:** `tests/stash-actions.test.ts` (its real repository tests), `tests/stash-actions-browser.test.ts`

# Stash selected files from the Changes view (issue 1607)

- **Try:** Stash on one file and on several, with staged, renamed, deleted, and untracked files, then `git stash pop --index`.
- **Start at:** `src/bun/stash-files.ts`, `src/mainview/components/StashFilesDialog.tsx`
- **Tests that skip Windows:** `tests/stash-files.test.ts` (its real repository tests), `tests/stash-files-browser.test.ts`

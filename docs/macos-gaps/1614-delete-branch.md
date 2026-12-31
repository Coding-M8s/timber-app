# Delete branch from the Branches menu (issue 1614)

Only not tried. It needs a Timber with `branch delete`, newer than 0.5.10.

- **Try:** Delete branch on a merged branch and on one with commits of its own,
  and where the keyboard goes after.
- **Start at:** `src/bun/branch-delete.ts`, `src/mainview/components/DeleteBranchDialog.tsx`

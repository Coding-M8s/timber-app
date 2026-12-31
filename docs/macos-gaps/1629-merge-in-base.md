# Merge in (issue 1629)

- **Try:** "Merge in <base>…" in the worktree menu, the header's More menu, and
  the palette, a merge and a move forward, and a merge that stops on conflicts,
  then Open Changes and Continue. Only not tried.
- **Start at:** `src/mainview/components/MergeDialog.tsx`,
  "Merging the base in" in [Architecture](../architecture.md). The suites in
  `tests/engine-contract/suites/merge.ts` need a Timber with `timber merge`.

# The file tree gets its own module, out of the store (issue 1039)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0. No desktop build and no
browser test were run: the change moves code without a visible change.

## Commands

- `bun run test tests/file-tree-module.test.ts tests/store.test.ts tests/files-panel.test.tsx tests/file-marks-panel.test.tsx tests/file-tree.test.ts tests/file-viewer-module.test.ts`:
  208 pass, 0 fail, across 6 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the 7 changed files.
- Before the change, `bun run test tests/store.test.ts tests/files-panel.test.tsx tests/file-marks-panel.test.tsx tests/file-tree.test.ts tests/file-viewer-module.test.ts`:
  184 pass, 0 fail. The store, Files panel, and marks tests are unchanged
  and still pass, which is the check that nothing visible changed.

## What the tests check

- `tests/file-tree-module.test.ts` (new, 24 tests) drives
  `createFileTree` with a fake engine and plain state, no store: the first
  look reads the worktree's own folder and marks and watches it; nothing
  happens while the store does not attend; the panel hidden watches
  nothing and shown again reads what shows; a worktree whose folder is
  gone; another worktree and back; Show ignored files changed; the same
  worktree listed anew reads only its marks again; the same identity at
  another path starts a new tree and drops the old answer; gone trees are
  forgotten; the watch is told once, and again after it threw; opening and
  closing folders, Collapse all; only the latest answer of a folder lands;
  an answer for a folder closed meanwhile is dropped; a folder gone closes
  and the worktree's own says why; an answer for another worktree's tree at that identity is dropped; a failed read keeps what showed; a new
  file's folders open and are read; the watch's news and a repository's
  change; marks read one at a time, kept on failure, unchanged marks write
  nothing, and an answer for a replaced tree is dropped.
- To see the new tests bite, two checks in the module were removed by hand
  (the closed-folder check in `readFolder`, and the marked-worktree check
  in `followTree`): 8 of the 23 tests then written failed. After the
  review, the worktree checks in `readFolder` and in the marks read were
  removed by hand: the two tests that cover them (another worktree's tree
  at that identity, and a tree replaced while the marks were read) failed,
  and the other 22 passed. The module was restored each time.

## Not tried

- The full suite, the browser tests, and a desktop build. CI runs the full
  suite.

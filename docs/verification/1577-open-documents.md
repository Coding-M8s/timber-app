# 1577: One module for open documents and their unsaved text

Machine: Pop!_OS 24.04 LTS, x86_64, Bun 1.4.5, Git 2.56.1.

No desktop build was made: the change is in the window's store.

## Commands and results

- `bun run typecheck`: passed.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It reports one
  clone group that was there before, between `QuitDialog.tsx` and
  `UnsavedFileDialog.tsx`.
- `bun run check:build`: passed.
- `bun run test tests/agent-row-pick.test.tsx tests/bots-panel.test.tsx tests/changes-conflicts-view.test.tsx tests/changes-panel.test.tsx tests/changes-sections.test.tsx tests/changes-tab.test.tsx tests/chops-panel-edit.test.tsx tests/chops-panel.test.tsx tests/commit-graph-render.test.tsx tests/commit-graph-store.test.ts tests/diff-draft.test.ts tests/diff-edit-browser.test.ts tests/diff-tab.test.ts tests/discard-files-view.test.tsx tests/doc-tabs-module.test.ts tests/doc-tabs-restart.test.ts tests/doc-tabs.test.tsx tests/editor-jumps.test.ts tests/empty-pane-chops.test.tsx tests/file-link-line.test.tsx tests/file-marks-panel.test.tsx tests/file-overlaps.test.tsx tests/files-filter.test.tsx tests/files-panel.test.tsx tests/file-step.test.ts tests/file-viewer-image.test.tsx tests/file-viewer.test.tsx tests/file-view-format.test.ts tests/issue-board-changes.test.tsx tests/markdown-reader.test.tsx tests/markdown-tasks-browser.test.ts tests/open-dialog.test.tsx tests/open-documents.test.ts tests/open-file-disk-format.test.ts tests/open-file-disk.test.tsx tests/open-in-editor.test.tsx tests/pane-saves.test.ts tests/picked-worktrees.test.tsx tests/quick-open.test.ts tests/review-open-store.test.tsx tests/search-files.test.ts tests/session-restore.test.tsx tests/sidebar-changes-store.test.ts tests/side-panel-order-field.test.tsx tests/side-panel-order.test.ts tests/stage-files.test.tsx tests/tab-names-browser.test.ts tests/terminal-path-open.test.ts tests/terminal-paths.test.ts tests/text-editor-navigation.test.ts tests/text-editor.test.tsx tests/two-editors.test.ts tests/uninstall-panel.test.tsx tests/unsaved-tab.test.tsx tests/workflows-panel.test.tsx`: 941 pass, 0 fail, 55 files.

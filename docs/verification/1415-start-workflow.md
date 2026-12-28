# Start a workflow on an existing worktree (issue 1415)

Run on Linux x64 with Bun 1.4.5, Git 2.43, headless Chrome, and WebKitGTK,
over the mock engine:

- `bun run test tests/start-workflow-dialog.test.tsx tests/start-workflow-browser.test.ts tests/webkit-tests.test.ts tests/sync-action-ui.test.tsx tests/workspace-actions.test.ts tests/worktree-menu.test.tsx tests/worktree-menu-parts.test.ts tests/folder-actions-format.test.ts tests/repository-section-parts.test.ts tests/terminal-sessions.test.ts tests/phone-workflows.test.tsx tests/phone-workflows-browser.test.ts tests/phone-action-plan.test.ts tests/phone-actions-browser.test.ts tests/run-setup-dialog.test.tsx tests/dialog-frames.test.ts tests/dialogs-parts.test.tsx tests/dialog-containers.test.tsx tests/open-dialog.test.tsx tests/operation-dialog-parts.test.ts tests/workflows-panel-format.test.ts tests/workflows-panel.test.tsx tests/workflows-browser.test.ts tests/workspace-actions-browser.test.ts tests/folder-actions-browser.test.ts tests/menu-tooltips-browser.test.ts tests/dialog-footer-browser.test.ts tests/open-request.test.ts tests/workflow-agent-session.test.ts tests/engine-drift.test.ts`:
  603 pass, 2 fail. One was a menu expectation in
  `tests/folder-actions-browser.test.ts`, updated (5 pass, 0 fail). The other,
  in `tests/phone-workflows-browser.test.ts`, also failed 6 of 6 runs on a
  clean copy of `origin/main`: it tapped a workflow's row before the list was
  read again. With the test waiting for the row, 6 of 6 runs passed.
- `bun run test:webkit tests/start-workflow-browser.test.ts`: 4 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`: no errors.
- `bunx --no-install fallow audit --base origin/main`: warn, inherited
  findings only.
- A screenshot of the dialog was looked at in headless Chrome.
- After the review's fixes, `bun run test tests/start-workflow-dialog.test.tsx tests/start-workflow-browser.test.ts tests/phone-workflows.test.tsx`:
  35 pass, 0 fail, with typecheck and both fallow checks passing again.

After the rebase onto `main` (issue 1414), the pre-push hook found one more
menu expectation in `tests/worktree-tags-ui.test.tsx`, and CI's `test (8/8)`
found entry lists and key counts in `tests/sync-action-browser.test.ts` and
`tests/worktree-tags-browser.test.ts`. All were updated. Then:

- The 36 test files that open a worktree's menus (`git grep -lE` for
  `worktree-menu`, `workspace-more`, `F10`, `ContextMenu`, `contextmenu`, and
  the two menu builders under `tests/`): 628 pass, 0 fail.
- `bun run test:webkit`: 217 pass, 0 fail.

Not tried: the built desktop app, a real Timber repository, Windows, macOS,
the full suite.

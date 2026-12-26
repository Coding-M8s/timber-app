# 1288: the issues board gets its own module

Linux x86_64, Bun 1.4.5.

`tests/issue-board-session.test.ts` drives the module against the mock
engine with plain holders for the boards and the layout, with no store and
no window: 19 pass. The other board tests are unchanged and are the proof
that the window's board behaves as before.

Unit and component tests, 749 pass, 0 fail, 31 files:

```
bun run test tests/arena-dashboard.test.tsx tests/board-filters-parse.test.ts tests/check-out-pull-request.test.tsx tests/chops-panel.test.tsx tests/command-palette.test.tsx tests/custom-filters-board.test.tsx tests/dispatch-dialog.test.tsx tests/editor-jumps.test.ts tests/issue-assign-view.test.tsx tests/issue-board-changes.test.tsx tests/issue-board-session.test.ts tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/issue-details-view.test.tsx tests/issue-fields-view.test.tsx tests/issue-lists.test.ts tests/issue-moves-board.test.tsx tests/issue-people-parse.test.ts tests/milestone-board.test.tsx tests/new-issue-view.test.tsx tests/orchestration-board.test.tsx tests/orchestrator.test.tsx tests/phone-issue-board.test.ts tests/phone-issue-params.test.ts tests/phone-issue-screens.test.tsx tests/quick-filters-board.test.tsx tests/review-mark-store.test.tsx tests/saved-filters-board.test.tsx tests/saved-filters-parse.test.ts tests/start-work.test.tsx tests/store.test.ts
```

Browser tests, 88 pass, 0 fail, 19 files:

```
bun run test tests/custom-filters-browser.test.ts tests/issue-assign-browser.test.ts tests/issue-details-browser.test.ts tests/issue-fields-browser.test.ts tests/issue-labels-more-browser.test.ts tests/issue-moves-browser.test.ts tests/issues-board-views-browser.test.ts tests/issue-tracking-link-browser.test.ts tests/markdown-tables-browser.test.ts tests/new-issue-browser.test.ts tests/phone-dispatch-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-orchestration-question-browser.test.ts tests/quick-filters-browser.test.ts tests/saved-filters-browser.test.ts tests/screens-desktop-browser.test.ts tests/start-from-browser.test.ts tests/start-work-browser.test.ts tests/worktree-dialog-height-browser.test.ts
```

`bun run typecheck`, `bun run check:fallow:quick`, and
`bunx --no-install fallow audit --base origin/main` pass. That audit, with
coverage estimated, warns on the complexity of `statusesOnBoard`, moved
unchanged from the store. `bun run check:audit`, with coverage measured
after the rebase onto e4c8fb43, finds nothing: 3733 pass, 0 fail, 176 files.

Not run: the desktop app against a real tracker.

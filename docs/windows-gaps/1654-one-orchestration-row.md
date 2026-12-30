# One Orchestration row for every repository (issue 1654)

- **Try:** the count right after a launch, the dashboard and tabs with several
  repositories, a row opening its worktree and Back to Orchestration, and a
  click on a crew notification opening that repository's board.
- **Start at:** `src/mainview/components/OrchestrationScreen.tsx`,
  `src/mainview/orchestration-state.ts`
- **Tests that skip Windows:** `tests/orchestration-board-browser.test.ts`

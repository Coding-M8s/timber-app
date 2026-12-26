# The phone's issues board uses the window's module (issue 1289)

Linux x86_64, Bun 1.4.5.

`tests/phone-issue-board.test.ts` drives the phone's board against the mock
engine, and against the desktop's own handlers. The new test there of an open
issue that no worktree links to fails with `listsFirst` off and passes with it
on. `tests/issue-board-session.test.ts` covers what a host may leave out or
ask for.

`bun run test tests/arena-dashboard.test.tsx tests/arena-issue-suggestions.test.tsx tests/crew-plan.test.tsx tests/custom-filters-board.test.tsx tests/dispatch-dialog.test.tsx tests/issue-assign-browser.test.ts tests/issue-assign-format.test.ts tests/issue-assign-view.test.tsx tests/issue-board-changes.test.tsx tests/issue-board-session.test.ts tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/issue-details-browser.test.ts tests/issue-details-panel.test.ts tests/issue-details-parse.test.ts tests/issue-details.test.ts tests/issue-details-view.test.tsx tests/issue-fields-browser.test.ts tests/issue-fields-format.test.ts tests/issue-fields-view.test.tsx tests/issue-link.test.tsx tests/issue-move-format.test.ts tests/issue-moves-board.test.tsx tests/issue-moves-browser.test.ts tests/issue-moves-parse.test.ts tests/issue-moves.test.ts tests/issues-board-parts.test.ts tests/issues-board-views-browser.test.ts tests/milestone-board.test.tsx tests/new-issue-browser.test.ts tests/new-issue-format.test.ts tests/new-issue-view.test.tsx tests/orchestration-board.test.tsx tests/phone-dispatch-browser.test.ts tests/phone-dispatch-rules.test.ts tests/phone-dispatch.test.tsx tests/phone-issue-board.test.ts tests/phone-issue-params.test.ts tests/phone-issues-browser.test.ts tests/phone-issue-screens.test.tsx tests/phone-issues.test.ts tests/phone-issue-writes-browser.test.ts tests/phone-issue-writes.test.ts tests/plan-limits.test.tsx tests/quick-filters-board.test.tsx tests/saved-filters-board.test.tsx`
before the last two tests were added: 696 pass, 0 fail, 46 files.

After them, `bun run test tests/phone-issue-board.test.ts tests/issue-board-session.test.ts`
and `bun run typecheck` pass.

`bun run check:fallow:quick` finds no dead code. `bunx --no-install fallow audit --base origin/main`
passes, with no issue introduced in the changed files.

Not tried: a real phone, a real tracker, the desktop app, the full suite.

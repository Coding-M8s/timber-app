# Phone: Clean up merged from the header, running on the desktop (issue 1346)

Run on Linux x64 (Pop!_OS, kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, and the
Timber 0.5.7 that `bun run fetch:timber` fetched:

- `bun run test <files>` on these 149 files:
  `tests/adopt-worktree.test.tsx tests/arena-sessions.test.ts tests/base-format.test.ts tests/bot-overview.test.ts tests/branch-status.test.ts tests/chops-panel.test.tsx tests/clean-up-merged-group.test.tsx tests/clean-up-merged.test.tsx tests/clean-up-reviews.test.tsx tests/desktop-requests.test.ts tests/dialogs-parts.test.tsx tests/done-background.test.tsx tests/done-dialog-parts.test.ts tests/done.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts tests/engine-core.test.ts tests/engine-drift.test.ts tests/engine-events.test.ts tests/feedback.test.tsx tests/fetch-store.test.tsx tests/format-split.test.ts tests/format.test.ts tests/mock-slack.test.ts tests/orchestration-board.test.tsx tests/phone-action-params.test.ts tests/phone-action-plan.test.ts tests/phone-actions-browser.test.ts tests/phone-action-screens.test.tsx tests/phone-answer-browser.test.ts tests/phone-answer-screens.test.tsx tests/phone-appearance.test.ts tests/phone-arena-browser.test.ts tests/phone-arena-compare.test.ts tests/phone-arena-params.test.ts tests/phone-arena-screens.test.tsx tests/phone-arenas-real.test.ts tests/phone-attachments-browser.test.ts tests/phone-attachments.test.ts tests/phone-attachment-store.test.ts tests/phone-badge-browser.test.ts tests/phone-bots-browser.test.ts tests/phone-bridge.test.ts tests/phone-chop-params.test.ts tests/phone-chops-browser.test.ts tests/phone-clean-up-browser.test.ts tests/phone-clean-up.test.tsx tests/phone-colors-browser.test.ts tests/phone-color-sheet.test.tsx tests/phone-commit-browser.test.ts tests/phone-commit-screens.test.tsx tests/phone-conflicts-browser.test.ts tests/phone-conflicts.test.ts tests/phone-connection-browser.test.ts tests/phone-connection-log.test.tsx tests/phone-crew-questions.test.tsx tests/phone-crew.test.tsx tests/phone-current-desktop.test.ts tests/phone-demo-engine.test.ts tests/phone-diff-screens.test.tsx tests/phone-direct-screens.test.tsx tests/phone-direct-typing-browser.test.ts tests/phone-dispatch-browser.test.ts tests/phone-dispatch-rules.test.ts tests/phone-dispatch.test.tsx tests/phone-done-discard-taps.test.ts tests/phone-done-discard.test.tsx tests/phone-done-params.test.ts tests/phone-edit-session.test.ts tests/phone-field-size-browser.test.ts tests/phone-files-handlers.test.ts tests/phone-files-params.test.ts tests/phone-files-screens.test.tsx tests/phone-handlers.test.ts tests/phone-history-screens.test.tsx tests/phone-issue-board.test.ts tests/phone-issue-params.test.ts tests/phone-issues-browser.test.ts tests/phone-issue-writes-browser.test.ts tests/phone-issue-writes.test.ts tests/phone-key-row-screens.test.tsx tests/phone-live-browser.test.ts tests/phone-live-changes-browser.test.ts tests/phone-move-browser.test.ts tests/phone-move-rows.test.tsx tests/phone-new-worktree-browser.test.ts tests/phone-new-worktree-sources-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration-question-browser.test.ts tests/phone-orchestration.test.tsx tests/phone-order-params.test.ts tests/phone-page-browser.test.ts tests/phone-pinch-browser.test.ts tests/phone-places-browser.test.ts tests/phone-plan-limits.test.ts tests/phone-protocol.test.ts tests/phone-pull-request-browser.test.ts tests/phone-reconnect.test.ts tests/phone-removal.test.ts tests/phone-remove-with-sessions.test.ts tests/phone-repositories-browser.test.ts tests/phone-repositories.test.ts tests/phone-repository-screens.test.tsx tests/phone-row-layout-browser.test.ts tests/phone-rows.test.tsx tests/phone-samples.test.ts tests/phone-save-if-unchanged.test.ts tests/phone-secure.test.ts tests/phone-setup-waits.test.ts tests/phone-sideways-browser.test.ts tests/phone-sideways.test.ts tests/phone-socket-engine.test.ts tests/phone-start-from.test.tsx tests/phone-switch.test.ts tests/phone-terminal-links-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-upload-ledger.test.ts tests/phone-upload-params.test.ts tests/phone-wake-browser.test.ts tests/phone-wake-params.test.ts tests/phone-watch-params.test.ts tests/phone-workflows-browser.test.ts tests/phone-workflows.test.tsx tests/phone-write-params.test.ts tests/phone-writes.test.ts tests/picked-worktrees.test.tsx tests/pull-request-markers.test.tsx tests/removals.test.ts tests/repository-groups-sidebar.test.tsx tests/repository-menu-format.test.ts tests/repository-menu.test.tsx tests/row-lead-format.test.ts tests/row-progress.test.tsx tests/stacked-start-window.test.tsx tests/store-phone-removals.test.ts tests/store-state.test.ts tests/store.test.ts tests/terminal-sessions.test.ts tests/theme-apply.test.ts tests/theme-files.test.ts tests/theme-format.test.ts tests/theme-maker.test.tsx tests/theme-section-parts.test.ts tests/theme.test.ts tests/timber-release.test.ts tests/worktree-row.test.tsx tests/worktree-tags.test.ts`.
  2714 pass, 1 skip, 0 fail.
- Among them, `tests/phone-removal.test.ts` removes several worktrees through
  the desktop's queue with the real Timber on a temporary repository: each
  ticked one goes with its own preview, and one changed after its preview, one
  with unsaved text in the desktop's window, and one with an unknown preview
  are kept, each with its reason.
- `tests/phone-clean-up-browser.test.ts` in headless Chrome, at 320 pixels wide,
  upright and sideways: the header button is at least 44 by 44px beside a long
  repository name, a tap while the permission is off says why, Remove closes the
  sheet, rows say what waits and goes, and one message sums up at the end.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: 7249 tests pass, 0 fail, and no introduced issues.
- Not tried: a real phone, the built desktop app, Windows, macOS, and the full
  suite.

## After the rebase onto issues 1342, 1223, and 1219

Issue 1223 turns the phone permissions on by default, so one test here now
turns "Allow Done and Discard from phones" off itself.

- `bun run test <files>` on the files above and the test files those three
  changes touched, 173 in all: 3331 pass, 3 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: 7252 tests pass, 0 fail, and no introduced issues.

## After a second rebase, onto issues 1335 and 1341 and the Windows links change

- `bun run test <files>` on those 173 files and the test files the three changes
  touched, 184 in all: 3615 pass, 3 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: 7270 tests pass, 0 fail, and no introduced issues.

## After CI's first run

CI found two things the runs above did not. `bun run typecheck` does not read
`src/bun/index.ts`, which lacked an import of `PERMISSION_REFUSED`: a phone's
removal with the permission off would have thrown instead of saying so. The kept
screenshot of the phone's Workspace list did not show the header button.

- `bun run typecheck:desktop`: no errors.
- `bun run fetch:chrome`, then `TIMBER_UPDATE_SCREENS=1 bun run test
  tests/screens-phone-browser.test.ts`: `tests/screens/phone-workspace.png`
  written anew. Seen: the only change is the button on a repository's header.
- `bun run test tests/screens-phone-browser.test.ts
  tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts`:
  32 pass, 0 fail.

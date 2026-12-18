# Engine events derive from one map, on the window side (issue 1033)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine and
the desktop engine's event part. No send in `src/bun/index.ts` changed: the
payloads on the wire keep their shapes.

## Commands

- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: `electrobun prepare` completed, then no
  errors.
- `bun run test tests/engine-events.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts tests/desktop-requests.test.ts tests/mock-terminals.test.ts tests/mock-slack.test.ts tests/mock-chops.test.ts tests/store.test.ts tests/slack-setup.test.ts tests/session-naming.test.ts`:
  230 pass, 0 fail.
- The test files that subscribe to an event or act one out on the mock:
  `bun run test tests/agent-status.test.tsx tests/app.test.tsx tests/arena-sessions.test.ts tests/arenas-view.test.tsx tests/backups-store.test.tsx tests/bot-runner-browser.test.ts tests/bots-browser.test.ts tests/bots-panel.test.tsx tests/changes-quiet-browser.test.ts tests/changes-quiet-long-browser.test.ts tests/changes-tab.test.tsx tests/chop-run.test.tsx tests/chops-panel-edit.test.tsx tests/chops-section.test.tsx tests/fetch-store.test.tsx tests/fetch-triggers.test.ts tests/file-marks-panel.test.tsx tests/files-panel-browser.test.ts tests/jump-focus-browser.test.ts tests/mock-announce-changes.test.ts tests/mock-sidebar-changes.test.ts tests/phone-action-plan.test.ts tests/phone-demo-engine.test.ts tests/phone-mock.test.ts tests/phone-setup-waits.test.ts tests/phone-socket-engine.test.ts tests/picked-worktrees.test.tsx tests/repository-agents.test.tsx tests/review-link-store.test.tsx tests/row-activity-marks-browser.test.ts tests/row-activity-marks.test.tsx tests/session-restore.test.tsx tests/sidebar-changes-store.test.ts tests/sidebar-reveal.test.tsx tests/slack-items.test.ts tests/sleep-window.test.tsx tests/terminal-sessions.test.ts tests/timber-release.test.ts tests/worktree-handoff-store.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/mock.test.ts`:
  799 pass, 0 fail.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No
  introduced issues in 24 changed files". It warns of
  complexity and duplication in `mock.ts`, `mock-terminals.ts`, and
  `mock-slack.ts`, all in lines this change does not touch.

## Checked by hand

- The typecheck fails when an engine leaves the events out: with
  `...subscriptions` taken out of the mock engine and `...events.subscriptions`
  out of `createDesktopEngine`, `bun run typecheck` failed in both files
  (TS2740 and TS2322, the `on*` members missing from `Engine`). Restored, it
  passed again.

## Changed on purpose

- The mock copies an event's payload once where it tells it, so every
  listener of one event gets the same copy. Before, the sidebar, fetch, shown
  file, handoff, phone, and Slack events gave each listener its own copy.
  The tests above found nothing that changes a payload it hears.
- The mock's chops event now reads its listeners when the microtask runs,
  not when the file was set.

## Not tried

The full suite, the desktop app (`bun run dev`), Windows, and macOS.

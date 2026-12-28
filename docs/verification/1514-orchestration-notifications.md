# Orchestration: mute workers' notifications and notify when the person is needed (issue 1514)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7 (bundled with the
built app), and Google Chrome for Testing 159.0.8154.112 (the pinned one):

- `bun run test` on these files: 1582 pass, 0 fail.
  tests/agent-status.test.tsx tests/alert-actions.test.ts tests/bot-overview.test.ts tests/bot-runner.test.ts tests/check-return.test.ts tests/crew-notices.test.ts tests/crew-notifications.test.ts tests/crew-plan-runner.test.ts tests/crew-race.test.ts tests/crew-watch.test.ts tests/desktop-app-support.test.ts tests/desktop-requests.test.ts tests/dispatch-plan-wiring.test.ts tests/engine-contract/desktop.test.ts tests/engine-core.test.ts tests/engine-events.test.ts tests/kept-sessions.test.ts tests/listing-pace.test.ts tests/mock-orchestration.test.ts tests/mock-slack.test.ts tests/on-screen.test.ts tests/orchestration-wiring.test.ts tests/orchestrator-switch.test.tsx tests/phone-live-browser.test.ts tests/phone-live-changes-browser.test.ts tests/phone-pairing.test.ts tests/phone-push-notice.test.ts tests/phone-push-state.test.ts tests/phone-push.test.ts tests/phone-sw-badge.test.ts tests/ports.test.ts tests/preferences.test.ts tests/refresh-policy.test.ts tests/session-host-alerts.test.ts tests/session-host.test.ts tests/session-layout.test.ts tests/session-restore.test.tsx tests/session-sleep.test.ts tests/settings-notifications-browser.test.ts tests/settings-search-format.test.ts tests/status-alerts.test.ts tests/status-hooks.test.ts tests/status-hooks-ui.test.tsx tests/store.test.ts tests/terminals-kept.test.ts tests/terminals.test.ts tests/watched-attention.test.ts
- `bun run test tests/settings-buttons*browser.test.ts tests/screens-settings-browser.test.ts`,
  and `bun run test:screens:update tests/screens-settings-browser.test.ts`
  for the one kept image the new switch changes (`settings-notifications.png`).
  The first command then passed: 53 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: nothing introduced.
- `bun run check:build`: passed.
- The test of the orchestrator switch was also run with the switch guard
  taken out of the wiring, and failed as it should.

Tried in a development build under `xvfb-run`, in a sandbox home, with a
notification server of our own on a private session bus, and a task outside
the plan already saved for the repository:

- At start, one notification showed: "The orchestrator asks to start another
  task", "In sample: GH-12: It is not in the approved plan."
- Invoking its action opened the repository's Orchestration board.

Not tried:

- A real agent in a crew run: that a waiting `timber crew ask` or
  `timber crew wait` leaves a session Working, and a real worker's muted
  Done. The mock engine's tests cover the muting.
- A phone, and iPhone or Android push delivery.
- Sounds.
- Windows, macOS, and the full suite.

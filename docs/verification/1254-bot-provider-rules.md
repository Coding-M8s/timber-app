# Bots follow the provider rules (issue 1254)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/bot-runner.test.ts tests/bots.test.ts tests/slack-events.test.ts tests/slack-items.test.ts tests/mock-slack.test.ts tests/slack-answer.test.ts tests/slack-socket.test.ts tests/slack-format.test.ts tests/agent-registry.test.ts tests/orchestration-board.test.tsx tests/bots-panel.test.tsx tests/bot-runner-browser.test.ts tests/bots-browser.test.ts tests/phone-bots.test.tsx tests/bot-overview.test.ts tests/engine-drift.test.ts tests/bot-lifecycle.test.ts tests/agent-rules.test.ts tests/dispatch-offer.test.ts`: 584 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0 (warnings on
  inherited findings only).
- `bun run test tests/screens-settings-browser.test.ts`: the kept screen
  `settings-orchestration` differs, since the Provider rules group's words
  changed. It is updated from CI's image, as local Chrome draws differently.

Read on 2026-12-26 for the Slack question, quoted in
[the architecture](../architecture.md#slack): Anthropic's Claude Code legal
page and Consumer Terms (effective 2025-10-08).

Not tried: a real Slack workspace, a real agent, the desktop build, Windows,
macOS, the full suite.

CI, first run: `settings-orchestration` failed as expected and its kept image
was copied from the run's `screen-diffs-4` artifact. One test in
`tests/terminal-find-browser.test.ts`, which this change does not touch, also
failed; `bun run test tests/terminal-find-browser.test.ts` passes here: 22
pass, 0 fail.

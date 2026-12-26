# Answer a `timber crew ask` question on its card (issue 1235)

Run on Linux x64 with Bun 1.4.5, the bundled Timber 0.5.7, Chrome for the
browser tests, and Claude Code 2.1.358.

- `bun run test tests/crew.test.ts tests/terminals-kept.test.ts tests/terminals.test.ts tests/terminal-sessions.test.ts tests/session-host.test.ts tests/handoffs.test.ts tests/host-protocol.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-drift.test.ts tests/engine-core.test.ts tests/orchestration-board.test.tsx tests/orchestrator.test.tsx tests/worker-groups.test.ts tests/store.test.ts tests/phone-orchestration.test.tsx tests/orchestration-crew-browser.test.ts tests/orchestration-question-browser.test.ts tests/orchestration-board-browser.test.ts tests/webkit-tests.test.ts tests/screens-settings-browser.test.ts`:
  960 pass, 1 skip, 0 fail. `tests/crew.test.ts` includes `timber crew ask`
  of the bundled Timber: answered and printed, interrupted and gone from the
  card, and answered after a restart.
- `bun scripts/test-desktop.ts`: `tests/desktop-restart.test.ts`
  2 pass, `tests/desktop-panes.test.ts` 3 pass.
- `tests/screens/settings-orchestration.png` was taken again, as the group's
  text now says what turning Orchestration off does to `timber crew ask`.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warnings only.
  No dead code or duplication introduced.

## Tried in the built app

A development build under `xvfb-run`, with a sandbox home and repository, and
the real Claude Code against a local stand-in for the API, which had it run
`timber crew ask question.md`. Kept sessions on, then off.

- A kept session in a worktree with no issue: the Orchestration row counted 1
  and the card showed the question, its two choices, and the field.
- Quit keeping sessions: the crew folder held only the request. Relaunched:
  the question was on the card again, the "3000" button answered it, and the
  agent got `3000` and "Answered by the person in the Timber app."
- An ordinary session in the primary checkout: the question was on the
  orchestrator's tile. Escape in the terminal: the tile said the agent was not
  waiting, and about 30 seconds later the question left. Asked again, a typed
  answer and Enter reached the agent.

The first run found that the app's own engine parts lacked the crew
(`bun run typecheck` does not cover `src/bun/index.ts`; `typecheck:desktop`
does), so an answer was never written. Fixed before the runs above.

## Not tried

Codex for real (its start arguments are tested with a stand-in), macOS,
Windows (gets no crew folder), a session host of an older version (the folder
reaches it as any environment variable), and the full suite.

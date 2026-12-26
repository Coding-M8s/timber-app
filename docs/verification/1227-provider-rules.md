# Provider rules: what each agent may do by itself (issue 1227)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.6, and Google
Chrome 151.0.7922.137, on 2026-12-26.

## Sources read

Each provider's own page, read on 2026-12-26 for the registry's records:

- <https://code.claude.com/docs/en/legal-and-compliance>: an end user may sign
  in to the unmodified Claude Code with their own subscription, also where a
  platform hosts it.
- <https://www.anthropic.com/legal/consumer-terms> (effective 2025-10-08):
  section 3 bars automated access except with an API key or where Anthropic
  permits it.
- <https://openai.com/policies/terms-of-use/> (effective 2026-01-01): nothing
  about an unattended Codex CLI.
- <https://cursor.com/acceptable-use-policy> (updated 2026-08-11): bars access
  "through automated or non-human means", with no exception for its CLI.
- <https://antigravity.google/terms>, item 6: running the unmodified
  Antigravity through its supported interfaces is permitted; making it a raw
  model proxy for an external agent loop is not.
- <https://opencode.ai/docs/providers/>: API keys, local models, OpenCode's own
  models, a ChatGPT sign-in, a Copilot sign-in, and a Claude Agent provider
  that runs Claude Code with the person's Claude login.
- <https://opencode.ai/legal/terms-of-service> (effective 2026-11-25), for
  OpenCode's hosted models: no clause names another program driving OpenCode.
  General clauses bar extracting output "automatically or programmatically" and
  "processes that run or are activated while you are not logged into the
  Services". The open source program's license was not read.
- <https://github.blog/changelog/2026-01-16-github-copilot-now-supports-opencode/>:
  Copilot subscriptions are supported in OpenCode; nothing about unattended use.
- <https://x.ai/legal/terms-of-service> and xAI's acceptable use policy:
  **not read**. The site refused the request (HTTP 403), so Grok Build's record
  says it is not read and it is by hand only.

## OpenCode's status command

OpenCode 2.4.1, `opencode auth list --format json`, in an empty home folder:
printed `[]`, also with a made-up `ANTHROPIC_API_KEY` set, and left a
background `opencode serve --service` running (stopped by its process id). So
the app does not run it, and asks the person how OpenCode signs in.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0; dead code 0,
  complexity 0, duplication 0. One advisory styling warning, a `font-size` in
  `src/mainview/styles.css` that this change did not touch: the added import
  moved its line.
- `bun run test` with these files under `tests/`: 1867 pass, 0 fail.

```text
agent-conversations.test.ts agent-icon.test.tsx agent-marks-browser.test.ts
agent-registry.test.ts agent-row-pick.test.tsx agent-rules.test.ts
agent-sign-in-login.test.tsx agent-sign-in.test.tsx agent-status.test.tsx
agents.test.tsx agent-usage-key.test.ts agent-usage-parse.test.ts
arenas-parse.test.ts changes-sections.test.tsx chop-options.test.ts
chop-order.test.tsx chop-sounds.test.tsx chops-parse.test.ts
clean-up-merged-group.test.tsx clean-up-reviews.test.tsx
dialog-frames.test.ts dispatch-dialog.test.tsx dispatch-runner.test.ts
done-review.test.tsx editor-launch.test.ts editor-session.test.ts
editor.test.ts engine-core.test.ts engine-drift.test.ts
fetch-setting.test.ts fetch-triggers.test.ts file-tree-module.test.ts
generate-text.test.ts idle-sleep.test.ts kept-agents.test.ts
launch-listing.test.ts merged-name.test.ts multiplexers.test.tsx
opencode-status-hook.test.ts orchestration-board-browser.test.ts
orchestration-board.test.tsx phone-agent-question.test.ts
phone-handlers.test.ts phone-live-changes-browser.test.ts
phone-screens-browser.test.ts plan-limits.test.tsx preferences.test.ts
pull-confirm-setting.test.ts restart-prompt.test.tsx restart.test.ts
reviews-group.test.tsx review-text-size.test.ts
screens-settings-browser.test.ts session-naming.test.ts
settings-buttons-browser.test.ts settings-buttons-dark-browser.test.ts
settings-buttons-dark-wide-browser.test.ts
settings-buttons-light-browser.test.ts
settings-buttons-light-wide-browser.test.ts settings-layout-browser.test.ts
settings-search-browser.test.ts settings-search-format.test.ts
settings-search-view.test.tsx settings.test.ts shell.test.ts
shortcuts.test.ts side-panel-order.test.ts slack-answer.test.ts
status-hook-files.test.ts status-hooks.test.ts status-hooks-ui.test.tsx
store.test.ts terminal-appearance.test.tsx terminals.test.ts
terminal-widths.test.ts theme-files.test.ts theme.test.ts
timber-choice.test.ts workflows-panel.test.tsx worktree-tags.test.ts
zoom.test.ts
```

- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`
  wrote the one screen that moved, `settings-orchestration.png`, which was
  looked at.

## After review

Wording changed (the rule says "May", OpenCode's own-models reason, the note
under "What these rules cover"), and each card's rule and hint are now tied to
their controls. Then:

- `bun run typecheck`, `bun run check:fallow:quick`, and the fallow audit: as
  above.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts`:
  20 pass, the one screen written again.
- `bun run test` with `agent-rules`, `agent-registry`, `preferences`,
  `orchestration-board`, `orchestration-board-browser`,
  `settings-search-format`, `settings-search-browser`, the five
  `settings-buttons*-browser`, and `screens-settings-browser` test files: 213
  pass, 0 fail.

## Not tried

- macOS and Windows.
- The full suite, which CI runs.
- The built desktop app.
- An agent being refused in use: nothing calls the check yet but Settings.

# Drop Gemini CLI, which is deprecated (issue 1061)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against temporary home
folders and the mock engine. Gemini CLI itself was not installed or run: its
old entries were written into temporary settings files as an earlier version
of the app wrote them.

## Commands

- `bun run test` with the 41 test files the change edits or adds, plus
  those that read the registry, the status hooks, or the kept sessions
  (agent-icon, agent-marks-browser, agent-registry, agent-resume,
  agent-row-pick, agent-sign-in, agent-skill, agent-skill-ui, agents,
  agents-section-parts, agent-usage-parse, app-shell, arenas, arenas-parse,
  arenas-view, commit-attribution, copy-on-select, generate-store,
  generate-text, kept-agents, mock-arenas, mock-status-hooks,
  no-agent-credentials, opencode-status-hook, phone-appearance, plan-limits,
  rebase-dialog-parts, retired-hook, saved-sessions-parse,
  send-prompt-dialog-parts, session-host, session-host-alerts,
  session-layout, sleeping-row-marks, status-files, status-hook-files,
  status-hooks, status-hooks-ui, store, terminals, and the rest of that list
  under `tests/`): 1212 pass, 0 fail, across 41 files.
- `bun run test` with 23 more files that name the registry, its presets, the
  agent icon, or the status hooks: 479 pass, 0 fail.
- `bun run test tests/setup-wizard-fields.test.tsx`: failed first, as its
  recorded markup still held the Gemini preset button; with that button taken
  out of `tests/fixtures/setup-wizard-fields/markup.json`, 1 pass, 0 fail.
- `bun run test` with the 263 non-browser test files that import the agent,
  arena, session, settings, or app modules: 5379 pass, 0 fail.
- `bun test tests/agent-marks-browser.test.ts`: 5 pass, 0 fail, in the test
  browser, with the gradient check gone.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict pass,
  nothing introduced. The first run warned of a 9-line clone (the dialog's
  open effect, shared with the status hook dialog, now `useModalOnShow`) and
  one function's complexity (`removeRetiredFound`, split): both fixed before
  the run above.

## What the tests check

- `tests/agent-registry.test.ts`: no row, preset, or arena tool for Gemini
  CLI; `gemini` is no agent's executable, and a session that reports app
  `gemini` gets no mark. Antigravity CLI's row (executables, sign-in command,
  usage command, mark, arena tool) is pinned as it was.
- `tests/agent-row-pick.test.tsx`, `tests/agent-resume.test.ts`,
  `tests/agent-sign-in.test.tsx`: a `gemini` command is not recognized,
  starts as typed, and is never asked whether it is signed in.
- `tests/status-hooks.test.ts`: `hookedAgent("gemini")` is null, and a line
  from an old entry maps to no state. `planRetiredGeminiHook` finds the
  app's definitions by their command and takes out only those: other keys,
  another tool's hooks, Gemini CLI's own hook settings, and another command in
  a shared definition stay; `hooks` goes when only the app's were in it; a
  file of only the app's goes; a second plan finds nothing. Comments or a
  value a rewrite would change are found but never written; a file Gemini CLI
  could not read offers nothing.
- `tests/status-hook-files.test.ts`, in temporary home folders: a saved
  Gemini CLI row has no agent and no hook. `retired()` lists only the app's
  entries, never the rest of the file, and reading writes nothing.
  `removeRetired()` writes the file without them, keeps its mode and the
  status-hook script, and a second call refuses with nothing written. A file
  that changed after it was shown, one with comments, and one that is a link
  are not written. A file left empty is deleted, its folder kept. Files under
  `~/.gemini/antigravity-cli` are byte for byte the same after. Windows offers
  and writes nothing.
- `tests/status-files.test.ts`: in a real session, an old entry's command
  prints nothing and sets no status.
- `tests/retired-hook.test.tsx`: the banner's and dialog's words; with the
  mock engine, the store finds the entries at start, the banner shows,
  Remove refuses a file changed since it was shown, then takes the entries
  out, and Later hides the banner without writing.
- `tests/kept-agents.test.ts`: a session the host kept through the upgrade
  loses `gemini` as its program, typed agent, ended agent, and resumable
  agent, and keeps every agent still known.
- `tests/arenas-parse.test.ts`, `tests/arenas-view.test.tsx`: Timber's
  recorded tool list still holds `gemini`, but it is not offered and has no
  mark; a request naming it is refused, and a saved preset still passes.

## Left as it was, and why

- `src/shared/attribution.ts` keeps `gemini`, though the issue names the
  file: it finds AI coauthor trailers in commits and text, not agents of the
  registry, and Google's Gemini assistant still writes them (AGENTS.md,
  Commit hygiene). `src/shared/agent-usage.ts` and the mock's usage keep
  Antigravity's "Gemini Models" group, which the issue says must not change.
- `retiredStatusHook` and `removeRetiredStatusHook` have no case in
  `tests/engine-contract/`: they are answered by `createStatusHookFiles`,
  which needs a home folder of its own and is not one of the parts of
  `createEngineCore`, as none of the status hook requests are yet. Both
  engines are tested on their own: the main process's in temporary home
  folders (`tests/status-hook-files.test.ts`), the mock's through the store
  (`tests/retired-hook.test.tsx`).

## After the review

- Retired entries are matched by the script's path and the agent `gemini`,
  so an entry of the app's for another agent in that file stays.
  `bun run test tests/status-hooks.test.ts tests/status-hook-files.test.ts tests/retired-hook.test.tsx`:
  57 pass, 0 fail. `bun run typecheck`: no errors.

## CI

- The first run failed `tests/screens-settings-browser.test.ts`,
  "Settings, agents": 3243 pixels changed, all in the row of presets, where
  "Add Gemini CLI" is gone and the buttons after it move left. Meant: the kept
  image `tests/screens/settings-agents.png` is now CI's `settings-agents.now.png`
  from the `screen-diffs-3` artifact. The `check` job failed only because a
  test job did.

- The second run passed every job but `test (5/5)`, where two editor tests
  in the browser failed on timing (51 ms against a limit of 50, and a caret
  wait): the change does not touch the editor.
- Rebased onto issue 348's sign-in through the agent's own login: its tests
  named Gemini CLI as the agent with no login; they now name GitHub Copilot
  CLI. `bun run test tests/agent-sign-in-login.test.tsx tests/agent-sign-in.test.tsx tests/agent-registry.test.ts tests/plan-limits.test.tsx tests/terminals.test.ts tests/retired-hook.test.tsx tests/status-hooks-ui.test.tsx tests/agent-sign-in-browser.test.ts tests/screens-settings-browser.test.ts`:
  325 pass, 0 fail. `bun run typecheck`: no errors.

## Not tried

- Gemini CLI itself, and a real upgrade from a build that had written the
  entries: the entries were written by the tests as that build wrote them.
- The desktop build, the banner in the running app, macOS, and Windows.
- The full suite, which CI runs.

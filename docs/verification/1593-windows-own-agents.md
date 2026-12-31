# Workflow and arena agents asleep on Windows (issue 1593)

Run on Windows 11 x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1, the Timber
bundled with the installed app (0.5.10), Claude Code 2.1.358 (the native
`claude.exe`), and Codex CLI 0.166.0 (the standalone install). This builds on
the Windows process reading of issue 1592 and changes no source file: the
session layout already asks `readWindowsForeground` for the session's own
process, and on Windows the app starts a workflow's or an attempt's agent
as that process in ConPTY.

## Tests

- `bun run test tests/windows-own-agents.test.ts tests/windows-foreground.test.ts tests/windows-processes.test.ts tests/session-layout.test.ts tests/session-sleep.test.ts`:
  122 pass, 87 skip, 0 fail.
- `tests/windows-own-agents.test.ts` (new, Windows only) starts, through the
  app's `createTerminalSessions` in a real ConPTY, an arena attempt and a
  workflow's own command whose agent is a copy of `PING.EXE` named
  `codex.exe`. With `createSessionLayout` and `readWindowsForeground`: the
  session's pid is the agent's own process, read with its file, arguments,
  and folder; the attempt sleeps only with `attempts`, as its agent typed,
  in the conversation the search found in its worktree, and its process
  ends once its chip closes; the workflow's agent sleeps by hand with its
  chip's name; at quit each is saved as its agent typed, the attempt under
  its label, the workflow's under its chip's name.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 5 changed files.

## By hand, with real agents

Two Bun scripts outside the repository drove the app's own parts, as
`src/bun/index.ts` wires them, in a new Git repository in the temporary
folder: `createTerminalSessions` (node-pty's ConPTY), `createSessionLayout`
with the app's conversation lookups and `readWindowsForeground`,
`createSessionSleep`, and for arenas `createArenaCommands` with the bundled
Timber, so an attempt's command came from `timber __app-arena launch`. The
arena was made with `timber arena new demo --tool claude --tool codex
--prompt "Reply with only the word hi, and do not use any tools."
--no-agent --no-editor`. Each agent was answered its folder question, and
asked to answer "hi". Starting again used the request the window sends for
a sleeping chip (`savedRequest`). Not run through the window.

- **The session's process.** For each workflow and attempt session, the
  session's pid was the agent itself: `claude.exe` (its real path under
  `.local\bin`) or `codex.exe` (its real path the release under
  `.codex\packages\standalone`), in the worktree's folder.
- **A workflow's own Claude Code** (`claude "<prompt>"`, which the app
  started with `--session-id`): `sleepable` gave no reason, it slept as
  `{"kind":"terminal","name":"loop-review","typed":{"program":"claude","executable":"claude","conversation":"348bb1b3-..."}}`,
  its process was gone, and Start ran `claude.exe --resume 348bb1b3-...`,
  which showed the prompt and "hi". Before the folder question was
  answered, it stayed running with "It runs the loop-review workflow's own
  command, and Timber could not find that agent's conversation.", as on
  Linux.
- **A workflow's own Codex** (`codex -c check_for_update_on_startup=false
  -c 'projects."<repo>".trust_level="trusted"'`, with no prompt, since a
  prompt among a workflow's arguments keeps the search from being trusted,
  as on Linux; the prompt was typed): `sleepable` gave no reason, it slept
  as `{"kind":"terminal","name":"loop-review","typed":{"program":"codex","executable":"codex","conversation":"01a2ccf1-..."}}`,
  found by the search, whose rollout is in the worktree's folder and holds
  "hi", and Start ran `codex.exe resume 01a2ccf1-...` named loop-review.
  Codex offered its update first there. In runs where Codex quit at its
  folder question, the chip had gone on as PowerShell, and slept as a
  shell, as on Linux.
- **Keep, Claude Code the winner.** Both attempts ran. Keep's order
  (`sleepWinner` in `src/mainview/store/arena-sessions.ts`): the winner's
  session slept with `attempts` and the worktree's snooze, as
  `{"kind":"terminal","typed":{"program":"claude","executable":"claude","conversation":"29a39523-..."}}`,
  found by its process; `arenas.pick` with `takeName` then ended the other
  attempt's session and Timber moved the winner to `repo-worktrees\demo`
  (`picked`). The saved session moved there (`move`), and Start ran
  `claude.exe --resume 29a39523-...` in the new folder, which showed the
  answer "hi". The chip keeps no name, as on Linux.
- **Keep, Codex the winner.** The same, found by the search:
  `codex.exe resume 01a2ccdd-...` in `repo-worktrees\demo`. That rollout's
  folder is the attempt's old one and holds the answer "hi". Codex first
  offered its update there, so its screen was not read.
- **Quit with both attempts running.** `save()` wrote
  `{"kind":"terminal","name":"claude-1","typed":{"program":"claude",...,"conversation":"413855e7-..."}}`
  and `{"kind":"terminal","name":"codex-1","typed":{"program":"codex",...,"conversation":"01a2cce2-..."}}`.
  After every session was killed and a new layout read the file, Start ran
  `claude.exe --resume 413855e7-...` and `codex.exe resume 01a2cce2-...`
  (after "Skip" on Codex's update offer), named claude-1 and codex-1, and
  each showed its earlier answer "hi".
- **Following Claude Code's `/clear`** (issue 761), for a Claude Code from
  its row in Settings: started with `--session-id f65d1546-...`, sent a
  prompt, `/clear`, and a second prompt. Claude Code's own record for its
  process (`sessions\<pid>.json`) then named `16ceda17-...`, and the save
  at quit wrote `{"kind":"agent","agent":"Claude Code","conversation":"16ceda17-..."}`,
  the conversation that holds the second prompt and its answer.

## Not tried

- The built app's window: the chips' Sleep and Start, Keep from the arena's
  dashboard, and quitting the app.
- A workflow command that is a program starting the agent as its child.
  Read from code: only the session's own process is read, so such an agent
  is not found and stays running with the workflow's reason. On Linux such
  a wrapper execs the agent in its place, so it is found there. Left for its
  own issue.
- The `Bun.Terminal` fallback, other agents of the registry, Windows on Arm.
- Linux and macOS: no source changed, and the new test skips there.

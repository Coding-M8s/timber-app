# Agents typed into a terminal on Windows (issue 1592)

Run on Windows 11 x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1, Windows
PowerShell 5.1, Claude Code 2.1.358 (`C:\Users\<me>\.local\bin\claude.exe`,
the native install), and Codex CLI 0.166.0 (the standalone install), with
some 370 to 440 processes running.

## Tests

- `bun run test tests/windows-processes.test.ts tests/windows-foreground.test.ts tests/foreground.test.ts tests/typed-watch.test.ts tests/typed-agent.test.ts tests/session-layout.test.ts tests/session-layout-lost.test.ts tests/session-layout-panes.test.ts tests/session-layout-running.test.ts tests/session-layout-split.test.ts tests/agent-conversations.test.ts tests/agent-conversations-split.test.ts tests/engine-drift.test.ts`:
  345 pass, 112 skip, 1 fail. The failure was the time limit of "300 files
  of 20 KB first lines, 150 in range, are searched within the budget" in
  `tests/agent-conversations.test.ts` (735 ms against 400) while other
  test runs loaded the machine. `bun run test tests/agent-conversations.test.ts`
  alone: 57 pass, 0 fail, with and without this change.
- The real Windows suite of `tests/windows-processes.test.ts` runs a copy of
  `PING.EXE` named `claude.exe` from PowerShell, with a working folder and an
  environment variable of its own, reads it back in full, finds it as the
  typed Claude Code, and finds nothing in front of PowerShell once it is
  killed. It runs on Windows only.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run test tests/windows-processes.test.ts`: 17 pass, 0 fail (the parsing of what the system's calls fill in is tested with made buffers, on every system).

## By hand, with real agents in a real ConPTY

Each check was a short Bun script, outside the repository, that starts
`powershell.exe -NoLogo` through `startPseudoTerminal` (node-pty's ConPTY, as
the app does), types into it, and reads with this change's code.

- **The mark.** With `createWindowsForegroundWatch` and `typedAgent`, as the
  typed watch does: at the prompt nothing was in front of PowerShell. After
  typing `claude`, the tree was `claude.exe` (parent: the PowerShell pid) and
  the MCP servers Claude Code started under it, and `typedAgent` gave
  `claude`, executable `claude`, with the pid of `claude.exe`. After Ctrl+C
  three times, nothing again. The same with `codex`: one `codex.exe`, whose
  real path is the release under `.codex\packages\standalone`, gave
  `codex`, and nothing after it quit. The PowerShell pid is the session's
  pid, as the app records it.
- **Claude Code's own record.** For three running Claude Code processes,
  `procStart` in `<config>\sessions\<pid>.json` equaled the creation time
  the list reads (for example `134431442832618670`), and `cwd` equaled the
  folder read from the process parameters, without its last backslash. So
  `claudeConversationOfProcess` finds the conversation by its process.
- **The save at quit.** `createSessionLayout` with the app's conversation
  lookups and `readWindowsForeground`, given one Terminal chip whose pid was
  the PowerShell, after typing the agent and one prompt ("Reply with only the
  word hi, and do not use any tools."), then `save()`:
  - `claude` in the main checkout: saved as
    `{"kind":"terminal","typed":{"program":"claude","executable":"claude","conversation":"20898e8d-..."}}`,
    the conversation Claude Code wrote.
  - `codex` in a new Git repository in the temporary folder: saved as
    `{"kind":"terminal","typed":{"program":"codex","executable":"codex","conversation":"01a2c97c-..."}}`,
    found by the search at quit, the rollout holding the prompt and "hi".
    Codex was started as `codex -c check_for_update_on_startup=false -c
    'projects."<folder>".trust_level="trusted"'` so its update notice and
    folder question did not take the prompt; the plain `codex` was checked
    for the mark above.
- **Starting again.** `launchSessionStart` with this computer's lookups and
  each saved typed agent gave `claude.exe --resume 20898e8d-...` and
  `codex.exe resume 01a2c97c-...`. Started in ConPTY: Claude Code's own
  record for its new pid named the same conversation, and
  `claudeConversationOfProcess` found it by process; Codex printed
  "Resuming session".
- **An npm install.** `typedAgent` given what an npm install of Claude Code
  runs on Windows, `node.exe` with `...\node_modules\@anthropic-ai\claude-code\cli.js`
  (and under `cmd.exe` running `claude.cmd`), finds no agent: npm's shims on
  Windows are scripts that start Node, not links named `claude`. Not fixed
  here.
- **Idle load.** Five PowerShell shells idle at their prompts, the watch
  checking all five 200 times: 3.95 ms at least, 5.11 ms in the median, and
  15.7 ms at most per check, with 368 processes (a later run, after the
  reading was split into pure parts: 4.33, 7.25, and 23.6 ms, with other
  test runs on the machine). Idle, the typed watch
  checks every 30 s, so about 0.02 % of one core. A shell at its prompt
  opens no process: a check lists the processes once
  (`NtQuerySystemInformation`, about 1.3 to 2 ms alone) and builds the
  trees. Listing them with a Toolhelp snapshot instead took about 5 ms.

## Not tried

- The built app: quitting and opening it again with a typed agent in a
  Terminal chip. The marks were later seen in the app (below).
- Other shells (PowerShell 7, cmd.exe, Git Bash), an agent run through a
  `.ps1` or `.cmd` script, other agents of the registry, Windows on Arm,
  and a 32-bit agent.
- Linux and macOS: their code is unchanged, and the new tests that need
  Windows skip there.

## After rebasing onto main at 9f2e42e9

- `bun run test tests/windows-processes.test.ts tests/windows-foreground.test.ts tests/foreground.test.ts tests/typed-watch.test.ts tests/typed-agent.test.ts tests/session-layout.test.ts tests/agent-conversations.test.ts tests/engine-drift.test.ts`:
  297 pass, 112 skip, 0 fail, twice in a row. A run before them had 1 fail,
  the same time limit of `tests/agent-conversations.test.ts` as above.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 15 changed files.

## In the built app (2026-12-31)

Tried by the person on Windows 11 with a canary build that has this change
(pull request 1687):

- In a Terminal chip's PowerShell, typing `claude` showed Claude Code's mark
  on the chip, and the mark went away when Claude Code exited.
- The same with `codex`: Codex's mark showed, and went away on exit.
- Not tried in the app: quitting and opening it again with a typed agent, to
  see the chip come back in its conversation.

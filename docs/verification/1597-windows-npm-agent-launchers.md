# Windows: agents installed by npm start from their launchers (issue 1597)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5, Git
2.50.1.windows.1, Node.js 24.13.1, and npm 11.8.0.

`%APPDATA%\npm` was empty on this machine, so the agents were installed into
a throwaway npm prefix instead, which changes nothing else on the computer:

```
npm install -g --prefix <scratch>\npmprefix @google/gemini-cli @openai/codex @anthropic-ai/claude-code
```

That gave Claude Code 2.1.358, Codex 0.180.0, and Gemini CLI 0.74.1, each with
a `.cmd`, a `.ps1`, and a shell script launcher beside `node_modules`.
`claude.cmd` runs `"%dp0%\node_modules\@anthropic-ai\claude-code\bin\claude.exe" %*`;
`codex.cmd` and `gemini.cmd` run their package's `bin\codex.js` and
`bundle\gemini.js` with `%dp0%\node.exe`, else `node` on the PATH. The test
launchers (`tests/support/npm-launchers.ts`) were compared with these three
files byte for byte: equal.

## Tests

- `bun run test tests/windows-launcher.test.ts tests/session-launch.test.ts tests/agent-lookup.test.ts tests/terminals-windows.test.ts tests/editor-launch.test.ts tests/mock-terminals.test.ts tests/editor.test.ts`
  on Windows, after the rebase onto `origin/main` and the last changes: 136 pass, 36 skip, 0 fail. The skips are the POSIX tests of
  `tests/editor-launch.test.ts`, `tests/agent-lookup.test.ts`, and the
  others. The new Windows-only tests of `tests/terminals-windows.test.ts`
  ran on a real ConPTY: npm's executable launcher started the copy of
  where.exe it named, the session's command naming that `.exe`; npm's script
  launcher ran its script with the `node.exe` beside it (Bun, linked there),
  and the arguments `a&b`, `%PATH%`, and `x^y` reached the script as they are;
  a launcher with one line npm never writes was refused with the new message
  and its mark file was never written. `tests/session-launch.test.ts` also
  checks that a row naming `claude.cmd` itself, by name or full path, is
  Claude, with `--session-id` added after `claude.exe`, and that an agent
  whose command is VS Code's `code.cmd` is refused while a terminal editor
  of the same command runs `Code.exe`.
- `bun run test:change --quick`, before the rebase: 12176 pass, 925 skip, 2 fail, in 874 files
  (373 left out). The two failures are not of this change: a case of
  `tests/replay-landing-cases.test.ts` makes a symbolic link, which this
  account may not (`EPERM`), and fails the same when run alone; a case of
  `tests/dispatch-queue.test.ts` timed out at 30 seconds under the full load
  and passed when run alone (`bun run test tests/dispatch-queue.test.ts`).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 22 changed files.

## By hand, against the real installs

A script kept outside the repository called `locateAgent` and
`createTerminalSessions` from the main process (`src/bun/find-executable.ts`,
`src/bun/terminals.ts`) with the PATH set to the npm prefix, then
`C:\Program Files\nodejs`, then the system folder, and three agents from
Settings: `claude --version`, `codex --version`, and `gemini --version`.

- `locateAgent` answered `found` for each, with the `.cmd` as its path.
- Claude: the session's command was `'<prefix>\node_modules\@anthropic-ai\claude-code\bin\claude.exe' --version`,
  its shell `<prefix>\claude.cmd`, and it printed `2.1.358 (Claude Code)`,
  then exited with code 0.
- Codex: `'C:\Program Files\nodejs\node.exe' '<prefix>\node_modules\@openai\codex\bin\codex.js' --version`,
  which printed `codex-cli 0.180.0` and exited with code 0.
- Gemini CLI: `'C:\Program Files\nodejs\node.exe' '<prefix>\node_modules\@google\gemini-cli\bundle\gemini.js' --version`,
  which printed `0.74.1` and exited with code 0.
- The same resolver gave `null` for `C:\Program Files\nodejs\npm.cmd`, which
  is no cmd-shim launcher, so it stays refused.

Not tried: the built app's window (Settings, Agents and a session started
from it), and a session going back to its conversation after a restart. See
docs/windows-gaps/1597-npm-agent-launchers.md.

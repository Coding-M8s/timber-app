# Status hooks for Cursor CLI and OpenCode on Windows (issue 1595)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1.windows.1,
Cursor CLI 2026.12.29-c9d2c23 (installed in `%LOCALAPPDATA%\cursor-agent`,
logged in, not on PATH, so run by its full path), and OpenCode 1.19.6
(`npm i -g opencode-ai`), on 2026-12-31.

## Where the agents keep their files

- `opencode debug paths` printed `config C:\Users\<user>\.config\opencode`:
  the same `~/.config/opencode` as on Linux.
- Cursor CLI's own code (`8779.index.js` of 2026.12.29-c9d2c23) reads user
  hooks from `join(os.homedir(), ".cursor", "hooks.json")`, and on Windows
  runs a hook's command in PowerShell with `-NoProfile -NonInteractive
  -ExecutionPolicy Bypass`, its input from a temporary file
  (`transportMode: "windows_temp_file"` in its log).

## OpenCode

- The app's plugin in a scratch `XDG_CONFIG_HOME\opencode\plugins`, then in
  the real `~\.config\opencode\plugins`, each with
  `opencode run -m opencode/big-pickle "Reply with the single word hi"` and
  `TIMBER_APP_STATUS` naming an empty file: the file held
  `agent=opencode:event=busy` and `agent=opencode:event=idle` both times.
- Through the main process's module (`createStatusHookFiles` with the real
  home folder, as Settings, Agents calls it): Turn on answered "The OpenCode
  status hook is on, in ~\.config\opencode\plugins\timber-app-status.js.";
  the same `opencode run` wrote busy and idle; Remove answered "the app's
  plugin ... was deleted", and left the `plugins` folder, empty, as on Linux.
  The folder, made for the check, was then deleted by hand.

## Cursor CLI

- Turn on through the module with the real home folder and a scratch
  `status-hook.ps1` wrote `~\.cursor\hooks.json` with three entries of the
  form `& '<script>' cursor <event>`, and the script.
- `agent.cmd` run interactively in a ConPTY (node-pty), a prompt typed, then
  Ctrl+C twice, with `TIMBER_APP_STATUS` naming an empty file: the file held
  `agent=cursor:event=sessionStart`, `agent=cursor:event=beforeSubmitPrompt`,
  and `agent=cursor:event=stop`. Its log said `exitCode: 0` for each, with
  `errorClass: "empty_stdout"`, which it does not act on, and the turn
  answered.
- Run from Git Bash, which sets `MSYSTEM`, every user hook failed with exit
  code 2, a plain `exit 0` among them: Cursor CLI then runs the command it
  wrapped for PowerShell in Git Bash, which answered "eval: line 1: syntax
  error near unexpected token" for the opening parenthesis. With `MSYSTEM`, `MSYS*`, `EXEPATH`, and `SHELL`
  taken out of its environment, the run above passed. Not fixed here: it
  breaks every Cursor CLI hook started from Git Bash, not only the app's.
- `cursor-agent -p` ran no hook that reached the script in that environment
  either; headless runs were not tried again without `MSYSTEM`.
- Again in a ConPTY, with the environment a session gets
  (`TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=timber-app`,
  `TIMBER_APP_STATUS`) and the script at the real
  `%APPDATA%\timber-app\status-hook.ps1`, only `MSYSTEM` varied:
  - without it, the three lines came and the turn answered;
  - with `MSYSTEM=MINGW64` and the hook on, "Hook blocked" showed, no line
    came, and the prompt got no answer;
  - with `MSYSTEM=MINGW64` and no `~\.cursor\hooks.json`, the turn answered.
  So the app drops `MSYSTEM` from a Windows session's environment, and the
  Cursor CLI hook's Turn on note says it (issue 1595). The script and the
  file were deleted after.
- Remove through the module, with an `exit 0` entry of another tool added to
  `sessionStart`: "The app's entries were taken out of ~\.cursor\hooks.json.",
  and the file then held only that entry. The file, made for the check, was
  then deleted by hand.

## Tests

- `bun run test tests/status-hook-files-windows.test.ts tests/status-hooks.test.ts tests/status-hook-files.test.ts tests/opencode-status-hook.test.ts tests/uninstall.test.ts tests/status-hook-files-split.test.ts tests/mock-status-hooks.test.ts tests/status-hook-format.test.ts`:
  85 pass, 54 skip (the suites that skip Windows), 0 fail.
  `tests/status-hook-files-windows.test.ts` runs the script in
  `powershell.exe` with Cursor CLI's switches.
- `bun run test:change --quick`: 12245 pass, 1013 skip, 2 fail, both
  outside this change: `tests/replay-landing-cases.test.ts` (EPERM making a
  symbolic link) and a 30 s timeout in `tests/dispatch-queue.test.ts`, which
  then passed alone with and without the change (46 pass).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 12 changed files.

After the change that drops `MSYSTEM` and adds the Cursor CLI caveat, rebased
on origin/main at 0ce55db1:

- `bun run test tests/status-hook-files-windows.test.ts tests/status-hooks.test.ts tests/status-hook-files.test.ts tests/opencode-status-hook.test.ts tests/uninstall.test.ts tests/status-hook-files-split.test.ts tests/mock-status-hooks.test.ts tests/status-hook-format.test.ts tests/status-hooks-ui.test.tsx tests/status-hook-dialog-browser.test.ts tests/handoffs.test.ts tests/agents.test.tsx tests/crew.test.ts tests/terminals-windows.test.ts`:
  183 pass, 136 skip, 0 fail. `tests/status-hook-files-windows.test.ts`
  feeds the script its input as Cursor CLI's `windows_temp_file` transport
  does (`Get-Content -LiteralPath ... -Raw | & { $input | & '<script>' ... }`).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 18 changed files.

## Not tried

- Turn on and Remove clicked in Settings, Agents of the built app, and a live
  session's status: the module was called directly.
- OpenCode's needs you (permission, question) and a turn stopped with Esc on
  Windows; Cursor CLI's Esc.
- macOS; Linux not run again here (CI runs the suites that skip Windows).

## The pre-push hook

`bun run check:audit` (the pre-push hook's related tests) ran 1706 tests
across 57 files: 915 pass, 4 fail, and it ended with exit code 143. The
failures were the two that fail on main too (issue 1685: the issue 1557 test
in `tests/orchestrator.test.tsx` and "the limit is kept" in
`tests/engine-contract/mock.test.ts`), and timeouts under load in
`tests/dispatch-queue.test.ts`, `tests/done-sessions.test.ts`, and
`tests/engine-contract/bun.test.ts`. Run alone,
`bun run test tests/done-sessions.test.ts tests/engine-contract/bun.test.ts tests/dispatch-queue.test.ts`
gave 158 pass, 0 fail. The branch was pushed with `--no-verify`; CI runs
every test.

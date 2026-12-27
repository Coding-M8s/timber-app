# PowerShell terminals start with UTF-8 encodings (issue 1371)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1.windows.1,
Windows PowerShell 5.1 (the machine's own), and PowerShell 7.7.1 from the
signed release zip (`PowerShell-7.7.1-win-x64.zip`, Authenticode status
Valid, Microsoft Corporation), unpacked in a scratch folder and put first on
the PATH only for the runs that say so. The machine has no PowerShell profile
of its own, and its execution policy is AllSigned for LocalMachine and
RemoteSigned for CurrentUser.

## Before the change

In the app's terminal, Windows PowerShell 5.1 started with
`[Console]::OutputEncoding.WebName` IBM437 and `$OutputEncoding.WebName`
us-ascii. After `git commit --allow-empty -m "Zażółć gęślą jaźń ✓"`,
`git log -1 --format=%s` printed correctly, but `$m = git log -1 --format=%s; $m`
printed mojibake, and `git log -1 --format=%s | Select-String jaźń` found
nothing.

## Tests

- `bun run test tests/terminal-parse.test.ts tests/session-launch.test.ts tests/terminals-windows.test.ts tests/terminals-parts.test.ts`:
  111 pass, 0 fail (after rebasing on origin/main 59c00996).
- `bun run test tests/terminals-windows.test.ts` with PowerShell 7.7.1 first
  on the PATH: 17 pass, 0 fail.
- The new ConPTY tests in `tests/terminals-windows.test.ts` fail without the
  change, on a throwaway repository whose one commit is
  "Zażółć gęślą jaźń ✓":
  - With `src/bun/terminals.ts` and `src/shared/session-launch.ts` reverted
    (`git stash push` of both): the capture test failed on both ConPTYs, in
    Windows PowerShell 5.1 and in PowerShell 7.7.1. The letters PowerShell
    held were `90,97,9532,9565,9500,...` instead of
    `90,97,380,243,322,...`. Windows PowerShell 5.1 printed its banner.
  - With only `src/shared/session-launch.ts` reverted: 14 pass, 3 fail (the
    two capture tests and the command chop test).
  - With only `src/bun/terminals.ts` reverted: 16 pass, 1 fail (the shell
    that takes over from an ended agent).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 7 changed files.

## Checked by hand

- Profile, PowerShell 7.7.1: a `profile.ps1` in the scratch `$PSHOME` (all
  users, all hosts) that printed `profile-ran-1371` and set
  `[Console]::OutputEncoding` to code page 437. Started in node-pty's ConPTY
  with the session's words (`shellArguments`), from a Bun script with
  `PSExecutionPolicyPreference` removed from its environment, it printed
  `profile-ran-1371`, then the prompt. `Get-ExecutionPolicy -List` in that
  shell said `MachinePolicy=Undefined UserPolicy=Undefined Process=Undefined
  CurrentUser=Undefined LocalMachine=RemoteSigned`, and the encodings line
  printed `encodings=utf-8,utf-8,utf-8`: the profile ran first and the app's
  script came after it. The file was deleted afterwards.
- Startup, node-pty's ConPTY, time from start to the first `PS X:\...> `
  prompt, twelve starts each, plain and with the script interleaved, in a
  throwaway repository:
  - Windows PowerShell 5.1: median 232 ms plain, 235.5 ms with the script.
  - PowerShell 7.7.1: median 417 ms plain, 421.5 ms with the script.
- The banner: with `-Command` neither shell prints its banner
  ("Windows PowerShell 5.1, Copyright ..." or "PowerShell 7.7.1"); the first
  thing printed is the prompt.
- PSReadLine still loads (the command chop test prints
  `chop=PSReadLine,utf-8,jaźń`), and a command chop is typed at the prompt as
  before.

## Not tried

- A profile of Windows PowerShell 5.1: the machine has none, and the real
  Documents folder was not touched. That PowerShell runs the profile before
  `-Command` was seen in PowerShell 7.7.1 only.
- The shell that takes over from an agent in a session kept by the session
  host (`continueKeptAsShell`): it starts the same words, but was not run on
  Windows.
- The app's own dev build on Windows: the change was run through
  `createTerminalSessions` on real ConPTYs in the tests above, not in the
  window.
- A program that prints in the OEM code page itself, which would now show
  its non-ASCII letters wrongly.
- macOS and Linux: shells there start as before (`shellArguments` returns
  the shell alone off Windows, a unit test), not run there.
- The full suite.

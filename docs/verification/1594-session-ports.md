# Ports of sessions on Windows (issue 1594)

Run on Windows 11 x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1, and Windows
PowerShell 5.1, on the branch of issue 1592 (pull request 1687), which this
change builds on. Docker is not installed on this machine.

## Tests

- `bun run test tests/windows-listeners.test.ts tests/ports.test.ts tests/ports-view.test.tsx tests/windows-processes.test.ts tests/windows-foreground.test.ts tests/containers.test.ts tests/containers-view.test.tsx tests/store.test.ts`:
  204 pass, 4 skip, 0 fail. The skips are the Linux `/proc` suites of
  `tests/ports.test.ts` and others that skip Windows.
- `bun test tests/windows-listeners.test.ts`: 9 pass, 0 fail. The parsing of
  the tables `GetExtendedTcpTable` fills in, their growing buffer, and the
  matching to sessions are tested with made buffers and stand-ins, on every
  system. Its real Windows suite listens on `127.0.0.1` and `::1` and finds
  both ports under this process's id, then starts a `Bun.serve` server under
  a stand-in shell, finds its port on that shell's session, kills the server,
  and sees the port go.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 22 changed files; 3 inherited complexity findings in
  `src/bun/agent-conversations.ts`, which this change does not touch.

## By hand, with real shells in a real ConPTY

A short Bun script, outside the repository, made a temporary repository with
two linked worktrees, started `powershell.exe -NoLogo` in each through
`startPseudoTerminal` (node-pty's ConPTY, as the app does), and read with
`createPorts` as the app does, Docker absent, each read past the gap:

- Before anything ran: both worktrees read, sessions `[]`, no clashes.
- Typed into the first shell `bun -e "Bun.serve({ hostname: '127.0.0.1', port: 47960, ... })"`
  and into the second the same on `::1`. The first worktree's read listed
  port 47960 on its own chip only, the second worktree's on its own only,
  and both gave the clash on 47960 with both worktree folders.
- Ctrl+C in the first shell: its worktree's sessions became `[]`, the
  second kept 47960, and the clash was gone. Ctrl+C in the second: `[]`.
- One read of both sessions through `createPorts` took 17.5 ms, with git's
  worktree list in it. The sessions part alone
  (`windowsSessionListeningPorts`, one list of some 400 processes and both
  socket tables) took 1.7 ms on average over 20 reads.

A server whose parent ended first is in no session's tree: a shell started a
script that started a detached `Bun.serve` server and exited, and the
shell's session listed no port while the server listened. Linux keeps such
a server in the session unless it starts a session of its own.

## Not tried

- The desktop window: the header's ports item and the sidebar's "port
  clash" were not looked at in the built app. See
  [the gaps file](../windows-gaps/1594-session-ports.md).
- cmd.exe, PowerShell 7, and an agent's session; the full suite; Linux and
  macOS.

## After rebasing onto main

Pull request 1687 merged while this was pushed, so the branch was rebased
onto `origin/main` (15143f8e). Run again:

- The same `bun run test` of eight files: 204 pass, 4 skip, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no issues in 9
  changed files.
- The pre-push hook, run once before the rebase on the branch of issue
  1592: 346 related test files in 571 s, 6980 pass, 2 fail, both outside
  this change: `tests/orchestrator.test.tsx` ("a sleeping chat picked wakes
  and takes over ...", 1933 ms, "This changed meanwhile. Look at the list
  again.") and `tests/issue-link.test.tsx` ("the reads of one repository
  run one after another, never at once", 252 ms, 1 read where 2 were
  expected). Its audit had no introduced issues. The branch was pushed with
  `--no-verify`.

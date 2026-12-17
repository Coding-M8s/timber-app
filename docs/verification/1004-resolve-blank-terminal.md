# Resolve with AI no longer looks dead while Timber backs up (issue 1004)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.3 (`timber` on the
PATH) and Timber 0.5.0 (the one the installed app bundles).

## Root cause

A scratch repository with a paused rebase (`feature` onto `main`, one
conflicted file `f.txt`), and a fake agent script as `[agent].command` that
prints its arguments, whether its standard streams are terminals, and `TERM`.
Each run went through a pseudo terminal:

```
timeout 60 script -qec "timber rebase --resolve -- <repo>" /dev/null < /dev/null
```

What it printed, for each `resolve_handoff`:

- `claude`, `codex`, `cursor`: the backup report ("Backup created: ...",
  "Entries: 2, 197 B", "Ignored files, including secrets such as .env, were
  copied into the backup."), then "AI assistance requested with --resolve.",
  "Assistant: fake-agent (handoff: codex). It runs in this terminal with your
  permissions.", then the agent with two arguments, `--` and "Read the task
  instructions from the UTF-8 file at ...". Standard input, output and error
  were all terminals, `TERM=xterm-256color`. The task file was the same for
  all three (equal md5 sums). After the agent: "The assistant session ended."
  (or "The assistant exited with status 3." for an agent exiting 3), then
  "error: The rebase is still paused with unmerged paths:" and how to go on.
  Exit code 1.
- `wrapper`: the same, but the agent got no arguments at all.
- Timber 0.5.0 (the app's bundled one) printed the same, plus "Update
  available: timber 0.5.0 -> 0.5.3".
- The real `claude-personal` (a script that runs `claude`) with the `codex`
  handoff: the backup report, then Claude Code's screen (here its "trust this
  folder" question). It works.
- The same run with the app's session environment set (`TERM_PROGRAM=timber-app`,
  `TIMBER_APP_HANDOFF`, `TIMBER_APP_HANDOFF_SETUP=1`, `TIMBER_APP_STATUS`,
  `TIMBER_CLI`, `TIMBER_AGENT_REVIEWS`, `TIMBER_REVIEW_PUBLISH`): the same output.
- The app's own main process code (`createTerminalSessions` from
  `src/bun/terminals.ts`, driven by a scratch Bun script with the real Timber
  and `timberRebaseResolve: {}`): every byte above arrived through
  `onOutput`, and the session ended `{ kind: "exited", exitCode: 1 }`.

So cause 1 (the handoff not matching the command) is ruled out: Timber 0.5.3
hands off to Claude, Codex and Cursor identically. Cause 3 (an end with no
trace) is ruled out too: Timber prints why it ended, and the app kept it.

Cause 2 is confirmed. With a copy of this repository's `node_modules`
(283 MB, 8169 files) ignored in the scratch repository, each output line
stamped with the seconds since start:

```
timeout 300 script -qfc "timber rebase --resolve -- <repo>" /dev/null < /dev/null | python3 -I stamp.py
 47.74s Backup created: 20261217T205820Z-e9517cac
 ...
 47.74s Entries: 8811, 258.4 MiB
 ...
 47.76s AI assistance requested with --resolve.
```

Nothing was printed for the first 47.7 seconds. That the reporter's pane was
in this wait, and closed before it ended, is inferred, not seen: their
worktree was not measured.

Filed on Timber: Coding-M8s/timber#330, "timber rebase --resolve prints
nothing while it makes the recovery backup".

## The change

- `bun run test tests/rebase-dialog.test.tsx tests/rebase-dialog-parts.test.ts tests/terminals.test.ts tests/mock-terminals.test.ts tests/rebase-conflicts-settings.test.tsx tests/rebase-send.test.tsx tests/agent-status.test.tsx`:
  332 pass, 0 fail (one mock test fixed for its session name, then
  `bun test tests/mock-terminals.test.ts`: 48 pass, 0 fail).
- `bun test tests/terminals.test.ts -t "issue 1004|resolving a rebase|issue 718"`
  after moving the end note into its own function: 7 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0; 13 complexity
  warnings, all in functions this change did not make more complex.

The terminals tests run a real pseudo terminal: a pretend Timber that sleeps
shows the start note at once with nothing of its own printed, and one that
prints an error and exits 1 keeps its message, with "Timber exited with
code 1. Its message is above." below it, and stays ended.

The mismatch note was built although cause 1 was ruled out, because the
issue's acceptance criteria ask for it. Its words say so: Wrapper may leave
a known agent with no task, and another agent's handoff "works" and is only
named. It shows only for a command the app knows by its executable name, so
the issue's own setup (`claude-personal` with `codex`) gets the line "Timber
hands the conflicts over as Codex." and no warning. The dialog note, its
link, and the Settings hint were checked by the rendered markup in the tests
above and the link's target by `handoffSettingsRequest`'s test; no click on
the link was tried, in a browser or a test.

## After the final review

The end note no longer leaves the alternate screen (Timber prints its
message there when an agent died on it), it reads "Timber exited with code
1." like the agent's note, and the cross-agent mismatch says the handoff
works today. Then:

- `bun run typecheck`: no errors.
- The same seven test files as above: 332 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0.

Not tried: the desktop build, Windows, macOS, and the full suite.

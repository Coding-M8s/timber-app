# Codex conversations are saved again, also for several in one worktree (issue 952)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Codex CLI 0.177.4.

## What was seen in Codex's own files

- The first lines of every session file in `~/.codex/sessions` and
  `~/.codex/archived_sessions` on this machine, counted by `source` and
  `originator`: the Codex terminal (`originator` `"codex-tui"`) wrote
  `source` `"cli"` from 0.144.6 to 0.169.0, and `"vscode"` in 0.159.0,
  0.174.0, and 0.177.4. `codex exec` wrote `"exec"` with `"codex_exec"`; the
  desktop app `"vscode"` with `"Codex Desktop"`; Codex's plugin in Claude
  Code `"vscode"` with `"Claude Code"`; subagents an object with a
  `parent_thread_id`.
- A real `codex` 0.177.4 in tmux: the terminal's process holds no session
  file. A shared `codex app-server --managed-daemon` process holds it, and
  `state_5.sqlite` and `logs_2.sqlite` name only that process. Its
  `thread-writer-locks/<id>.lock` files are made when the prompt comes up,
  go away when Codex exits, and stay for the old conversation after `/new`.
  So nothing names the terminal a conversation belongs to.
- No session file is written before the first message, even after `/new`;
  the file then written has the start of the conversation, which begins
  when the prompt comes up (after the update question).
- The fixtures in `tests/fixtures/codex-sessions/` are the first lines of a
  real 0.177.4 and 0.169.0 session file, with ids, account ids, folder, git
  details, and the instructions text replaced.

## A real Codex restart, with the new code

The desktop app itself was not driven: the check below runs the app's own
search and matching (`listCodexConversations`, `matchByStart`) on real
Codex processes and their files, and goes back with the command the app
uses.

1. Two `codex` in tmux, in this worktree's folder, started 52 s apart; each
   got one message ("Reply with the single word alpha" and "beta").
2. `bun /tmp/.../real-check.ts <pid A> <pid B>` (a script that reads each
   process's start from `/proc/<pid>/stat`, lists the conversations since
   the earliest start less 2 s, and matches them with 30 s windows)
   printed starts 19:35:15.910Z and 19:36:07.950Z, two listed
   conversations begun at 19:35:25.030Z and 19:36:16.998Z, and matched A to
   the first and B to the second. The search used for a lone session would
   have given both the newest.
3. Both killed with SIGKILL, as the app's quit does, then `codex resume
   <id>` for each: A showed "alpha" and B "beta", each in its own.

## Commands

- `bun run test tests/agent-conversations.test.ts tests/agent-conversations-split.test.ts tests/session-layout.test.ts tests/session-layout-panes.test.ts tests/session-layout-running.test.ts tests/session-layout-split.test.ts tests/terminals.test.ts tests/conversation-matching.test.ts tests/agent-worktrees-read.test.ts`:
  433 pass, 0 fail, across 9 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 11 changed files.
- These were run again after the final review's fixes (lone searches before
  groups, the known gap written down and pinned by a test, a test for a
  typed and a launched Codex in different folders), with the counts above.

## What the tests check

- `tests/agent-conversations.test.ts`: from the real first lines, a current
  terminal's conversation (`"vscode"`, `"codex-tui"`) and an older one's
  (`"cli"`) are found; the desktop app's, the Claude Code plugin's, `exec`,
  and a subagent's are passed over. The list has every one that fits with
  its start, leaves out taken ids, and is null when the time ran out.
- `tests/conversation-matching.test.ts`: windows that share a conversation,
  too many or too few conversations, a slow start in another's window, and
  pairing by order give none.
- `tests/session-layout.test.ts`: two launched Codex with real files, with
  the default home folder and with another, each come back in their own;
  three are told apart; a group with a known conversation, an ended rival,
  a session not started as Codex's row, a list that ran out of time or
  threw, a `/new`, or a missing message gives none; a matched one can
  sleep. Typed: two typed Codex, and a typed and a launched one, each come
  back in their own; one with a conversation in its arguments or a pick
  stops the group; a conversation that is not there is not given.

## Known gap

The final review found a case the matching gets wrong: Codex A has a
conversation, Codex B never gets a message (no file), and A begins a new
conversation with `/new` within 30 s of B's start. B is then saved with A's
new conversation and A with its older one. Start times cannot show it, and
no exact link from a terminal to its conversation was found in Codex's
files, so it is documented in docs/architecture.md and pinned by a test
(`tests/conversation-matching.test.ts`), not fixed.

## Not tried

- The desktop app driven by hand through a quit and restart with two Codex
  rows and two typed Codex: left for a person before merge.
- macOS and Windows.
- The full suite (CI runs it).

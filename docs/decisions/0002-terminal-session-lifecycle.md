# 0002: One session lifecycle for real and mock terminals?

Status: decided, no (issue 800). A spike of one working session on
2026-12-16, read against `main` at 97f8581e (2026-12-15). No code was
written or run for it; every finding below comes from reading the code and
its Git history.

Since issue 1285 the order of the checks on an open request is one module too:
[decision 0005](0005-session-start.md), and since issue 1286 so is what gets
launched. Since issue 1334 so is what may be typed into a session
(`src/shared/session-input.ts`): turns, input marks, and delivery.
Since issue 1402 reading a session's status is one module too
(`src/shared/status-tracker.ts`), used by the app, the session host, and the
mock. The lifecycle stays three: what a status change leads to is each
one's own.

## The question

Two files carry the lifecycle of a terminal session:

- `src/bun/terminals.ts`, the main process: 2337 lines.
- `src/mainview/engine/mock-terminals.ts`, the mock engine that
  `bun run dev:web` and the interface's tests run on: 1280 lines.

Of the 70 commits that changed `terminals.ts`, 49 also changed the mock.
The issue was filed with smaller numbers (1,763 and 1,165 lines, about 45
of 60 commits); the files have grown since.
Issue 471 (PR 626) already moved the request checks into
`src/shared/open-request.ts`. The question: can both files run one
lifecycle behind a port (pseudo terminal, clock, saved sessions, agent
lookup), with a real adapter in the main process and a fake one in the mock,
so a rule is written once?

## Decision

No. The mock does not run the main process's lifecycle over a fake pseudo
terminal.

1. **The test value of a port is already banked.** `terminals.ts` takes its
   pseudo terminal as a dependency (`startTerminal`), and
   `tests/terminals.test.ts` (2819 lines), `tests/terminals-kept.test.ts`
   (976), and `tests/terminals-windows.test.ts` (291) run the real lifecycle
   over fakes today. The mock exists for the browser, not for lifecycle
   coverage, and the browser is what cannot take the real file.
2. **The real file cannot run in the browser without a large split.** It
   imports `node:fs`, `node:os`, and `node:path`, calls `Bun.which`, and
   imports modules that read `/proc` or the disk, or run programs
   (`process-session.ts`, `find-executable.ts`, `agent-conversations.ts`,
   `kept-sessions.ts`, `read-git.ts`, `listed-worktree.ts`). Much of what
   it does (how a start is resolved, the environment, the session host)
   is exactly what cannot move behind a port. How often each part changed
   was not measured.
3. **The mock is not a copy of `terminals.ts` alone.** It folds into one
   file what the main process spreads over five: `terminals.ts`,
   `session-layout.ts` (quit save, sleep, snooze, restore),
   `session-sleep.ts` (the idle timer, which the mock does not have),
   `quit-guard.ts` and `index.ts` (quitting). On top it acts out a shell
   and offers test controls. A fake adapter would have to carry all of
   that, so the mock would not get smaller.
4. **The session host is a third partial copy.** Since PR 320,
   the session host answers probes and reads status for kept sessions
   while the app is away (`createSessionTracker` in
   `src/bun/session-host-alerts.ts`, run by `session-host-core.ts`), with
   its own copy of the probe's rate limit. One port between two files
   would leave it out.

### The case for yes, in full

Shared decisions do not remove the second edit. Before PR 626
(c35ed637, 2026-12-04), 37 of 54 commits to `terminals.ts` also changed the
mock (69%); after it, 12 of 16 (75%). The sample is small, but the rate did
not drop. Reading the commit subjects, most co-edits are new features that
the `Engine` contract makes both engines carry (AGENTS.md); some are a
lifecycle rule written twice, such as f425e1ab (setup goes on as a shell).
This split was not counted. The mock's side of the last 12 changed 5 to 64
lines each. Only one lifecycle behind a port would make most of those
edits one edit. That is the real case for yes, and it is weighed against
points 1 to 4: a split of the largest file in `src/bun`, a fake adapter that carries
the acted-out shell and the mock's controls, and a host path no fake can
stand in for. The cost wins.

### What to do instead

Keep going the way issue 471 went: move each rule still written twice into
a pure function in `src/shared`, called by both sides, one at a time. The
first candidates are in the table below, marked "twice". This does not
remove the second edit. It shrinks it, and it stops the two sides drifting
apart, because a test of the mock then runs the real rule.

A contract suite is the other option worth sizing (see "Open questions").

### What would change this answer

- `terminals.ts` is split for another reason, so that a browser-safe core
  falls out of it.
- The mock drops its acted-out shell, or the interface's tests move off the
  mock onto the real engine.
- The co-edit rate stays where it is after several more rules move to
  `src/shared` (measure again).

## The lifecycle rules, rule by rule

"Shared" names the function both call today. "Twice" means each side has
its own copy. "Main only" or "mock only" means the other side does not have
the rule. Rows marked "not compared line by line" were read but not diffed.

| Rule | Main process | Mock | Today |
|---|---|---|---|
| Checks on an open request, before anything is looked up | `lookUp` in terminals.ts | `look` | Shared: `readSessionStart` in `src/shared/session-start-rules.ts` (decision 0005) |
| Arena attempt, agent from Settings, setup, rebase resolve, workflow's agent | `factsFor` | `mockFactsFor` | Shared: `resolveSessionStart` (decision 0005); only the looking up is twice |
| A multiplexer never starts with anything else | `lookUp` | `look` | Shared: `readSessionStart` (decision 0005) |
| Worktree must be listed | `findListedWorktree` (reads again) | `findWorktree` | Twice on purpose (docs/architecture.md says why) |
| Session name: base, then first free number | `sessionBaseOf`, `defaultSessionName` | `sessionOf` | Shared: `sessionBaseOf` (`src/shared/session-launch.ts`), numbering in `src/shared/terminal.ts` |
| Saved name and restore tag only for a shell, or an agent or a multiplexer from Settings; a conversation only for an agent | `launchSessionStart` | `launchSessionStart` | Shared: `savedPartsOf` (decision 0005) |
| Resume a conversation, or start fresh with a note | `plannedStart`, `keep` | `lookPlanned`, `startNoteOf` | Shared: `launchSessionStart` (decision 0005) |
| A typed agent comes back in its conversation or as a shell | `lookUp` reads the saved agent | `typedSavedFor`; `agentTyped`, `typeToAgent` mark it while it runs | Shared: `typedAgentMayReturn` and `launchSessionStart` (decision 0005). Telling the agent is shared (`typedAgent`) |
| Only terminal and agent sessions are kept in the host | `startSession`, `adopt` | `keptIfWanted` | Twice |
| Status: probe answer, reports, prompts, resets | `trackerOf` | `print`, `trackerOf` | Shared: `createStatusTracker` (`src/shared/status-tracker.ts`, issue 1402), the probe's rate limit included |
| When a session became Working | `changed` | `print`, `end`, `goOnAsShell` | Shared: `withWorkingSince`, `recordsForWindow` |
| A prompt chop or review waits until the agent is ready | `considerPrompt` | `startChop`, `holdNewAgents`, `agentReady` | `isReadyForPrompt` is in `src/shared/agent-prompt.ts`, but only the main process calls it; the mock is ready at once unless held |
| Deliver: paste, then Enter a moment later | `inputHost` | `inputHost` | Shared: `createSessionInput` (`src/shared/session-input.ts`, issue 1334) |
| Paste and send prompt refusals: gone, not an agent here, still starting | `paste`, `sendPrompt`, `takingText` | `pasteTerminal`, `sendPrompt`, `takingText` | Shared: `createSessionInput` (issue 1334) |
| A command chop: one bracketed paste, else line by line once quiet | `takeChop`, `typeChop`, `waitForChop` | `startChop` | Bytes shared (`chopRunBytes`), with bash's redraw main only; the wait main only, since the pretend shell never asks for bracketed paste |
| An agent, an editor, or setup that ends goes on as a shell | `goesOnAsShell`, `continueAsShell`, `swapToShell` | `end`, `goOnAsShell` | Twice: `endedAgent`, the mark, the numbered name are near the same lines |
| Whether a session runs setup | `runsSetup` | `runsSetup` | Twice, the same line |
| The record of an ended session: no typed mark | `endedRecord`, `watch` | `end` | Twice |
| An unsent prompt is reported as not sent when the program ends | `watch` | `end` | Twice; words shared (`promptEndedMessage`) |
| Sleep refusal: an agent must know its conversation | `sleepRefusal`, `agentSleepRefusal` in session-layout.ts | `sleepRefusal` | Words and `readsAsTyped` shared (`src/shared/sleep.ts`); the composition twice, not compared line by line |
| Snooze: all sessions of a worktree sleep, or none | `sleepOwned` in session-layout.ts | `sleepSessions` | Carry shared (`createSavedCarry`); the steps twice |
| Idle agents put to sleep | `session-sleep.ts`, `src/shared/idle-sleep.ts` | none | Main only |
| Quit save | session-layout.ts, `buildSavedSessions` | `saveSessions`, `savedAtQuit` | Building shared; what is saved twice |
| A restore that opened or lost its agent settles; any other failure counts a miss | `restored` in session-layout.ts | `openTerminal` | Twice, the same rule |
| Quit asks only while a session the app runs is live or a file is unsaved | quit-guard.ts, index.ts | `requestQuit`, `confirmQuit` | Twice, not compared line by line |
| Kept sessions: start, adopt, host lost or taken | `spawnKept`, `adopt`, `hostLost`, `hostTaken` | a `kept` flag only | Main only |
| Kept sessions at quit and on Stop all: let go unless stopped | `closeAll`, `stopAll`, `stopKept` | `confirmQuit`, `keptSessionsPlan`, `stopKeptSessions` | Twice, not compared line by line |
| Hang up, then kill what is left after a moment | `close`, `signalSession`, `killLeftovers` | delete at once | Main only |

## The port, as it would be

Most of the pseudo terminal part exists. What would be added is everything
else the lifecycle reads from the machine.

| Port | What it is today | Real adapter would hold | Fake adapter would hold |
|---|---|---|---|
| Pseudo terminal: spawn, write, resize, exit, drained, close, kill | `PseudoTerminal` and `StartPseudoTerminal` in `src/bun/pseudo-terminal.ts` | Exists: `Bun.Terminal` (Linux, macOS, and Windows when node-pty does not load), node-pty with its ConPTY (Windows), `KeptTerminal` as a proxy to the session host (`src/bun/kept-sessions.ts`) | The mock's pretend shell (echo, `pwd`, `clear`, `exit`, `sample`, `gh pr create`, typed agents) and its record of what was typed, pasted, and probed |
| Clock and timers | `now` is injected; `Date.now()` and `setTimeout` are also called directly (prompt, chop, flush, probe rate, Enter delay) | `Date.now`, `setTimeout` | A clock tests move, as `holdNewAgents` and `agentReady` stand in for today |
| Saved sessions | `SessionLayout` in `src/bun/session-layout.ts` over a file; the mock's `MockSessionStorage` over localStorage | The file, with its owner lock (issue 903) | localStorage, and `savedSessionsOwnedElsewhere` |
| Agent lookup | `findExecutable`, `locateAgent`, `realpathSync`, `Bun.which` | The PATH, links followed for shared names such as `agent` | `MOCK_PATH`, `missingExecutables` |
| Conversations | `conversations.exists` and `newId`, injected | `agent-conversations.ts` reading each agent's own files | `missingConversations` |
| Session host | `HostPort`, injected | `kept-sessions.ts` | None; a flag on the record, and the quit and Stop all answers |

The fake adapter's burden is the point against: the controls the
interface's tests drive today (`endTerminal`, `printInto`, `agentStatus`,
`holdNewAgents`, `agentReady`, `missingConversations`, `failTerminals`,
`endWorktreeSetups`) would move into it, not away.

## What cannot move behind it

Already inside the pseudo terminal adapter, so not a lifecycle problem:

- ConPTY's own startup query (`CSI c`), held back and answered
  (`createStartupQuery`, `CONPTY_ATTRIBUTES`).
- Which of node-pty and `Bun.Terminal` runs on Windows
  (`startPseudoTerminal`).

Platform branches inside the lifecycle itself, which a port would have to
take as options:

- The probe's answer goes in as win32-input-mode keys on Windows
  (`asWin32KeyEvents(PROBE_ANSWER)`).
- No SIGHUP on Windows; closing the pseudo console hangs up (`hangUp`).
- A `.cmd` or `.bat` agent, or a Timber batch file for a rebase note, is
  refused on Windows, except npm's launcher of an agent, whose program runs
  in its place (issue 1597). Since issue 1286 this is in
  `src/shared/session-launch.ts`, which takes `windows` as an option.
- `PATH` or `Path`.

The machine, which stays in the main process whatever is decided:

- The session's environment (`sessionEnvironment`): handoff and status
  files, Timber's folder first on the PATH, review variables, variables of
  other terminals taken out.
- Finding the shell (`shellOf` with `Bun.which` and `isExecutable`; the
  choice itself, `pickShell` and `pickWindowsShell`, is pure and in
  `src/shared/terminal.ts`), executables on the PATH, and
  links followed. How `env VAR=... program` is read through (issue 659) and
  a config folder expanded is shared since issue 1286, over these.
- Process sessions: what a shell leaves, signalled by group, and killed
  after a moment (`process-session.ts`).
- The session host's protocol (docs/decision-kept-sessions.md).

## PR 320 and PR 518

- **PR 320** (kept sessions, the session host; merged 2026-12-11) changed
  `terminals.ts` by +471/-46 and the mock by +35/-9. It shows the pseudo
  terminal port works for a second real adapter: `KeptTerminal` extends
  `PseudoTerminal`. It also shows the limit: a kept start is asynchronous,
  carries what the app knows to the host (`meta`, `carryOf`), takes
  leftovers from the host, and can be adopted, lost, or taken. None of
  that has a fake; the mock has a flag on the record, and its quit and
  Stop all answers. The host reads status and answers probes itself
  (`session-host-alerts.ts`), a third place for those rules.
- **PR 518** (OpenCode back in its conversation; open) changes
  `terminals.ts` by +6/-6 and the mock by +2/-2. Resume is driven by the
  agent registry and already shared (`src/shared/agent-resume.ts`,
  `src/shared/agent-registry.ts`), so a new agent costs the two files a
  few lines. That is what the "instead" path looks like when it works.

## Open questions

The time box left these open:

- **A contract suite across both engines.** Started in issue 927:
  tests/engine-contract/suites/terminals.ts opens, reads, renames, and
  closes a shell on both engines and compares the `TerminalSession`
  records. The scenarios named here (an agent that ends and goes on as a
  shell, sleep refused, quit save, restore miss) are not in it yet: they
  need a driver over the mock's controls and an agent both engines can
  start.
- Whether the session host should call the same shared decisions as the
  other two. For reading status it does (issue 1402).
- Whether the main process's timers (prompt, chop, flush, probe rate) are
  worth a clock port of their own, for its tests alone.
- The rows marked "not compared line by line".
- Whether the co-edit rate moves after more rules move to `src/shared`.
  Measure again with `git log` the way this note did.

## How the numbers were taken

On 97f8581e:

```sh
wc -l src/bun/terminals.ts src/mainview/engine/mock-terminals.ts
git log --format=%H -- src/bun/terminals.ts | wc -l          # 70
git log --format=%H -- src/bun/terminals.ts | while read h; do
  git show --name-only --format= "$h" | grep -q mock-terminals.ts && echo "$h"
done | wc -l                                                  # 49
```

The split before and after PR 626 is the same count over `c35ed637`
(that commit and older: 54 and 37) and `c35ed637..` (newer: 16 and 12).
The mock's lines changed are `git show --numstat` of each of those 12,
added plus deleted.

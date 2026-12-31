# Decision: keeping sessions running after the app quits

Status: agreed and built for Linux x64 in #171, checked with real processes
on Linux x64 but not yet through the installed app's window. Built for
Windows x64 in issue 1589 with the same design (see
[Platforms](#platforms)), checked with real processes on Windows 11 x64 but
not yet through the installed app's window. The answers to
the questions asked before the build are under [answered](#answered), and the
trial results under [before the build](#before-the-build).

## The problem

Every terminal and agent session is a pseudo terminal the main process owns
(`src/bun/terminals.ts`, `src/bun/pseudo-terminal.ts`). Quitting ends them
all. Since #137 the next launch starts them again, and an agent goes back to
its conversation, but whatever ran at quit (a build, a test run, an agent in
the middle of a task) is cut off.

Issue #171 asks for a setting, "Keep sessions running when Timber quits", off
by default. With it on, sessions outlive the app, and the next launch
reattaches to them with their live output. This page compares three ways to
hold a session while the app is gone, picks one, and says how it fits the
code that is there.

## What any choice must do

1. **Off changes nothing.** With the setting off, sessions start, end, and
   come back exactly as today.
2. **Unchanged output.** The window draws with xterm.js, and the main process
   reads the Program Status Protocol (OSC 7501) and OSC 133 prompts
   (`createStatusScanner` in `src/shared/program-status.ts`) and bracketed
   paste (`createPasteModeScanner` in `src/shared/terminal.ts`) out of the
   output.
   Whatever holds the session must pass the program's output through as it
   came.
3. **Output from while the app was away.** On reattach the window must draw
   the recent past, as it does after a reload from what the main process
   keeps (`SCROLLBACK_LIMIT` in `src/shared/terminal.ts`, 512 Ki UTF-16 code
   units of decoded text, called 512 KiB below).
4. **Everything the app knows about a session survives.** Kind, name, agent,
   conversation id, worktree id, restore tag, start time.
5. **A way to stop them.** Kept sessions must always be visible and
   stoppable, also when the app is never started again.
6. **Private.** Whatever can type into a session can run anything as the
   person. Only the person's own app may reach it.
7. **Platforms** claimed only where tested.
8. **Alerts while the app is away.** The notice and the sound for Needs you,
   Done, Error, and a crashed agent still come while the app is closed, under
   the same setting.

## The options

### A. A small host of the app's own

A second Bun process, started detached by the app, owns the pseudo terminals
with the same code that owns them today (`startPseudoTerminal`). It keeps,
per session, the last 512 KiB of output and a record of what the app told it
about the session. It listens on a private local socket. The app connects as
its only client: it starts sessions there, writes, resizes, and closes them,
and gets their output. When the app quits, it disconnects; the host and its
sessions go on. The next launch connects again, lists what is there, and
reattaches.

- **Unchanged output:** yes. The host passes the output on unchanged, but
  also reads it (the status scanner and the paste mode), so it can answer
  probes and raise alerts while the app is away. OSC 7501, OSC 133, bracketed
  paste, the alternate screen, mouse reports, and OSC 8 links all pass as
  today.
- **Past output:** yes, the host's buffer, replayed into the existing drawing
  path, which already copes with a replay that starts in the middle of a
  full-screen program's picture.
- **Windows:** the same pseudo terminal code, with a named pipe for the
  socket, but with open problems (see [platforms](#platforms)).
- **Cost:** one more Bun process, tens of MB resident, only while at least
  one session is kept, plus a second copy of each session's 512 KiB buffer
  while the app runs, plus the scanner and, while no app is attached, one
  D-Bus connection. Nothing runs with the setting off.
- **Work:** a protocol, the host, a client, and the lifecycle around them.
  The most code of the three, all of it TypeScript in this repository and
  testable with the same tools.

### B. tmux underneath

Each session runs as a tmux window on a private tmux server (`tmux -L
timber-app -f /dev/null`), and the app attaches a client to it in its own
pseudo terminal.

- **Unchanged output: no.** tmux is a terminal emulator itself. The window
  would draw tmux's picture of the program, not the program. OSC 7501 and
  other unknown sequences are dropped unless passthrough is on, and
  passthrough (`allow-passthrough`, tmux 3.3 and later) needs the program to
  wrap them, which agents do not. Mouse reports, the clipboard (OSC 52), the
  scrollback, and bracketed paste all go through tmux's own handling.
- **Past output:** `capture-pane`, which gives tmux's rendered lines, not the
  output, so status reports in the past are gone.
- **Windows: no.** tmux runs only under WSL or Cygwin there.
- **Dependency:** installed by default on no supported system, and the
  installed version decides behavior. Bundling it means building and
  shipping a C program and its libraries for each platform.
- **Cost:** small, a few MB for the server.

### C. dtach underneath

Each session runs under `dtach`, which holds one pseudo terminal and passes
output through unchanged to whoever attaches.

- **Unchanged output:** yes, it does not emulate a terminal.
- **Past output: no.** dtach keeps no scrollback. A client that attaches
  gets only what comes next; it can ask the program to redraw (a resize or
  Ctrl+L), which works for full-screen programs and not for a build log. The
  app would need a buffer of its own somewhere, which is option A again.
- **Windows: no.**
- **Dependency:** not installed by default anywhere; it would have to be
  built and bundled per platform.
- **Cost:** the smallest, well under a MB per session.

### Compared

|                         | A: own host     | B: tmux        | C: dtach |
| ----------------------- | --------------- | -------------- | -------- |
| Output passes unchanged | yes             | no             | yes      |
| OSC 7501 after reattach | yes             | no             | partly   |
| Output from while away  | yes             | rendered lines | no       |
| Windows                 | later, unproven | no             | no       |
| Something to bundle     | a script        | a C program    | a C program |
| Memory while kept       | tens of MB      | a few MB       | < 1 MB   |
| Code in this repository | most            | some           | some     |

One host per session was also considered: a simpler protocol, but tens of MB
per session.

## Decision

**Option A, a host of the app's own, on Linux first.** It is the only one that
keeps the window's view of a session the same after reattaching (unchanged
output, status, past output), and it adds nothing to install. Its extra
memory is paid only while sessions are kept, by people who turned the
setting on. The protocol carries nothing Linux-specific, so macOS and
Windows can follow, each once it is tested there.

## How it works

### The host

- **What it is.** A Bun script with its own entry point,
  `src/bun/session-host.ts`, built by its own `bun build` step beside the main
  process's bundle (Electrobun 2.0.6 builds one entry, so the `build`, `start`,
  and `dev` scripts get the step and `electrobun.config.ts` a `copy` line; `bun
  run dev` rebuilds it on a change too, since its watcher rebuilds only the main
  entry). It never loads `electrobun/main`. The installed app's own Bun
  (`app/bin/bun`) runs it.
- **Started** by the app the first time a session starts with the setting on,
  detached in a process session of its own (`Bun.spawn` with `detached`), so
  it does not get the app's hang-up, as the restart waiter outlives the app
  today (`spawnWaiter` in `src/bun/restart.ts`). The app's environment, which
  can hold secrets, goes to it as its environment, never in its arguments,
  and is never logged. The host's own environment is not used for sessions:
  each start request carries the session's whole environment as the app
  builds it today (`sessionEnvironment` and `withChanges` in
  `src/bun/terminals.ts`, with an arena attempt's own changes), so a session
  started after a relaunch gets the new app's environment.
- **Where it listens.** A Unix socket in a folder only the person can open
  (mode 0700), under `$XDG_RUNTIME_DIR`, falling back to the app's settings
  folder, named for the app's channel (stable or canary), so a copy run from
  source never reaches the installed app's sessions. Every copy run from
  source is channel `dev` (`src/bun/index.ts`), so there the name also holds
  a short hash of the checkout's folder, and two worktrees running `bun run
  dev` keep apart. The
  path stays within the 108 bytes a socket path allows, and tests pass their
  own. The connection also carries a random token from a file only the
  person can read.
- **What it keeps per session:** the app's session id (its UUID, stable
  across launches); the pseudo terminal; the last 512 KiB of output, decoded as the
  main process decodes it; how the program ended, once it did, and which
  processes were left in the shell's session right then (as `leftovers` are
  taken today, `src/bun/terminals.ts`), so the app can end them after a
  relaunch without signalling a reused process id; whether the program last
  turned bracketed paste on or off, since the switch can be older than the
  buffer; and the app's
  `TerminalSession` snapshot (name, kind, repository, path, and the rest),
  which the app sends again on every change, and which the host stores and
  gives back. The host also holds each session's status tracker.
- **Protocol.** Length-prefixed frames with a JSON header and the output as
  the body, so output needs no escaping. Parsing and writing frames is a pure
  module with its own tests. The first frame from each side names a protocol
  version, and client and host builds need not match (see
  [Changing the protocol](#changing-the-protocol)).
- **Flow.** The host reads every pseudo terminal all the time, so a program
  never stalls on a missing app. What it sends to the app is capped: past the
  cap, it stops sending and, once the app catches up, sends what its buffer
  holds in one part that starts the screen afresh, as the main process does
  for the window today.
- **A takeover while this window has work.** The old app quits by itself after
  the note only when that loses nothing: no session it runs itself and no
  unsaved file (`quitsAfterTakeover`). Otherwise it stays open with the note
  shown, and its own quit asks as usual. The kept sessions are untouched either
  way.
- **Hello, then attach.** Every app with the token first gets a hello that
  takes nothing: the sessions are listed, but no replay goes, no queued
  handoff or click is used up, and the app attached keeps its place. Only
  when that hello names a version the app uses does the app send `attach`,
  and the host then makes it its client and sends the full hello and the
  replays. So an app that finds a host too old for it, or `session-host
  --stop-all`, never takes the sessions from the app that has them.
- **A slow hello.** An attach that misses its 500 ms limit before the app
  sent `attach` is dropped, as the host took nothing. One that misses it after
  keeps the connection and waits up to 5 s more, as the host may have made it
  its client already. The sessions are taken over when the hello comes, and
  the saved sessions are restored only after, so none starts twice.
- **One connection at a time.** The app's client shares one connect, and one
  host start, among everything that asks for one at once (the launch attach,
  Settings looking for a host, and every start), and waits for a Stop all
  under way. Several sessions opened at once therefore start one host and
  attach once. A `lost` counts only on the connection that is the app's link.
- **One client.** A second app of the same channel that attaches takes over,
  and the first is sent `lost`. Two windows never type into one session. The
  first app tells that apart from the host dying (its socket just closes): on
  `lost` it shows a note that another Timber window took the sessions and quits
  through the normal quit path without ending or signalling them; when the host
  dies its agents found in their conversations become sleeping chips, and the
  rest end with the note that the host went away (issue 953, see "When the
  host dies" in docs/architecture.md).
- **Ends itself** when it holds no session and no client is connected, and when
  it is told to stop all. A session that ended while no app was connected is
  still held, with its exit and its output, until an app has reattached and the
  person dismissed it, as an ended session stays today. A host that crashes
  takes every kept session's programs with it, as the app does today; since
  issue 953 its agents come back from sleeping chips in their conversations,
  and on Linux the host runs in a systemd scope of its own, so one session's
  process killed for memory no longer stops the rest.
- **Stopping without the app.** `session-host --stop-all` connects, stops
  every session, and ends the host, for a person who will not start the app
  again.

### The seam in the app

`terminals.ts` changes in four places. With the setting off and no host
there, none of them runs, and today's code path is untouched. At launch the
app always looks for a host of its channel, whatever the setting says (see
[the setting](#the-setting)); finding none costs one failed connect.

- **Starting.** `PseudoTerminal.pid` and `ended()` are synchronous
  (`src/bun/pseudo-terminal.ts`), so a kept session's start waits for the
  host's answer with its pid before the `PseudoTerminal` exists. After that,
  `write`, `resize`, and `close` are messages to the host, and output and the
  exit come back from it. Everything that reads the output stays in the main
  process: the status scanner, the paste mode, chop and prompt typing, and
  the window's flow control.
- **Ending.** The host signals and ends its sessions: the shell's session
  members, the SIGHUP, two seconds, then kill (`src/bun/process-session.ts`),
  so `session-host --stop-all` works without the app.
- **Adopting.** A reattached session never goes through `open()`. A new path
  builds the session's state from the host's record and output, with the same
  session id, and tells the window as an opened session does.
- **Quitting.** Today quitting ends every session (the `endAll` dependency of
  `src/bun/quit-guard.ts`, and `closeAll` and `killAll` of
  `src/bun/terminals.ts`, called from `src/bun/index.ts`). With kept sessions,
  quitting detaches from them instead, and ends only sessions the host does not
  hold. See [quitting](#quitting) for when the Quit dialog asks.

### Replaying is not live

On reattach, the host's buffered output goes to the window, so it draws the
past. A session's status comes from the host's tracker, which sent it in the
host's hello, not from replaying the buffer. Nothing in the replay may act as
if it had just arrived:

- the main process answers no status probe found in it
  (`src/bun/terminals.ts`, where a probe gets `probeAnswer` written back);
  the host answers every probe for its sessions, connected or not;
- the window sends no answer xterm.js makes while drawing it, such as for
  device attributes, the cursor position, or colors
  (`src/mainview/terminal-view.ts`, which passes every answer on), while
  the person's typing still goes through, since xterm.js gives both on the
  same `onData`;
- no chop or prompt is typed, and no notification or sound fires.

Live output after the replay is treated as today. Paste mode comes from the
host's tracker, not from the replay.

The same holds when an attached app falls more than 1 MiB behind on output
and gets a session's kept 512 KiB in one part (`catchUp`): that replay carries
the status the host read (`status`, since version 4, issue 897), and the app
takes it as it is. It cannot come from the text. Claude Code 2.1.353 and Codex
0.179.0 report `working` once, at the start of a turn, so in a long turn the
report is older than what is kept, and the lines of status hooks and tasks
are never in it. The host ends a typed agent's Working, as the app does, when
the record the app sends says another program runs in front (`frontChanged`),
so it never gives back the state of an agent that left. A host before version 4
sends no status, so its sessions are still read from the text, and a working
agent can show as Running until its next report.

### While the app is away

The host answers status probes, reads status, and fires notices and sounds
with the last settings the app sent it, for Needs you, Done, Error, and a
crashed agent, so an agent that starts while the app is away still reports
(Claude Code takes one missed answer as "no protocol", see
[agent status](architecture.md#agent-status)). On Linux the notices go over
D-Bus (`src/bun/desktop-notices.ts`, `src/bun/dbus.ts`) and the sounds through
`src/bun/sounds.ts`, with the pure rules of `src/shared/status-notices.ts`.
The host acts only while no app is attached; it reads status always. When an
app attaches, the host's notices are withdrawn, and the app's runner sees the
adopted sessions for the first time, silently, so nothing is told twice. An
agent that ended while the app was away is held as exited, so the crash
notice fires.

A click on a notice while the app is closed starts the installed app and
shows that session. A copy run from source does nothing on a click.

Out of scope: the phone. Its bridge lives in the app, so nothing reaches a
phone while the app is closed. The setting's hint says so.

### The handoff folder

`timber new` typed in a session hands the app its worktree through a folder
made for each run and removed at quit (`src/bun/handoffs.ts`, passed as
`TIMBER_APP_HANDOFF`). A kept shell would keep the old path, so a kept
session gets a folder of the host's instead: made by the host with `mkdtemp`
and mode 0700 inside the host's own folder (`src/bun/host-paths.ts`, which is
private to the person and refused when others can open it),
named in the host's hello, and removed when the host ends. Each session
gets a folder of its own in it, made by the host as it starts the program,
so a record says which session it came from (issue 1475). Never a fixed
name another user could make first. The host watches its own folder, always,
and queues the records it finds for the next attach; the app gets them in
the hello, outside the burst limit (`BURST_LIMIT` in `src/bun/handoffs.ts`),
up to a count of their own, so a launch does not drop them. The app watches
its own folder for sessions it holds itself, so with no host nothing changes.

The status folder works the same way: `TIMBER_APP_STATUS` for a kept session
points into a host-owned folder (`src/bun/status-files.ts` reused), and the
host forwards the hook lines, and task lines (issue 1088), to the app while it is attached.

### Reattaching and the saved layout

At launch, with a host there, the app connects before the window takes the
saved layout (`takeSavedSessions`). Each kept session comes back as a session
of its worktree, with its record, its buffered output, and its state:
running, or ended with its code while the app was away. A restore tag
names a place in the file read at launch, so it cannot match a kept session:
instead `sessions.json` saves, for a kept session, the session id, which is
the same across launches.
Saved sessions that a kept session stands for, by that id, are not started
again, and count as opened again, so the carry of saved sessions that did
not open (`SAVED_MISS_LIMIT` in `src/bun/session-layout.ts`) does not count
them as missed. The rest restore as today. The selected worktree and the
chip that shows still come from `sessions.json`.

Beside the record, the host keeps what the app tells it of each session
that the host does not read (`KeptCarry`): the agent's name in Settings, the
agent, the conversation and its folder, a typed agent, the start time, an
arena attempt, a workflow's own agent, the name a terminal of the
worktree takes before it is numbered, and whether the person named the
session. The app that takes the session over starts from it. A session taken
over with no saved session to match (after a crash) drops the restore tag the
host kept, as it names a place in a file read at an earlier launch.

### The setting

`keepSessions`, a boolean preference, on by default (issue 1223), in Settings,
Terminal. Only Linux x64 has a host so far; elsewhere it does nothing. A host
that cannot be started (its folder cannot be used, or its process cannot be
spawned) leaves new sessions running in the app.

- **Turned on:** sessions that run now stay in the app and end at quit as
  before; it applies to sessions that start from then on. That needs no
  restart, so it is not marked `restart: true` and saving it offers none.
  The setting's hint says it applies to sessions started after it is turned
  on.
- **Turned off with sessions kept:** they keep running and keep showing,
  and quit follows the rule under [quitting](#quitting). Nothing new is kept.
- **A host left by an earlier run** is reattached and shown whatever the
  setting says, so its sessions can always be seen and stopped.

### Quitting

As in herdr: when the only sessions a quit would affect are kept ones, Quit
closes quietly, with no dialog, and they keep running. If sessions in the app
would end (setup and editor sessions, or sessions started before the setting
was turned on), the Quit dialog asks as today, and also says how many keep
running. Its buttons are "Cancel", "Stop all and quit", and "Quit".

- **Quit** saves and ends the in-app sessions and detaches from the kept ones,
  which run on.
- **Stop all and quit** has the host end every kept session, and the app
  quits once it says they ended.
- **The last-moment quit** in `guardQuit` (`src/bun/index.ts`), which ends
  sessions synchronously because there is no time to wait, ends only the
  sessions the app holds itself and only drops the connection to the host.
- **A quit the window could not ask about**, which the quit guard cannot
  tell apart from SIGTERM (`src/bun/quit-guard.ts`), ends the in-app sessions
  and keeps the kept ones, as the person agreed to that by turning the
  setting on.
- **Restart now** from Settings (#134) quits through the quit guard. It keeps
  kept sessions, since the app reattaches at once.
- **Stop all** is always reachable in Settings, Terminal.

### Updates and uninstalling

As in herdr, client and host builds need not match: an update leaves the
host running, and the new app reattaches to it, chips and chats included. The
update does not ask and does not end kept sessions, and it counts only the
sessions that would end with the app (`liveCount` less the kept ones, in
`src/bun/index.ts`). The rule (`src/shared/host-protocol.ts`):

- Every app with the token is a visitor first: the host's hello names its own
  version and takes nothing. The app decides from that version, and asks to
  `attach` only to a host it uses; the host attaches an app whose hello named
  the host's own `PROTOCOL_VERSION` or a newer one. An app older than the host
  stays a visitor: it can count the sessions and stop them, nothing else.
- The app reads a host hello from `MIN_HOST_VERSION` up to its own
  `PROTOCOL_VERSION`, and from then on speaks the host's version: it sends
  only what that host reads (`canSend`, from a table of the version each
  message first appeared in).
- A host above or below that range is foreign (`HostClient.foreign()`). The
  app never asks to attach to it, so a rise of `MIN_HOST_VERSION` leaves an
  old host and the app attached to it as they were: no `lost`, and its queued
  handoffs and click stay for an app that uses it. The app never starts
  sessions in it (a new session then runs in the app, not kept), and a start
  says whether the host is newer than this Timber or too old for it. Settings,
  Terminal offers Stop all for it when it holds sessions; one that holds none
  ends by itself, and a start does not wait on it. Stop all works because the
  hello, the session list, and `stop-all` are frozen.
- After hello, each side ignores a message type it does not know and keeps
  the connection. The host still drops an app whose message of a known type
  is malformed; the app ignores such a message from the host. Broken framing
  ends the connection on either side.

Nothing has shipped yet, so version 1 was dropped and `MIN_HOST_VERSION`
is 2; this path has run in tests only. Version 3 (issue 1088) added the
host's `task` message, which passes on a task line from a session's status
file; a version 2 host drops those lines. Version 4 (issue 897) added the
optional `status` of a `replay` that catches the app up. Version 5 (issue
1151) added `renamed` to `KeptCarry`: whether the person named the session.
Version 6 (issue 1206) added `seen` to a session of the host's hello: the
state the person saw it in, which the host drops once the session leaves it.
The app trusts only this field, since a version 5 host gives back whatever
`seen` the record it was sent had. Version 7 (issue 1589) added `prove` and
`proof`, which an app on a Windows pipe sends and reads before `hello` (see
[Windows: the private connection](#windows-the-private-connection-issue-1589)).
No Windows host older than version 7 can exist, and an app on Linux never
sends `prove`.
Uninstalling stops the host first, through the sessions' own
stop path (`src/bun/uninstall.ts`, `terminals.stopKept`).

What the launcher does, as observed:

- Running a new build's `bin/launcher` renames `app` to `app.previous`,
  deletes it, and installs the new build fresh. It does not end an app that is
  already running.
- Processes already running from the old `app`, the host included, keep
  running from the deleted files. This is why the host runs with the home
  folder as its working directory, not the app's folder, which a reinstall
  deletes.
- The app the launcher starts stays in the caller's process session. A
  launcher run from a kept shell therefore has to be started with `setsid`,
  or ending that session ends the new app with it.

### Changing the protocol

Changes are additive only: a new optional field or a new message type. Never
rename or remove a field, or change what one means. The rule holds for the
types the frames carry as well: `AlertSettings` (`src/shared/status-notices.ts`),
`KeptCarry` (`src/shared/host-protocol.ts`), and `TerminalSession` with what
it holds (`src/shared/terminal.ts`) only ever gain optional fields, though
they live beside the app's own code. Frozen for good: the framing, both
hellos' `version`, the app's `token`, the session list in the host's hello,
`attach`, `stop-all`, and `lost`; since version 7, `prove`, `proof`, and how a proof
is made (`src/bun/host-proof.ts`). Frames stay portable: no field that
only Linux has, a signal is its name as text, leftovers are a list of process
ids or null, and paths are opaque text.

Every change:

1. Bumps `PROTOCOL_VERSION`.
2. Adds `tests/fixtures/host-protocol/v<N>.json` with every frame of the new
   version. A test fails when the encoders no longer write the newest
   fixture, or when a fixture from `MIN_HOST_VERSION` up is missing.
3. Adds a reader for the new message or field that still reads every kept
   fixture, so the app keeps reading hosts back to `MIN_HOST_VERSION`. The
   readers of nested payloads (`readAlertSettings`, `readSessionRecord`,
   `readCarry`) take the fields they know, keep or leave out the rest, and
   read a field that is absent as its default, so an older host takes a newer
   app's settings, records, and carries, and a newer app reads an older
   host's. A new field of `AlertSettings`, `KeptCarry`, or `TerminalSession`
   is optional and gets its default where it is read.
4. Fills `CLIENT_MESSAGE_SINCE` with the version a new app message first
   appears in, so the app does not send it to an older host; and the host
   handles an app newer than itself by ignoring what it does not know.

Out of scope: host handoff, replacing a running host without ending its
sessions. An old host lives until it holds no session, so `MIN_HOST_VERSION`
rises only on purpose, when dropping a version is worth a Stop all.

### When the app never comes back

The host does not end sessions on a timer: a long task is the reason to keep
it. Instead:

- **Stop all and quit** in the Quit dialog, whenever the Quit dialog is shown
  (when sessions in the app would end too). A quit with only kept sessions is
  quiet, so Stop all is then in Settings, Terminal.
- **Settings, Terminal** shows "N sessions running in the background" with
  "Stop all" whenever a host holds sessions, of this version or another.
- **`session-host --stop-all`**, which needs no app.
- **Logging out** on Linux is expected to end the host: an app started from
  the desktop runs under the person's systemd user manager, which stops its
  processes when the person's last login ends, unless lingering is on. This
  depends on how the app was started and is one of the trials below. A
  reboot ends everything.
- Starting the app again always reattaches and shows the sessions as chips,
  so nothing runs unseen once the app is open.

## Platforms

- **Linux:** built and tested in this work. A kept session surviving the
  death of one process and being reattached by another, with the count
  continuing, is recorded in `docs/verification.md` (real host, real
  client). A kept session surviving a quit and a relaunch of the installed
  app's window has not been run, so that is not yet claimed.
- **macOS:** not built, and none of this is verified. The protocol would
  carry over as it is. What it would take: macOS has no `XDG_RUNTIME_DIR`, so
  the socket falls back to the settings folder; its socket path limit is 104
  bytes, not 108, so `SOCKET_PATH_LIMIT` needs a value per platform; ending a
  session needs a macOS way to find the shell's process session (today it
  finds only the shell's process group); notices need a sender that is not
  D-Bus; and a check that the host survives an update replacing the `.app`
  bundle.
- **Windows:** built in issue 1589, as it was listed here: a named pipe
  guarded by an access list instead of the 0700 folder and the 0600 token
  file, and a host that proves itself before the token is sent (below); a
  ConPTY the host owns; ending a session by ending its process tree instead
  of SIGHUP; a detached spawn with no console window; and a host run from a
  copy outside the app's bundle, because the updater cannot replace files
  that are open (`bun.exe`, node-pty's `conpty.dll` and `OpenConsole.exe`).
  What is built is under "On Windows" in docs/architecture.md. Run with real
  processes, pipes, and ConPTY on Windows 11 x64
  (`docs/verification/1589-windows-kept-sessions.md`); through the installed
  app's window, and with a second Windows account, not yet.

Only Linux x64 and Windows x64 are claimed, and Windows only as far as the
verification record says.

### Windows: the private connection (issue 1589)

Tried on Windows 11 x64 with the Bun that Electrobun bundles (1.4.4), as one
user; the scripts and their output are in
`docs/verification/1589-windows-kept-sessions.md`. Agreed as proposed below
(step 4 as the proof, not the owner check), and built.

What was seen:

- **Bun listens on a named pipe.** `Bun.listen({ unix: "\\\\.\\pipe\\<name>" })`
  and `Bun.connect` with the same path work as with a Unix socket, and
  `existsSync` sees a live pipe. So the host and client code stay as they are
  and only the path differs.
- **A taken name stops the host.** When another program (another Bun, or a
  .NET `NamedPipeServerStream`) holds the name, `Bun.listen` fails with
  `EADDRINUSE`. The host never shares a name with a squatter. But the app,
  connecting, cannot tell who answers: today its first frame is `hello` with
  the token, so a squatter would get the token.
- **The default access list lets others read.** A pipe Bun makes gets
  `D:(A;;FR;;;WD)(A;;FR;;;AN)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;<me>)`:
  Everyone and Anonymous may open it to read. Bun has no way to pass an access
  list to `listen`.
- **The host can make its pipe private itself.** Right after `Bun.listen`, the
  host opens its own pipe through `bun:ffi` (`CreateFileW` with `WRITE_DAC`)
  and sets a protected access list, `D:P(A;;FA;;;SY)(A;;FA;;;<me>)`, with
  `SetSecurityInfo`. Every later instance of the pipe has that list: a
  PowerShell connection made after it read back exactly SYSTEM and the user,
  and the client still connected and talked. Doing the same through .NET's
  `SetAccessControl` from PowerShell was refused, so it is done in `bun:ffi`.
- **Mode bits mean nothing on Windows.** `lstatSync` gives mode `0666` and uid
  0 for every file and folder, and `process.getuid` is not there, so
  `ensureHostFolder` and the token checks of `src/bun/host-paths.ts` would
  refuse every folder.
- **The settings folder is not private by itself.** On this machine
  `%LOCALAPPDATA%`, and so `com.codingm8s.timber-app` under it, grants read to
  a local group besides SYSTEM, Administrators, and the user (inherited). A
  token file there could be read by that group's members. Setting a protected
  list `D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;<me>)` on the host's folder through
  `SetNamedSecurityInfoW` worked, and a token file written in it afterwards
  inherited SYSTEM and the user only.

Proposed design, the same host, protocol, setting, and quit rules as Linux:

1. **Where it listens.** A pipe `\\.\pipe\timber-app-host-<channel>[-<checkout
   hash>]-<user hash>`, where the user hash is a short hash of the user's SID:
   pipe names are shared by every user and login of the machine, unlike
   `$XDG_RUNTIME_DIR`, so two Windows users each get their own host. The
   folder (token, handoff, status files) is `timber-app-host-<channel>...`
   under `%LOCALAPPDATA%\timber-app`. This changed after the design was
   agreed, which put it in the settings folder: that folder roams with the
   account, and the host's copies of `bun.exe` are kept in it. The change
   was confirmed after it was built.
2. **Only this user connects.** The host sets the pipe's protected access
   list (SYSTEM and the user) right after it listens, and refuses to run,
   ending at once, when that fails. In the moment between the two, Everyone
   may open the pipe to read only: the host sends nothing on a connection
   before a valid hello, and a reader cannot write one, so nothing leaks, and
   its connection is dropped at the hello limit.
3. **The folder is private by its access list, not mode bits.** On Windows
   `ensureHostFolder` sets the protected list above when it makes the folder,
   and refuses a folder whose owner is not the user or whose list allows
   anyone but SYSTEM, Administrators, and the user; the token checks read the
   token file's list the same way. Reading a list goes through
   `ConvertSecurityDescriptorToStringSecurityDescriptorW`, so the check is a
   pure function of the SDDL text with its own tests.
4. **The host proves itself first.** On Windows, before `hello`, the app sends
   a new message `prove` with a random nonce, and the host answers `proof`, an
   HMAC-SHA256 of the nonce under the token. Only when that matches does the
   app send `hello` with the token; otherwise it ends the connection, treats
   the host as not there, and new sessions run in the app with a note that
   another program holds the host's pipe. This is an additive change (a new
   message type, protocol version 7); `hello` and the token stay as they are.
   No Windows host older than version 7 can exist. A Linux app does not send
   `prove`, so Linux is unchanged; a Linux host answers one, which costs
   nothing.
5. **A taken name** at the host's start fails the start (`EADDRINUSE`), and
   new sessions run in the app, as when the host cannot start for any reason.

The other choice for step 4 was checking the pipe's owner: open it through
`bun:ffi`, read its owner SID, and compare it with the user's, with no
protocol change. Setting another user's SID as owner needs a privilege a
normal account lacks. It was not chosen because it is a second connection with
a gap between the check and the real connect, and it proves only that the
pipe is the same user's, while the proof shows it is the host holding this
token; and the proof runs everywhere in pure, tested code.

What neither stops: a program run by the same Windows user, or an
administrator, can read the token, as on Linux.

Not yet run: a connection from a second Windows account to the private pipe
(and to a default one, to see the difference). This machine has no second
account to sign in to.

With the setting on where it is not built, Settings says so and sessions run
in the app as today.

## Before the build

Five short trials, whose results are recorded here (Linux x64, run with this
checkout's own Bun and `dist-host/session-host.js`, never the installed app):

1. **The host outlives the app.** Run as a process: a host started detached
   by a client process kept a session counting for 15 s after that process
   exited, and a second process reattached with no gap. Not run: from the
   installed app, quitting through `Utils.quit()`, for 30 minutes.
2. **The bundle runs it.** `bun run build:host` makes `dist-host/session-host.js`
   (about 159 KB, 30 modules, no mention of `electrobun`), and Bun runs it.
   Not run: the installed `app/bin/bun` running the copy in the app bundle.
3. **Its cost.** Resident memory of the host: 38 MB with no session, 42 MB
   with five idle shells, 40.5 MB with one printing session. Replaces "tens
   of MB" above.
4. **Logging out.** Not run. It needs a login session of its own, and this
   machine's session was not to be ended.
5. **Notices from a detached host.** A detached host shows a D-Bus
   notification after the app quit. Done 2026-12-06: a `setsid -f` child of a
   `systemd-run --user --scope` leader survives the leader's exit, its scope
   stays active, and `notify-send` from it succeeds. The installed app runs
   in `app-Timber-<pid>.scope` under `app.slice`. Also run with the real
   host: a kept shell reporting Needs you after its client process exited
   caused exactly one `Notify` call on `org.freedesktop.Notifications`
   ("Terminal needs you", "In work: Needs you: question").

## The work, in one pull request

One pull request, in ordered steps, each tested: this record; the protocol and
paths; the host core and entry; the client; the alerts; the preference and the
Engine contract; `terminals.ts`; adoption and the saved layout; the quit
paths; the interface; the handoff folder; the build wiring and a run of the
installed app on Linux; the click that starts the app; the documents.

## Answered

Asked before the build, and answered for #171:

1. **Restart.** No restart offer. The setting's hint says it applies to
   sessions started after it is turned on.
2. **Updates.** As in herdr: client and host builds need not match. An update
   leaves the host running and the new app reattaches, speaking the host's
   version, as long as the host is not older than `MIN_HOST_VERSION`. It
   never asks and never ends kept sessions; a host too old (or newer, after a
   downgrade) is foreign, left running, and, while it holds sessions, offered
   Stop all in Settings (see
   [Updates](#updates-and-uninstalling)).
3. **A command to stop all** without the app: yes, `session-host --stop-all`.
4. **Notifications while the app is closed:** in scope, under the same
   setting, with sounds (see [while the app is away](#while-the-app-is-away)).
   Out of scope: the phone.

## Not chosen, and why not

- **Ending kept sessions after a time.** It would cut off the long task the
  setting is for. The visible Stop all is the answer instead.
- **Moving the status scanner into the host for good.** It would split
  session logic over two processes. The app's scanner stays the one that
  acts while the app is open; the host reads status always, and acts
  (notices and sounds) only with no app attached.
- **systemd user units or launchd agents.** They would let the system own the
  host, but they differ on every platform, and Windows has none.

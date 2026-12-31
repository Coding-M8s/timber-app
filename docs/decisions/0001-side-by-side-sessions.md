# 0001: Showing several sessions side by side

Status: decided and shipped (issue 131). Proposed 2026-11-20; accepted with the code in this change.

## The question

How does a person see several sessions of one worktree at once: split panes
built into the Workspace tab, a multiplexer they bring (tmux, Zellij), or
both? The rule set for this decision: it must not slow the app down.

The first proposal here was a fixed split view of 2 or 4 panes, each showing
one session, beside bring your own multiplexer. That split view was tried
as a hidden trial and dropped: from our research, a layout of panes that
each hold their own tabs fits how people work better than a fixed count of
panes that each show one session. The trial code is archived (branch
`trial/gh-131-final`, and `results/trial-code.patch` in the trial tools
folder, see "Where the evidence is"). What shipped is below.

## Decision

Both, with different weight, and both are part of the app for everyone.

1. **Tab groups in the Workspace tab.** A worktree's Workspace tab holds a
   layout of panes, and each pane is a tab group with its own tab strip.
   With one pane the tab looks as it did before. There is no fixed count of
   panes and no layout button such as "2" or "4". Panes are the app's own
   terminals, so nothing in the layout depends on the operating system,
   which is also the answer for Windows. The code is in
   `src/mainview/tiling/`.
2. **Bring your own multiplexer, as an option of its own.** Settings has a
   Multiplexers section, as Agents has. Each multiplexer there starts from
   every place a terminal or an agent starts: the "+" menu (with a "Set up
   multiplexers" entry), the Start buttons of a worktree with no session,
   and the New worktree dialog. It starts a session that runs the
   multiplexer in the worktree's folder, with a chip of its own. Zellij and
   tmux are offered as presets, Zellij first.

Both live in the same space: the Workspace tab's terminal area. Panes move
and resize only inside it, never into the sidebar or other tabs.

### How the tab groups work

- **The layout.** A tree of splits (across or down, with a fraction for
  each divider) whose leaves are tab groups. Each tab is a session. A
  layout belongs to one worktree.
- **Dragging a tab** starts after the pointer moves 10 pixels; a press that
  does not move is a click. Where it can land:
  - onto a tab strip: it is reordered there, or moved there from another
    pane, with a bar between tabs as the insertion mark;
  - onto the outer fifth of a side of a pane body: a new pane opens on that
    side holding the tab, marked as the half of the pane it would take,
    with the words "New split". This works on the tab's own pane when that
    pane has other tabs;
  - onto the middle of a pane body: the tab moves into that pane.
  A mark shows only where the drop changes the layout, so a mark always
  means the release does something. The only tab of a pane cannot split its
  own pane, and dropping it on its own pane's middle does nothing. Esc
  cancels, and a drop anywhere else does nothing. A sleeping (asleep) tab
  drags as a running one does, without waking.
- **A pane closes when its last tab leaves.** The pane that loses its shown
  tab shows its most recently used one.
- **Clicking a tab** switches only its own pane and gives that pane the
  keyboard.
- **Right click on a tab:** Split right, Split down (off when the tab is the
  only one of its pane), Close others (keeps pinned tabs), Close pane
  (with two or more panes), Rename, and Pin tab or Unpin tab. Pinned tabs
  come first in their strip and carry a pin mark.
- **Right click in a pane:** Copy, Paste, Split right, Split down,
  Equalize pane sizes, and Expand pane or Collapse pane (a pane expanded
  fills the area; any change to the panes, or the focus leaving it,
  collapses it).
- **Dividers** drag to resize, and a double click makes both sides equal.
- **Keys** are listed below, from `src/mainview/tiling/keys.ts`, and in
  Settings, Shortcuts. They avoid keys a shell, tmux, or Zellij takes by
  default where that could be avoided.

| Key (Linux and Windows / macOS) | What it does |
|---|---|
| Ctrl+Shift+D / Cmd+D | New terminal in a new pane to the right |
| Alt+Shift+D / Cmd+Shift+D | New terminal in a new pane below |
| Ctrl+Shift+W | Merge this pane's tabs into the pane beside it (ends nothing) |
| Alt+Shift+Arrow / Option+Shift+Arrow | Focus the pane that way, when there is one. With no pane that way the key is left alone, so on macOS Option+Shift+Left and Right select a word in the terminal |
| Ctrl+Alt+Shift+Arrow / Ctrl+Option+Shift+Arrow | Swap this pane with the one that way |
| Alt+Shift+= and Alt+Shift+- / Option+Shift+= and Option+Shift+- | Grow or shrink the pane |
| Alt+Shift+0 / Option+Shift+0 | Make every split equal |
| Ctrl+Shift+Enter | Expand this pane to fill the area, again to restore (any layout change restores first) |
| Ctrl+Shift+PageUp and Ctrl+Shift+PageDown | Move the active tab one place left or right in its pane |
| Alt+1 to Alt+9 / Ctrl+1 to Ctrl+9 | Show that tab of this pane, 9 the last one |
| Ctrl+Shift+[ and Ctrl+Shift+] | Previous or next tab of this pane |
| Ctrl+Tab | The tab of this pane used before |

- **Kept across a restart.** The layout, the pins, and the expanded pane are
  kept in memory, per worktree, and since issue 840 saved with the sessions
  issue 137 brings back, in `sessions.json`: after a restart they come back
  in their panes. Since issue 909 kept file and diff tabs are saved there
  too, by path; preview tabs are not. See "After a restart" in
  docs/architecture.md.

### How multiplexers work

- **The setting.** A list of a name and a command, in menu order, edited
  row by row with its own Save, as `agents` is (`src/shared/agent.ts`). The
  presets are Zellij and tmux; a saved empty list stays empty. A name must
  differ from "Terminal", from every agent, and from the other
  multiplexers.
- **One session per worktree, by name.** The command may hold `{session}`,
  which the main process replaces, as one whole argument, with a name made
  from the repository and the worktree's branch, cut to letters, digits,
  `-`, and `_`. Presets: `zellij attach --create {session}` and
  `tmux new-session -A -s {session}`. Nothing else is expanded, and the
  command is split by `splitCommandLine`, never by a shell.
- **Starting and finding it**, as for an agent: the command from the saved
  preferences only, the executable found on the PATH or as a full path, a
  missing one starting nothing and saying why in the pane, and on Windows a
  `.cmd` or `.bat` refused, unless it is npm's launcher, whose program runs
  in its place (issue 1597). A multiplexer cannot start together with an
  agent, a workflow, an arena attempt, an editor, a chop, or a Timber
  command.
- **The chip** has its own kind (`multiplexer`) and mark. Its status is what
  the multiplexer reports: one combined status from Zellij, none from tmux.
- **Closing the chip** hangs up on the client only. The multiplexer's own
  server keeps its sessions running, which is the point of choosing one,
  and the close button's label says so.
- **The phone** cannot start a multiplexer, and no phone method reads or
  writes Settings. A multiplexer session shows on the phone as "Shell".
- **After a restart** (issues 137 and 1115), a restored chip starts its
  command from Settings again and so attaches to what kept running.

### Why both

- **Only bring your own** fails on what the app is for. With tmux a pane's
  agent status never reaches the app, and with Zellij all panes share one
  status. tmux has no native Windows build. Every person has to install and
  learn a tool before they can see two agents at once.
- **Only built in** would mean taking something away that already works,
  and a multiplexer gives one thing the app does not: sessions that keep
  running while the app is closed (see "Issue 137").

### What was verified

- Unit tests: the pure layout and drops (`tests/tiling-layout.test.ts`),
  the keys (`tests/tiling-keys.test.ts`), multiplexers
  (`tests/multiplexers.test.tsx`, `tests/terminals.test.ts`,
  `tests/preferences.test.ts`), shortcuts, and the phone's refusal
  (`tests/phone-action-params.test.ts`). The exact run is in
  `docs/verification.md`.
- The browser build, driven with real mouse drags in Chromium (Playwright):
  drags onto strips, pane edges and centres, the drop marks, Esc.
- Not verified in the desktop webview: Copy and Paste in the pane menu, and
  dragging an asleep tab. Owner: update this line when they have been tried.
- Not run on macOS or Windows.

## What was measured

These measurements are of the fixed 2 and 4 pane trial that was dropped and of
the multiplexers, kept as history; they are why panes without a limit were
not a worry up to 16 and why floods are the real cost.

All on one machine: Fedora 44, WebKitGTK 2.54.2 under XWayland, Electrobun
2.0.6, xterm.js 6.0.0, window 1776 by 1114 at scale 1, DMA-BUF renderer on
(Auto). tmux 3.8 with an empty config, Zellij 0.46.0. Loads were scripted,
not live agents: a stream of about 200 coloured lines a second stands in for
an agent that is printing, and `cat` of a 20 MB file for a flood. Each
figure is the median of two repeats of 200 keys, so the tails (p99, max)
are thin. Raw output, scripts, and the trial code are kept outside the
repository (see "Where the evidence is").

### WebGL contexts

- The web view keeps 16 live WebGL contexts, for WebGL 1 and 2 alike. The
  17th evicts the oldest, the 18th the next oldest, and so on.
  `getContext` never returns `null`, and no context was restored.
- With 32 xterm terminals each holding a `WebglAddon`, exactly the 16 oldest
  lost theirs. The addon reports the loss about 3 seconds late, because it
  waits for a restore first.
- A terminal holds a context only while it is on screen, so a split view of
  at most four panes uses four of sixteen.
- Letting a context go (issue 841, checked 2026-12-20 with a page that
  makes canvases): after `WEBGL_lose_context`, Chrome 151 frees its place at
  once, and 8 new contexts after 8 lost left the 4 older live ones alone;
  without it, those 4 were taken. WebKitGTK 2.52 still counts a lost context
  until it is collected, even 3 seconds later, but takes the oldest first,
  lost ones included: with 12 live, 20 rounds of losing the oldest and
  starting a new one took no live context. Live ones are taken only when
  the lost ones are newer than they are.

### Typing: key sent to character drawn

Time from `writeTerminal` to the animation frame after the character was
parsed, in milliseconds, p50 / p95.

| Showing | Others idle | Others streaming | Others flooding |
|---|---|---|---|
| One session (today) | 23.0 / 32.0 | 25.0 / 26.0 | 84.5 / 121.0 |
| Built in, 2 panes | 21.0 / 30.0 | 25.0 / 26.0 | 85.0 / 131.0 |
| Built in, 4 panes | 30.0 / 46.5 | 29.5 / 68.0 | 214.5 / 320.0 |
| tmux, 2 panes | 28.5 / 41.5 | 19.5 / 28.0 | 25.5 / 35.0 |
| tmux, 4 panes | 19.5 / 28.5 | 42.0 / 103.5 | 50.5 / 92.5 |
| Zellij, 2 panes | 33.5 / 54.0 | 39.0 / 60.5 | 77.5 / 102.0 |
| Zellij, 4 panes | 23.0 / 42.5 | 26.5 / 35.0 | 78.5 / 120.0 |

- **Two built-in panes cost nothing that could be measured.** Every column
  matches one session as it is today.
- **Four built-in panes cost about 7 ms at p50 when idle**, under one frame,
  and more at p95 while three neighbours stream. With three neighbours
  flooding, typing is about 2.5 times slower than today.
- **Today's app already slows down under a flood from a hidden session**
  (84.5 ms against 23.0 ms). Split panes at two do not add to it. This is
  a finding of its own, whatever is decided here.
- The multiplexers are not faster when idle. tmux holds typing up best
  under a flood, because it limits how fast it passes output on.
- Under a flood the built-in runs had keys the trial could not time (8 lost
  and 22 unusable of 400 at two panes, 4 and 17 at four). The cause was not
  looked into. No key was lost in any idle or streaming run, or in any
  multiplexer run.

### Output: 20 MB printed in every pane at once

| Showing | Until the last pane finished | Frames over 33 ms | Screen resets |
|---|---|---|---|
| One session (today) | 0.42 s | 2 to 3 | 3 |
| Built in, 2 panes | 0.78 to 0.86 s | 8 to 13 | 7 to 8 |
| Built in, 4 panes | 1.54 to 1.62 s | 26 to 29 | 17 to 18 |
| tmux, 2 panes | 4.16 s | 0 | 0 |
| tmux, 4 panes | 23.7 to 24.3 s | 23 to 33 | 0 |
| Zellij, 2 panes | 0.83 s | 0 | 0 |
| Zellij, 4 panes | 1.46 to 1.56 s | 0 | 0 |

- Built-in panes scale with the amount printed: twice the output, twice the
  time. The resets are the app's existing rule that drops output the window
  is more than 1 MiB behind on.
- tmux was 5 times slower than built-in panes at two and 15 times at four.
  Issue 846 found the cause in tmux itself: see
  [multiplexers](../multiplexers.md#large-output-is-slow-in-tmux).
- Zellij matched built-in panes and dropped no frames.

### Many panes

A second run, the same day, put up to 20 panes in a grid. The window was
2532 by 1351 this time (another monitor), so these figures are compared
only with the `base1` and `split4` runs made beside them. The machine was
busy with other work (load average 4 to 10). Two repeats of 200 keys.

Key sent to character drawn, ms, p50 / p95 / max:

| Panes | Size of each | Others idle | Others streaming | Three others flooding |
|---|---|---|---|---|
| 1 (today) | 278x56 | 22.0 / 33.0 / 55.5 | 23.5 / 32.5 / 50.0 | 84.5 / 128.5 / 149.5 (one hidden) |
| 4 | 137x27 | 22.0 / 33.5 / 36.5 | 23.0 / 32.5 / 37.5 | 220 / 323.5 / 397 |
| 6 | 90x27 | 22.5 / 34.0 / 38.0 | 22.5 / 33.0 / 37.5 | 249.5 / 363 / 416.5 |
| 9 | 90x18 | 25.0 / 44.5 / 78.0 | 24.0 / 37.5 / 53.0 | 234.5 / 354 / 420 |
| 12 | 66x18 | 22.0 / 33.5 / 37.5 | 22.5 / 33.0 / 37.0 | 247 / 369.5 / 418 |
| 16 | 66x13 | 22.5 / 34.0 / 38.5 | 23.0 / 33.0 / 38.5 | 208 / 307 / 388.5 |
| 20 | 52x13 | 22.5 / 34.0 / 38.5 | 27.0 / 49.0 / 102.5 | 300 / 454 / 520.5 |
| 20, no WebGL | 52x13 | 22.5 / 33.5 / 37.5 | no keys arrived | not run |
| 1 shown, 15 hidden | 278x56 | 23.0 / 34.0 / 38.0 | 388 / 1714.5 / 2213.5 | not run |

- **Up to 16 panes, typing is as fast as today**, with the others idle or
  every one of them streaming. The pane count does not matter there.
- **Floods are the problem, not panes.** Three flooding neighbours make
  typing about 10 times slower at any count from 4 up. Today one flooding
  hidden session already makes it 4 times slower.
- **At 20 panes the web view kept 16 WebGL contexts** and took them from
  the 4 oldest panes, about 3 seconds after the last one opened. Those 4
  drew with elements from then on, because a terminal only tries WebGL
  again when it is shown again. `webglWorks` stayed on. Nothing on screen
  was seen to be wrong, but this rests on reading the terminals' buffers;
  screenshots came out black. The pane typed in was one of the 4, so the
  20 pane row is typing on elements.
- **Elements cannot carry many streaming panes.** With all 20 on elements
  and 19 streaming, no typed key arrived, and the web process grew to
  1.48 GB.
- **Many hidden sessions that stream slow the shown one badly**: 388 ms at
  p50 with 15 hidden sessions streaming, against 23 ms with 16 shown and
  streaming. The web process grew to 1.2 GB. This is today's app, no split
  view. Why was not looked into.
- **Printing 20 MB in every pane** took 1.4 s at 4 panes, 2.3 s at 6,
  3.4 s at 9, 4.1 s at 12, 5.3 s at 16, and 7.6 s at 20, against 0.5 s for
  one. Frames over 100 ms appeared only at 20 (1 to 3; 6 to 7 with no
  WebGL).
- **Resizing** stayed smooth: no frame over 33 ms in normal runs, settled
  75 ms after the last step at 1 to 4 panes and 170 to 213 ms at 20.
- **Memory:** the web process ended at 330 to 460 MB up to 4 panes and 520
  to 640 MB at 12 to 20.

### Resizing

Shrinking the terminal area by 30% and back over 60 frames each way, and
moving the divider the same way: the largest frame gap was 17 to 37 ms in
every case, and built-in panes had at most one frame over 33 ms. Each pane
refits once, 50 ms after the size rests, as today. The sizes settled 52 to
114 ms after the last step. tmux dropped the most frames while streaming
(up to 19, largest 107 ms).

### Memory

The web process was 316 to 400 MiB with one session and up to 581 MiB after
the two-pane flood. tmux took 20 to 35 MiB, Zellij 80 to 138 MiB. These
count only live processes at the moment of reading, so they are rough.

### Agent status (OSC 7501)

Tested with a script that reports a status, and with Claude Code itself,
which probes with `ESC ] 7501 ; ?` on start and reported
`state=blocked:app=claude-code:kind=permission`.

- **tmux 3.8** passes on neither the probe nor a report, with
  `allow-passthrough` off or on. A chip running tmux shows no agent status.
- **Zellij 0.46.0** speaks the protocol itself. It answers a pane's probe,
  probes the terminal it runs in, and sends one combined report as
  `app=zellij`, with a message that names the pane and its state. So the
  chip and the sidebar row show a true status, but one for all panes.
- **Built-in panes** keep one chip and one status per pane, as today.

### Windows

Nothing was run on Windows for this trial. From the projects' own pages,
read on 2026-11-20:

- tmux has no native Windows build, and its maintainers call a port
  unlikely (tmux discussion 3682). It runs under WSL, MSYS2, or Cygwin.
- Zellij runs natively on Windows since 0.44.0 (2026-03-23), and 0.46.0
  ships a Windows `.zip` and `.msi`.
- psmux is a native Windows multiplexer with tmux's commands (MIT). How
  mature it is was not confirmed.

So on Windows, bring your own means Zellij or psmux inside ConPTY. Both were
run there on 2026-12-20 with the built-in panes (issue 843): they start,
follow a resize, and reattach after their tab is closed. After Timber quits
their sessions keep running and "+" attaches to them. Since issue 1115 the tab
comes back by itself too, which has not been tried on Windows yet. See [the record](../verification/843-windows-panes-and-multiplexers.md).

## What bring your own costs a person

- No chip, name, or unread ring for each pane. One chip for the whole
  multiplexer.
- Agent status: none with tmux, one combined status with Zellij.
- Keys can clash. The app keeps Ctrl+PageUp, Ctrl+PageDown, Ctrl+Shift+S,
  Ctrl+Shift+C, and Ctrl+Shift+V. tmux's Ctrl+B and Zellij's Ctrl+P,
  Ctrl+T, Ctrl+N, and the rest are taken from the program inside. No key
  was lost in the trial, but clashes with programs were not gone through
  one by one.
- Links, selection, and copy work on the whole terminal, not on a pane,
  unless the multiplexer's own mouse mode handles them.
- tmux printed a large output 5 to 15 times slower. The cause is tmux; see
  [what to do about it](../multiplexers.md#what-to-do) (issue 846).

## Issue 137: sessions after a restart

Issue 137 saves each worktree's sessions and starts them again after a
restart, and leaves "keeping sessions running while the app is closed" out
of scope. A multiplexer does exactly that part:

- The app ends a session by signalling its process session. A tmux or
  Zellij server runs in a process session of its own, so it outlives the
  quit. Tested here: after the client was killed, `tmux ls` and
  `zellij list-sessions` still listed the session, and under tmux the
  program in the pane was seen still running. Killing only the client was
  tested, not a quit of the app itself.
- Issue 137 starts a restored chip's command again in the same folder. If
  that command is `tmux new-session -A -s <name>` or
  `zellij attach --create <name>`, the chip comes back attached to
  everything that was running. No extra work in issue 137 is needed for
  that, only that a restored session runs the same command as before. The
  tab layout is saved with the sessions (see "Kept across a restart" above).
- Zellij also restores its layout and commands after its own server ends
  (session resurrection). That was read in its documentation, not tested.

This is a reason to keep bring your own supported. It is not a reason to
drop the built-in view: the two do different jobs.

## What was proposed and not built

The first proposal also described a split view that would keep typing fast
under floods and past 16 panes. The shipped view does not do these, and
they stay as findings, not as promised work:

- Panes without focus drawing at a lower rate (issue 842). The app now
  hands out the WebGL contexts itself, focused pane first, and whether
  WebGL works is kept per terminal (issue 841, `src/mainview/webgl-lender.ts`).
- Saving the layout with the sessions of issue 137.
- Typing slowing down while another session floods, and a shown session
  slowing down while many hidden ones stream (388 ms at p50 with 15
  streaming). Both are present in the app without any split view. The cause
  of the second was not looked into.
- Showing Zellij's combined status (`app=zellij`, with the pane named in its
  message) better than as one status for the chip.

## What was not done

- No run on macOS. Windows was run later (see "Windows" above), without the
  loads measured here.
- Loads were scripted, on the fixed 2 and 4 pane trial that was dropped. The
  shipped tab groups were not measured under load. Claude Code was started
  once to read its status reports, and no two live agents were run side by
  side by a person.
- Copy and Paste in the pane menu, and dragging an asleep tab, were not
  tried in the desktop webview.
- Two repeats for each figure, on one machine with one graphics setup. The
  many-pane run had a busy machine and a larger window than the first.
- At 20 panes, typing was measured only in a pane that had lost WebGL.
- Why keys went untimed under a flood in the built-in runs was not looked
  into. Why tmux prints slowly was, later (issue 846).
- Zellij's session resurrection was not tested.

## Where the evidence is

Outside the repository, in `~/gits/codingm8s/timber-trial-tools/`:

- `DOWNLOADS.md`: what was fetched (Zellij 0.46.0) with checksums.
- `results/bench/`: raw output of every run, `summary.txt`, and
  `usage-summary.txt`.
- `results/osc/`: the status protocol tests.
- `results/scripts/`: the scripts that ran the trials.
- `results/trial-code.patch` and `results/trial-new-files.tar.gz`: the
  throwaway trial code of the fixed 2 and 4 pane split, archived there and
  on the branch `trial/gh-131-final`. It is not in the app.

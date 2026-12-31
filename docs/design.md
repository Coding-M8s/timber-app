# Design

The interface decisions agreed on the clickable prototype. Build toward these;
change them here first when they change.

## Layout

- One window: a sidebar of worktrees and, opposite it, the workspace for the
  selected worktree. Sidebar side (left or right) is a setting, not a button.
- On macOS the menu bar has the app menu, Edit, and Window (issue 1056).
  Edit has Undo, Redo, Cut, Copy, Paste, and Select All. Window has Minimize,
  Zoom, and Close. Quit asks the same question as closing the window. Linux
  and Windows have no such menu.
- The window itself never scrolls; only panels inside it do, and a wheel
  turned past a panel's end goes nowhere (see
  [docs/decision-window-never-scrolls.md](decision-window-never-scrolls.md)).
  The wheel scrolls the panel under the pointer, else the one in focus, and
  only the dialog while one is open (see
  [docs/decision-wheel-routing.md](decision-wheel-routing.md)).
- No built-in code editor beyond a small text editor for quick fixes in the
  file tabs (see File viewer). "Open in editor" launches the configured one; a terminal editor
  opens as a new session.
- A command palette (Ctrl+Shift+P, Cmd+Shift+P on macOS, or the title bar
  button) searches actions and worktrees. It opens the same dialogs as the
  buttons.
  - With a worktree selected it is scoped to that worktree's repository: a
    chip in the box names the repository and worktree, and rows do not
    repeat them. Backspace in the empty box, or the chip, widens it to every
    repository. With nothing selected it starts unscoped.
  - With nothing typed, entries are in sections: In the worktree (terminal,
    agents, Redraw terminal while a session's terminal shows, Save terminal recording
    then too while Settings, Terminal records, Rebase, Open
    in editor, Done, and Collapse all folders while the Files view shows),
    In the repository (New worktree,
    Open existing branch, New arena, Fetch now, Set up Timber, Clean up
    merged), the
    repository's worktrees with the current one marked and their sessions'
    marks, and App (next session, next working agent, one "Go to agent:"
    entry per working agent, Show chops, Run a chop, Show files,
    Show changes, Settings, Add repository). Actions that cannot run now are
    left out and named in one line under the list.
  - A command with a keyboard shortcut shows it at the end of its row, Ctrl
    on Linux and Windows and Cmd on macOS, as its own tooltip names it, the
    key as set in Settings, Shortcuts. The chip's tooltip gives the full
    repository and worktree names.
  - Typing ranks matches. Scoped, this repository's come first, then other
    repositories' worktrees under "Other repositories", never their actions.
    An action that cannot run is found too, dimmed.
  - A line under the list says what the highlighted entry does, or why it
    cannot run.
- Ctrl+Shift+J (Cmd+Shift+J on macOS) shows the next session that needs
  you, in any repository, the one that has waited longest first, and after
  those the sessions that are done, the one that finished first first. It
  selects the worktree, shows the session, and gives it the keyboard;
  pressed again, it goes on to the next one and around. A done session
  goes from the list once it has been on screen and the person moved on,
  and one that finishes on screen never joins it. After the window
  reloads, those already waiting or done are taken in the order they
  started. While any are listed, the title bar says so, each part in its
  state's color with its shape: "2 need you", "1 done", or both, and a
  click does the same as the shortcut. With none the key does nothing and
  the title bar shows nothing. The command palette has "Show next session
  that needs you or is done", with the shortcut beside it.
- **Working agents** (issue 561). Apart from the button above, and after
  it, the title bar says "3 working" with the Working mark (a ring of fading dots)
  while any agent works, in any repository, and shows nothing when none
  does. Agent sessions count, and so does a Terminal chip while an agent
  typed into it runs there and reports working (issue 693, Linux only, as
  the chip's mark is): each once. A plain terminal never counts, even when
  its program reports working, and neither does a sleeping session or one
  whose task needs you. Its tooltip names the key: "Show working agents
  (Ctrl+Shift+M)". A click opens a menu under it of every working agent,
  the one that has worked longest first, each with its agent's mark, its
  session name, "repository / branch", and how long it has worked ("45s",
  "14m", "2h 5m"), the time going on while the menu is open. The menu takes
  the keyboard at its first entry; Up and Down move and wrap, Home and End
  jump, Enter or a click shows that session as a notification's click
  does (its worktree selected, the session shown, its sidebar row scrolled
  into sight, and its terminal given the keyboard), and Escape closes the
  menu and gives the keyboard back to the button. A press outside closes
  it, and so does the last agent stopping. Ctrl+Shift+M (Cmd+Shift+M on
  macOS) goes to the next working agent in the menu's order, wrapping
  around, and does nothing with none; like Ctrl+Shift+J a terminal never
  gets it. An agent leaves the list when it needs you, is done, ends, or
  closes, and joins it at the end when it works again. How long comes from
  the main process, so it holds after the window reloads. The palette has
  "Show next working agent" with the key, and "Go to agent: <session>"
  with "repository / branch" for each working agent. A typed agent's
  chip name does not say which agent runs there, so its entry adds it,
  "Go to agent: Terminal 2 (Codex)", and searching "codex" finds it; its
  menu entry shows the agent's mark, and its accessible name says
  "Terminal 2, running Codex" as the chip's does. A typed agent leaves
  the list when it is done, needs you, or exits to the shell. Like any
  new default, Ctrl+Shift+M takes the place of a key a person had saved for another
  shortcut, which then goes back to its own default, or to no key. `bun run dev:web`
  starts with agents working in timber and api-server, one that needs you,
  and one done.
- **Where the agent status sits** (issues 783 and 887). Settings, Layout,
  Window has "Agent status", After the name or Top right, right by default,
  after Side panel side. Top right is the order above: the breadcrumb takes
  the free space, then the waiting button and the working agents, then the
  plan limits and the palette button. After the name draws the waiting
  button and the working agents right after the branch, separated only by
  the title bar's gap; the free space falls after them, and the plan limits
  and the palette button stay at the right. The order of the parts, and so
  the order the keyboard reaches them, is the same in both places, as are
  the chips' tooltips, shortcut hints, and clicks, and the working agents'
  menu opens under its button. The chips never shrink or wrap: in a narrow
  window the repository and branch are cut short, each with its tooltip,
  wherever they sit: at the right the repository takes at most 45% of the
  breadcrumb, and after the name the two share the room evenly, so a name
  shorter than its half stays whole while the other gives way. In a window
  too narrow for everything the title bar runs out of room the same way in
  both places, with the chips never drawn under the plan limits. The names stay put as the chips come and go. A
  settings file saved with Top left, the place After the name replaced,
  loads as After the name. The choice is saved with Save, as Sidebar side
  is, and moves the chips with no restart. The Settings search finds it by
  "agent status", "needs you", and "working".
- **Plan limits** (issue 555). A button after the waiting button and
  before Chops shows each agent's mark and its 5-hour window, such as "42%",
  by the owner's choice even when the weekly window is more used; a plan
  without one, such as Codex Free, shows its first window (monthly). The
  percentage and each detailed meter use their own reading's color: green
  (`--untracked`) below 50%, the theme's blue (`--ahead`) from 50% to below
  80%, amber (`--behind`) from 80% to below 95%, and red (`--error`) at 95%
  and above. The theme's colors can be adjusted on the percentage for
  text contrast. At 80% or higher, the number is bold, with a warning triangle
  and the accessible text "nearly used up". An agent whose limits are on
  but that gave no numbers shows a muted dash. When one agent has two accounts, such as two Claude subscriptions
  with their own config folders, each of its marks is followed by what is
  left of its row's name without the agent's words ("Personal" for "Claude
  Personal"), cut short with an ellipsis; one account shows no name. The
  button is hidden until the first reading, and while every agent
  with its limits on is signed out. Settings, Layout's "Plan limits" puts it
  in the title bar (the default) or at the foot of the sidebar, right of the
  Settings gear, with no border until hovered or open; there the popover
  opens upward, toward the workspace on either side.
  When the accounts do not all fit (issue 1177), the button shows those that
  do, whole and in their order, then a count of the rest, such as "+2", or
  only the count, such as "+4", when not even one fits. When a counted
  account is at 80% or more, the count is bold with the warning triangle,
  and its number takes the color of the most used account it counts. What
  fits is worked out again as the room or a reading changes, so the sidebar
  never scrolls sideways for the readout. In the title bar the repository
  and branch give up their room first, so accounts are counted only once
  that is gone. The button's accessible name always lists every account,
  and a click anywhere on it opens them all. The popover is never taller
  than the room in the window, and scrolls inside itself.
  A click opens "Plan limits": one section per account, the row's name and
  mark, when it was read ("Read 2 min ago", or "Reading..." while asked,
  the last numbers kept), and a row per main window with its label (5-hour,
  Weekly, Monthly, from the window's length), a bar, the percent used, and
  the reset time in local time: today the time ("Resets 4:30 PM"), within
  a week the weekday ("Resets Fri 9:00 AM"), further out the date ("Resets
  Dec 28"). A model's own limits, such as Claude's Fable weekly limit or a
  Codex model's, or a group's, such as Antigravity's "Claude and GPT
  models", sit under "<model> only" below the main windows and never
  set the button's number. An answer that cannot be read is a status in the
  section, never a dialog: "Not signed in" or "Usage unavailable", each
  saying the app asks again in 5 minutes. Refresh asks every agent again at
  once, whatever the 5 minutes. With two sections or more, each has its own
  Refresh, a small circular-arrow button right of its heading ("Refresh
  <row name>" as its name and tooltip), which asks only that account again
  at once: only its section says "Reading...", and every Refresh waits
  while it is asked. A section with no key has none, nor does a lone
  section, which the readout's Refresh covers. When is the time of the
  numbers, which Claude Code gives (issue 677): when it could not ask for
  newer limits it answers its last, and the section says how old they are,
  such as "Read 17 min ago", with a line under the heading, "Claude Code
  could not ask for newer limits; these are its last ones.", in the muted
  text color, whose tooltip says "A running Claude Code session can show
  newer numbers." The line shows when the numbers were 5 minutes old or
  more when read, and not while the section is read again. The foot says each agent's own command
  reports its limits or its vendor answers the API key saved in Settings,
  and the app never reads an agent's sign-in.
  A Codex account with free resets shows a line after its windows, such as
  "2 resets available · next expires Dec 28" (the weekday within a week).
  Hovering the line shows each reset's title, such as "Full reset (Weekly +
  5 hr)". "Use a reset" sits at its right. A reset cannot be undone, so the
  button first asks: the line gives way to a bordered box that says "Use one of your 2
  Codex resets, "Full reset (Weekly + 5 hr)"? It resets the limits now and
  cannot be undone." Cancel is focused and comes first; "Use reset" is
  second. While it runs the button reads "Resetting..." and is disabled.
  Then a status line says what it came to:
  - "Limits reset.", and the limits are read again at once;
  - "An earlier try already reset the limits, so no second reset was used.",
    with the limits read again too;
  - "Nothing to reset yet, so no reset was used.";
  - "No resets left.";
  - "Could not use a reset. Trying again never uses a second one."
  The question goes when what it says changes, as when the count does.
  An account with no resets shows no line, only the last status.
  Claude Code, Cursor, and OpenCode have no resets.
  Cursor (issue 556) shows "Included" (its month's included usage), "Auto",
  "API", and "On-demand" (spend against its own limit, only when it has
  one), all resetting at the end of the billing period; its button number
  is Included. With no key saved its section says "No API key" and how to
  make one, and it is left out of the button, so it never sits there as a
  dash; the readout is hidden while every agent is signed out or has no
  key, so a person with only such an agent and no key finds the guidance
  in Settings, Agents. A key Cursor refuses says "Key not accepted", and to
  check that it is right and that its plan covers it, or to remove it and
  paste a new one.
  OpenCode (issue 1062) shows OpenCode Go's "5-hour", "Weekly", and
  "Monthly" windows, each with its own reset time; its button number is
  5-hour. Without a key, or with a key OpenCode refuses (also one of an
  account without OpenCode Go), it reads as Cursor does. Escape or a
  press outside closes it, and the keyboard goes back to the button. The
  button's description names each agent's 5-hour window and says when it
  is nearly used up.
- Whenever a session is brought to the person (the shortcut, the title bar
  item, the palette entry, a click on a desktop notification, a session
  just started, or a prompt chop or review sent to a running agent), its worktree's row comes into sight in the sidebar (issue
  524): its repository's section expands if it was collapsed, every
  repository group around it unfolds, its list of agent worktrees opens,
  and the sidebar scrolls the row into view once it is drawn, only as far
  as needed, so a row already in sight does not move. What was expanded or
  opened is saved in the layout, as if the person had done it. A filter
  typed in the sidebar is left as it is: a row it hides stays hidden, and
  nothing scrolls. A plain click on a row does not scroll, since that row
  is in sight already.
- The side panel shows the selected worktree's files, its changes, the
  chops, or its repository's bots, workflows, or containers, one at a time, and
  remembers which one showed. There is one way to open each view: a strip
  of buttons, the rail, 44 pixels wide at the window's edge on the panel's
  side, always in sight, with Files, Search, Changes, Chops, Bots, Workflows, and
  Containers from the top (Search only while "Find and replace" is on, and
  Chops only while "Use chops" is on), or in the person's own
  order (issue 832). Drag a button up or down to move it: a press becomes a
  drag after a few pixels, so a click still shows or hides a view, a line
  shows where it will land, and Escape puts the drag away. A view the saved
  order does not name goes at the end, and Chops keeps its place while it
  is off. A rail button shows its view, switches the panel to it,
  or, pressed while its view shows, hides the panel; the keyboard stays on
  the button. The rail is a vertical toolbar with one tab stop: Up, Down,
  Home, and End move between its buttons. Each button's tooltip, opening
  toward the inside of the window, says "Show files" or "Hide files", the
  key as set, and the count; Chops adds "saved commands and agent
  prompts". Changes counts the worktree's review notes (blue) and Bots the
  bot items of the selected worktree's repository that need you (amber);
  other repositories' items are not counted there. Containers counts the
  running containers in no worktree that are not marked Expected (amber),
  as of its last read, so it has no count until the view was shown once. A count shows on the
  button's corner up to 99, then "99+", with the full count in its tooltip
  and its name ("Bots, 2 need you"), and shows while the panel is hidden
  too; at 0 there is none. A right click, Shift+F10, or the menu key on
  the rail opens a menu: "Move up" and "Move down" for the button it is on,
  each only where there is a place to go, with the keyboard staying on the
  button that moved; "Move side panel to the left" (or right), "Side
  panel settings…", and "Hide side panel" while it shows. The title bar
  has no panel buttons. Ctrl+Shift+E (Cmd+Shift+E on macOS) shows or hides
  the files from any focus, Ctrl+Shift+G the changes, Ctrl+Shift+K the
  chops, Ctrl+Shift+B the bots, Ctrl+Shift+O the workflows, and
  Ctrl+Shift+H the containers (H for Docker's whale), each
  pressed while another view shows switching to its own. The bots', the
  workflows', and the containers' keys are first choices, checked against the app's own keys
  and the editor's, but not yet on each desktop, whose own keys may take
  them; they can be set in Settings, Shortcuts. Ctrl+Shift+W, the natural
  key for workflows, merges a pane's tabs. Shown by a
  key or the palette, a view takes the keyboard: Files its selected row,
  Changes its selected file, Chops its search box, or its first chop when it has none, Bots its first item,
  Workflows its first row's New worktree, or Retry or the empty view's
  button, Containers its list, which the arrow keys then scroll. Hidden by its key, the keyboard goes
  back where it was, or to the view's rail button when that is gone; Close
  does the same. Hidden while the keyboard is elsewhere, the keyboard
  stays where it is. The command palette has "Show chops", "Show files",
  "Show changes", "Show bots", "Show workflows", and "Show containers",
  each "Hide" while it shows, and "Move
  side panel to the left" (or right). The diff's Review button, which also
  shows a hidden Review section, "All
  chops", and "Hide side panel" under a narrow diff still lead there
  too.
- Settings, Layout, Window has "Side panel side", Left or Right, under
  Sidebar side, right by default, with a small drawing of the window's
  parts. It applies at once, as the rail's menu and the palette do. The
  panel and the sidebar may sit on the same side: then, from the window's
  edge, come the rail, the panel, the sidebar, and the workspace. Each
  resize edge stays on its panel's inner side, toward the workspace. On
  the panel's edge an arrow key moves the edge the way it points, so the
  arrow away from the panel's side widens it; Shift takes bigger steps,
  and Home and End go to the limits.
- Under it, "Side panel order" lists the rail's buttons, top to bottom,
  each with a button to move it up and one to move it down, and "Reset to
  default" (issue 832). It applies at once too. Chops is not listed while
  it is off, and the hint says it keeps its place.
- The Containers view (issue 1619) lists the Docker containers of the
  selected worktree's repository, running or not, one line each, under their
  worktree in the sidebar's order. A worktree with none is left out, and a
  repository with none says "No containers in this repository". A line has a
  dot, filled while the container runs, its Compose service, and the host
  ports it publishes, each a button that opens it at the address the Ports
  item uses. Its tooltip has the rest: the container's name, image, state,
  since when, and where each port leads. A state other than running or
  stopped, such as Restarting, is said in a word. ⋯, which slides in on the line
  with the pointer or the keyboard, a click on the line, a right-click, and
  Shift+F10 open its menu: what can be done to it (see below), open or copy
  each port's address, and copy the container's name. A worktree's name folds its containers, and one
  with none running starts folded and says "stopped".
- Under them, "Not linked to a worktree" lists the machine's containers in no
  worktree of any repository in the app's list, whichever repository is
  selected, each with why: "Its worktree was deleted", "Started from" its
  folder, or "Started on its own" for one Compose did not start. "Expected"
  says a running one is meant to be there: it moves to a group of that name
  and the rail no longer counts it, until Undo. The mark is kept by the
  container's name, on this machine, for every repository. When a
  repository's worktrees could not be listed, a line there names it, as its
  containers may be among these. Docker that is missing, stopped, or not
  permitted is one quiet line, never a dialog. The view reads at once, and
  about every 5 seconds while it and the window show.
- What the view does to containers (issue 1620). At rest a line is only a
  name and its ports. With the pointer or the keyboard on it, Stop (or Start)
  and ⋯ slide in at its end and the ports make room, in 0.14 seconds, or at
  once with reduced motion. For the first 0.3 seconds they take no press, so
  one meant for a port stops nothing. A worktree's name has one button, Stop
  all while something runs and Start all otherwise; its right-click menu has
  both. These, and Restart in the menu, run at once, and their tooltip is the
  exact Docker command: an id is 64 characters, too long to stand under a menu
  entry, so these entries are the only ones with a tooltip. The menu, which a
  click on the line opens too, has Remove last, off with "Stop it first" while
  the container runs. A container in no worktree has only ⋯ beside Expected,
  and that group's own ⋯ has Stop all… and Remove stopped…, which leave out
  those marked Expected. These two, Remove…, and the palette's "Stop containers", "Start containers", and
  "Remove stopped strays" (the one place the interface says stray) open a
  dialog with the containers and the exact command. Remove's starts on
  Cancel and says that volumes are kept. Nothing is forced: a running
  container is stopped first. The dialog closes at once, and the rows say
  "Stopping…" until the containers were read again. What Docker says of one
  that failed shows in red under the group's name, with Dismiss, and the
  others carry on. With the view hidden a toast says how it went. The two
  actions on all containers in no worktree are off, saying why, while a
  repository's worktrees could not be listed, and on Windows (issue 1644).
  A phone shows the same view (see Containers under Phone).
- The workspace keeps at least 360 pixels. The panel is 240 to 560 pixels
  wide and never more than a third of the window. When it cannot fit
  beside the workspace, as in a narrow window or at a large zoom, it opens
  on top of it next to the rail, with a shadow and the line "The window
  is narrow, so the panel lies on top. Esc hides it." Escape, a press
  outside it, Close, or its rail button hides it then.
- The files are a tree of the
  worktree's folders, folders first, `.git` left out. A click or Enter on a
  file opens it in a preview file tab of the Workspace panes, and a double
  click in a kept one (see File and diff tabs); its row stays marked while
  it shows; a click, Enter, or the Right and Left arrows open and close a
  folder. Up, Down, Home, and End move through the rows, and Tab reaches
  the tree as one stop. What Git ignores shows too, dimmed, and a screen
  reader hears "Ignored"; an ignored folder such as `node_modules` opens
  like any other, and is read only when it is opened. The panel's header
  has no control for it: Settings, Layout, "Show ignored files", on by
  default and saved, hides ignored entries, and the tree that shows is read
  again once it is saved. A folder with more than 1,000 entries shows the
  first ones and says how many more there are; then the ones Git does not
  ignore come first, so ignored output never pushes a tracked or changed
  file out of the tree. What shows updates when files are made or removed in a folder that
  is open. Links are listed as links and never opened as folders.
  Each changed file shows its Git status letter at the right edge of its
  row, in the letters and colors of the Changes list: M modified, A added,
  R renamed, U untracked, ! conflicted, and the rest. A folder with changed
  files anywhere below it shows a quiet dot at its right edge, open or
  closed, so the dots lead down to each change; its tooltip and a screen
  reader say how many, such as "3 changed files", and a file's say its
  status, such as "Modified". The marks always show the uncommitted work,
  what `git status` lists, even while the Changes view compares with the
  base. A file staged and edited again has one mark, the staged one, and a
  conflict wins over any other. Deleted files have no row, so no mark, and
  no folder counts them; they stay in the Changes view. The marks follow
  the disk without reopening the panel, as files are made, saved,
  committed, or reverted. When more than 5,000 files changed, a line above
  the tree says some may have no mark. The marks add no button, toggle, or
  filter: they are always on.
  The Files view's header has the worktree's name after its title, then
  Collapse all folders and New file before Close (issue 757, issue 755). Under the header, "Filter
  files" lists the files whose name holds the text, case ignored, each
  under its folders, open; a folder's name alone does not match. It reads
  the worktree's whole file list, as quick open does, since the tree reads
  a folder only as it opens, and shows at most 500 files, with a line to
  type more past that. "No files match" says so when none does; Escape in
  the filter, or its clear button, empties it and the tree shows again.
  Each level of the tree indents 12 pixels for five levels, then 5, so a
  deep file keeps room for its name. With no worktree selected, the body
  says to pick one; while it reads, grey rows show after 200 ms; a failed
  read is a red note with the reason and Retry; a worktree with nothing
  but `.git` says "This worktree has no files".
  Collapse all folders closes every open folder of the selected
  worktree's tree in one press, nested ones too, so only the top-level
  entries show. A folder opened after that is read again. The open file
  stays open, and its row is marked again once its folder is open. The
  tree's tab stop moves from a row that is hidden to its top-level folder;
  a keyboard press leaves the keyboard on the button. The button is dimmed
  and says why, in its tooltip and to a screen reader, while no folder that
  shows is open, the tree is empty, is not read yet, or could not be read,
  or no worktree is selected; it stays in the Tab order then. A tree that is
  read again, or fails to be, keeps it on while its folders still show. The
  command palette has "Collapse all folders", for the selected worktree,
  while the Files view shows; after it the keyboard is in the tree.
  New file (issue 755) opens a name box as a row of the tree, with the
  plain file icon until the name gives it its own: in the folder last
  clicked or moved to by key, in the folder of the file last chosen, or
  else at the top of the worktree. A closed folder opens for it, and a
  filter is cleared. Enter makes an empty file; a name with slashes
  (`src/util/new.ts`) makes the missing folders too. Escape, or leaving
  the box empty, cancels and makes nothing; leaving it with a name typed
  keeps the box and the name. Once made, the folders on its way open,
  its row is the tree's selected row, marked new (untracked), and it
  opens in a file tab of its own (not a preview) in edit mode, Markdown too, with the keyboard in
  the editor at its start. A refused name stays typed, with why under the
  box: an empty name or part, a `.` or `..` part, `.git`, a backslash, a
  name Windows cannot use (`<>:"|?*`, control characters, `CON` and the
  other device names, a trailing dot or space), a name that is there
  already, a folder on the way that is a file or leads outside the
  worktree, or a failure of the disk. The button is dimmed with the
  reason, as Collapse all folders is, until the worktree's files are read.
  There is no new folder, rename, or delete here.
  Each row shows an icon before its name, from Material Icon Theme. A file
  is matched by its exact name first (`package.json`, `Dockerfile`,
  `.gitignore`), then by its extension, longest first, so `store.test.ts`
  gets the test icon and `store.ts` the TypeScript one. A folder with a
  well-known name (`src`, `tests`, `docs`, `.github`, `node_modules`) gets
  its own icon, and every folder's icon opens and closes with it. Letter
  case does not matter. Anything else gets the plain file or folder icon,
  never a blank. A light theme uses the theme's light drawings of the few
  icons that have one. The theme's rules that name a path, such as
  `.github/FUNDING.yml`, are not used: a row matches by its own name. The
  icons are SVG files that ship with the app, each loaded only when a row
  shows it, and screen readers skip them; the name says what the row is.
- **Bots.** The side panel's Bots view lists the bots in `.timber/bots/` of
  the selected worktree's repository, as Timber reads them (see
  docs/architecture.md, "Bots"). At the top, under "Needs you", are the
  bot items that need you and have no session: a staged worktree, a notify
  match, a pull request with no commits, a merge that does not hold every
  change, a pull request closed without merging, or a take that failed.
  Each has Open issue and Dismiss, and a staged one Start agent, which
  starts the bot's agent (the one it names, or the default agent) in the
  staged worktree with the bot's prompt and selects it; a named agent that
  is not in Settings, Agents starts nothing and says so. Each new item also
  raises a desktop notification while Settings, Notifications has them on,
  such as "planner staged #12" or "review-watcher found ABU-7"; a check
  that finds more than three at once raises three and then one saying how
  many more need you. A click brings the window forward. At most three
  cards show; "and N more" shows the rest (issue 757). Below is one row
  per bot: its name, cut with an ellipsis and whole in its tooltip, its
  state as a pill with a dot, tinted by state, and its on switch at the
  right edge; under them, each on one line cut with an ellipsis and whole
  in its tooltip, its level, trigger, cap, and
  interval ("Start · label bot:bug · cap 2 · every 5m"), and its last log
  line; then its Slack line, with Connect Slack or Reconnect at its end;
  then its actions line, with Approve… when it needs it and Log on the
  left and its "⋯" menu at the right. The state is Invalid, with Timber's error, for a file Timber
  refused, and for a Slack answer bot whose agent has no read-only mode
  ("<agent> cannot answer from Slack: it has no read-only mode Timber
  knows"); Cannot run, with why, for a bot whose workflow `.timber.toml`
  lacks; Needs approval for a bot that is on but whose file or workflow
  settings changed since it was approved (it does not run until approved
  again, with "Approve…" on the row, the one action that is a button);
  On; or Off. Neither an invalid bot nor
  one that cannot run has a switch, unless it is still on, so it can be
  turned off. If the file changes while the approval is open, the bot
  still needs approval after "Approve and turn on", and the app says so. Edit, in the row's "⋯" menu, opens the bot's file, an invalid
  one too, in a file tab of the primary checkout, where the approval is
  read from. Turning a bot on that was approved for its file as it is
  turns it on at once. Otherwise the approval dialog shows the file
  exactly as read, and says that approving also covers what `.timber.toml`
  adds when it runs: the workflow, the agent with its command and
  arguments, the setup hooks, and the list of copied ignored files while
  copying is on. Cancel has the keyboard, Enter does not
  approve, and "Approve and turn on" saves the approval and turns the bot
  on. A file that cannot be read, is binary or too large, or is not right
  in `.timber/bots/` cannot be approved. Turning a bot off keeps its
  approval. Each row's Log, folded until its button unfolds it under the
  actions line, holds its latest 50 lines, newest first, and under it the skip list, the issues its checks leave out, with
  Retry on each. The "+" (New bot) opens a dialog with the seven
  templates, Bug fixer, Security fixer, Dependency bump, Docs fixer,
  Planner, Review watcher, and Column picker, each with what it does, and
  a name; it shows the `timber __app-bot new` command, and once Timber
  wrote the file it opens in a file tab of the primary checkout. A new bot is
  off. With a Timber that has no bots for apps the view says so, and New
  bot is dimmed with the reason. The header has New bot before Close and
  the repository's name under the title; with more than six bots a
  "Filter bots" box under it narrows the rows by name. While the bots are
  read, grey rows show after 200 ms; a failed read is a red note with
  Retry; with none, "No bots in this repository" offers New bot; with no
  worktree selected the view says to pick one. Shown by Ctrl+Shift+B or
  the palette, the view gives the keyboard to the first card that needs
  the person, else to the first bot's switch (its "⋯" when it has none),
  or to Retry or New bot in those states.
- **A watch bot's row** (issue 1553) says "Runs on a schedule · 2 jobs"
  under its name, and lists each job under its Slack line: its name (its
  schedule in the tooltip), Next run or Not scheduled, Last run or Not run
  yet, "Last run failed." with why, and "Could not read:" with the sources
  the run could not read. While the bot is on, each job has Run now, which
  opens a dialog with the job's command before running it. Its approval
  says it posts to Slack, shows each job's command and every file in
  `watch.files`, and cannot be approved while one of them cannot be shown.
  Its Connect Slack asks for the bot token alone, and says to invite the bot
  to its channels. A phone shows the bot and its switch, without the jobs.
- **A bot that may not start its agent** (issue 1254) still takes the issue
  and makes the worktree, then stages it: the item under "needs you" says why
  in the provider's words, such as "Timber cannot start Grok by itself." with
  the reason, and the bot's log says "No agent started for <key>: <why>".
  Start agent starts it, since the person asked. The same holds for an issue
  someone other than the bot's owner asked for in Slack: "Someone other than
  the bot's owner asked for this in Slack, so no agent starts by itself. The
  owner can start it in the Bots view."
- **Slack in the Bots view.** A bot with a `slack` block has a Slack line
  under its summary: "Slack: not connected" with Connect Slack; "Slack:
  connecting…" (its app is made and waits for its tokens) with Connect
  Slack, which goes on from installing it and never makes a second app;
  "Slack: connected"; "Slack: owned by <name>" for a bot whose app is
  connected on its owner's machine, with nothing to press, since a second
  Connect would make a second app for one bot (a teammate's machine cannot
  read the owner's name, so it shows their member ID); or "Slack: connection
  lost: <reason>" with Reconnect, which tries the socket again. The bot's
  "⋯" menu holds, after Edit, Callers… (on the machine holding the bot's
  tokens, and not for an answer bot, which answers its owner alone, on their
  own sign-in) and Disconnect Slack, which forgets the tokens here and keeps
  the app in Slack. Connect Slack opens a dialog in three steps, each
  with a button that opens Slack's page in the browser: (1) only when no
  App Configuration Token is saved for the workspace, its access and
  refresh tokens, from Your App Configuration Tokens on Slack's apps page;
  (2) Slack makes the app and its settings page opens; (3) install it to the
  workspace there, then paste the Bot User OAuth Token (`xoxb-`, on Install
  App) and a new app-level token with `connections:write` (`xapp-`, on Basic
  Information), each field saying where its token is. The fields hide what
  is pasted, and the tokens stay on this machine. A bot whose app waits
  for its tokens goes straight to step 3 without opening the page again.
  Slack's reason shows in the dialog when a step fails, and the step stays
  for a retry; when the first start fails, step 1 is offered, to start over
  with new configuration tokens. Cancel and Escape work except while a step
  is sent. Once
  connected, the bot file names the app and its owner, for the owner to
  commit, and a toast says so. Callers… lists the workspace's people with a
  box each and a filter; those listed already are checked and fixed, and
  Add callers writes the chosen member IDs into the file, to commit. Other
  apps' bot IDs, and taking callers out, are edited by hand. A Slack bot's
  log adds "Called by <name>", "Refused <name>", "Replied", and "Reply
  failed: <reason>", never what was written. With a Timber that reads no
  `slack` blocks there are no Slack controls, and a bot whose file has one
  (which that Timber refuses) says "Slack needs a Timber built from its main
  branch".
- **Workflows view.** The side panel's Workflows view (issue 831) lists the
  named workflows of the selected worktree's repository, from its
  `.timber.toml` and the machine's defaults, in Timber's order, one card
  each: the name, the description when it has one, and the agent it
  starts: "Starts claude" (the program only, never its arguments, which
  can hold tokens), "No agent" for a workflow that turns it off, or
  "Starts codex, the default agent" for one that sets none, as it then
  starts the repository's default agent, or "Starts no agent." and why,
  in the words of `describeNoDefaultAgent`, when there is no default agent. Each card has New worktree, which
  opens the New worktree dialog with the workflow picked in both New branch
  and Existing branch, so the Timber command with `--workflow` shows before
  it runs, and Edit, which opens Settings at the workflow's form: in
  Repository when the repository's `.timber.toml` sets it, in Machine when
  the repository takes it from there (a read of the repository's own
  settings decides, as Edit is pressed; should another dialog come up
  while that read runs, Edit opens nothing). "Add a workflow" under the list
  opens a new workflow's form in its place, inside the panel, never
  Settings: the fields of Settings' own form, the repository's
  `.timber.toml` it is saved in, the say-so when Git tracks that file, the
  Timber command Save runs, and Cancel and Save. Its name takes the
  keyboard, and Escape cancels it. What is typed stays while the panel is
  hidden or shows another view or repository, until it is saved or
  canceled. Once saved the workflow is listed and its row takes the
  keyboard; a refused save says why and keeps what was typed, and after a
  change outside the app, Read again puts it on the settings as they are
  now. While `workflows = false` hides every workflow the form does not
  open: the view says so, with Open Settings. A workflow for every
  repository is made in Settings, Machine. While the list is
  read, grey rows show after 200 ms; when Timber cannot list it, a red note
  gives its reason, with Retry, and "Add a workflow" under it; with none,
  "No workflows in this repository" says where they come from and offers
  "Add a workflow". The list is read as the view shows a repository and
  again when Settings closes, as it may have saved one, not on every
  reload or as other dialogs close. Shown by Ctrl+Shift+O or the palette ("Show
  workflows"), the view gives the keyboard to the first card's New
  worktree, or to "Add a workflow" or Retry.
- **Running bots.** While the app is open, also with its window hidden,
  each bot that is on and approved on this machine checks its tracker at
  once and then every `every`, never twice at once, and takes the issues
  it finds up to its cap, less its worktrees still running. Nothing it does
  selects a worktree or takes the keyboard. Its worktree shows in the
  sidebar like any other, with a "bot <name>" badge on its second line
  ("Taken by the bot <name> on this machine." in its tooltip and
  description), so taking over is selecting it. At `start` and `pr` its
  agent starts there with the bot's instructions, the issue's key, title,
  and link, and at `pr` "Commit your work when you are finished."; at
  `stage` the worktree waits under Needs you with Start agent. When Timber
  skipped the setup hooks, the setup session starts first, as for New
  worktree. A notify bot raises an item for each issue that matches, and
  again only after the issue stopped matching. A take that fails puts the
  issue on the bot's skip list until Retry, with an item that says why. A
  bot whose agent cannot start (a named agent not in Settings) stages its
  worktree with the reason. The log says each check and take with its
  Timber command, what it took, and why something failed. A bot whose file
  changed pauses as Needs approval; a bot turned off stops. A restart keeps
  the badges, the skip lists, what counts against each cap, and a staged
  worktree's item.
- **A pr bot's pull request and done.** When a `pr` bot's agent reports
  done, or ends, the app opens a pull request for its worktree, titled
  "<key>: <title>", a draft unless the bot says `draft: false`, with the
  issue's link and the bot's name in its body, and moves the issue as the
  bot's `pr` event says. A worktree with no commits ahead of its base gets
  a Needs you item instead ("<branch> has no commits ahead of its base, so
  no pull request was opened."), which goes once it has a commit and the
  pull request opened. Once the pull request merged, on GitHub or
  Bitbucket, Timber checks that every changed file landed, and the issue
  is marked done as the bot's `done` event says, closing a GitHub issue.
  When Timber cannot check a Bitbucket merge, the bot's log says why,
  and the check is tried again less often. A bot never runs `timber done`
  and never removes its worktree: that is Done or Clean up merged, run by the
  person, so a bot's review follows the author rule above. Its pull request
  is the person's to delete the review of only when GitHub says the signed-in
  login opened it; one a bot opened with another login keeps its review
  (`--keep-review`). A merge that does not hold
  every change gives an item listing the paths and writes nothing; a pull
  request closed without merging gives an item, and the issue is not
  marked done. An issue already further along is said in the log and left
  where it is. The log shows each Timber command before it runs. A
  worktree stops counting against the cap once its pull request is open.
- The chops panel is the side panel's Chops view.
  Its rail button, or Ctrl+Shift+K (Cmd+Shift+K on macOS,
  or the key set in Settings, Shortcuts; the button's tooltip names the key
  as set), shows or hides it from any focus, also from a terminal. Shown by the key,
  it takes the keyboard; hidden while it has the keyboard, the keyboard
  goes back where it was, or to the Chops rail button when that is gone. Its
  Close button only hides it. Its inner edge resizes it like the sidebar's
  (240 to 560 pixels, never above a third of the window), and whether it
  shows and its width are remembered. Commands and prompts share one list,
  a line for each chop (issue 1451): the icon of its kind and its name, cut
  with an ellipsis when it is too long. ⋯ and Run, Send, or Copy lie over the
  end of the line, and show while the row has the pointer or the keyboard, or
  its menu is open; Run goes through the palette's path and asks before a
  `.timber/chops.json` chop's first run. What a chop runs shows on hover or
  focus, not always, in **the chop's card** beside the panel: its name and
  description, its whole text in mono, which scrolls inside the card when it
  is long, where it runs or which agent it goes to (or why it cannot), whose
  it is ("Yours, for every repository", "Shared in .timber/chops.json"), its
  sound, and "Asks before its first run" until that run was approved. The
  card also has a star, Copy, Edit (View for a `.timber/chops.json` chop),
  and Run or Send. It shows after the pointer rests on a row for 350 ms,
  sooner when the keyboard moves to one, and at once by a click or Space,
  which also puts it away; while one shows, the next follows quickly. It
  stays while the pointer or the keyboard is in it. Escape closes it and
  nothing else, and gives the keyboard back to its row. It lies on the side
  of the panel with more room, or by the row when neither side has enough,
  always inside the window. None shows during a drag or beside an open menu,
  and scrolling the list closes it. The arrows, Home, and End move between
  tiles, rows, and group headings, Enter runs a chop, and Tab goes on
  through the row's ⋯ and Run into its card. With more than seven chops a search box ("Search 12 chops") sits
  under the header, which ends with a button for commands and one for
  prompts, each with its count in its tooltip: pressed, it shows only its
  kind, and pressed again, both. **Searching** (issue 1452) lists the best
  match first, with no headings: names that start with what was typed, then
  names with a word that does, names with it anywhere, names whose words'
  first letters it is ("ds" finds "Deploy staging"), then a match in the
  text, then in the description. Favorites come first among equals, then recent chops, the last run first,
  then the person's order. What matched is bold and underlined in the name; a
  match in the text shows that part of it, in mono, under the name. The
  first result is picked: Up and Down pick another, Enter runs it, and
  Escape clears the search, all with the keyboard still in the box, and the
  picked chop's card shows. The footer then names these keys, or says why
  the picked chop cannot run. Typing a character on a row starts a search
  with it; Down in the empty box goes to the first row, and Up from there
  goes back. When nothing matches, the panel says "No chop matches" (or
  "command" or "prompt" with only that kind shown) and offers New chop with
  the name typed. Results are not moved: no drag starts, and Alt+Up and
  Alt+Down tell a screen reader to clear the search first. With seven or
  fewer there is no box, and the key gives the keyboard to the first chop; with three or fewer a "New chop" row ends the list. The
  header has New chop before Close. The footer is
  one line, cut with an ellipsis and whole in its tooltip, and says where
  the next command runs: the selected
  worktree, "Runs in feat/import-csv"; or, when something listed cannot run,
  why. Where a prompt goes is in its card. While the chops are read, grey rows show
  after 200 ms; a failed read is a red note with Retry; with none yet, the
  empty view says what a chop is and offers New chop. The menu of one of
  the person's own chops ends with Edit and a red Delete; every chop's also stars it and copies its
  text as listed to the clipboard, with a toast that says so. With no worktree
  selected the chops last
  read stay listed, and Run is disabled with the reason. Running a command
  or sending a prompt shows the Workspace tab, and the keyboard stays on
  the Run or Send that was clicked, since the panel stays open (the palette
  and the chop search, which close, give it to the new terminal); copying
  leaves the view as it is. The panel's "+" (New chop) opens a form that
  takes the list's place (issue 1454): the header has a back button and
  "New chop", with no search box, footer, or Close, which the rail's button
  and the shortcut still do. It asks for the kind, a Command and Prompt
  switch preset from the kind the list is held to, the name, and what to run
  or ask the agent. "More options" folds away the description, For (this
  repository or every repository), the agent for a prompt, and the sound; it
  starts open when a description or a sound is set. Cancel and Save end the
  form. A double click on a row, or Edit in its menu (its actions button, a
  right click, Shift+F10 or the menu key), opens the same form as "Edit
  chop". Back, Cancel, and Escape return to the same place in the list, with
  the keyboard on the same chop. While a save waits, the form takes no change
  and nothing else opens; a failed save keeps the form and says why. Delete
  asks nothing: the chop goes at once, the keyboard moves to the chop beside
  it, and a toast says "Deleted Seed the database." with Undo, which brings
  back its text, place, star, and sound, and gives it the keyboard. A delete that
  cannot be saved keeps the chop, and a toast says why; an Undo that cannot
  be saved says why too, and offers Undo again. A `.timber/chops.json` chop's menu has
  View in place of Edit and Delete: the same layout, read-only apart from its
  sound, with one Close and a note that making one's own chop with the same
  name takes its place. The form says when a name takes the place of
  the file's chop or of the person's chop for every repository. One form
  at a time; it survives hiding the panel and selecting another
  repository, names the repository it was opened for beside its title then,
  and saves for that one. Saving
  writes the same list Settings, Chops shows, under the same rules, and
  never the repository file; with the saved settings unreadable, the panel
  changes nothing and says why. A chop for every repository hidden by one
  of the same name for this repository is not listed, so it is changed in
  Settings. With no chops, the panel says what a chop is ("Chops are saved
  commands and agent prompts to run in a worktree."), then that there are none and how to
  make one, and offers New chop. Each
  chop's star, in its card and its menu, pins it to
  Favorites; starring puts it last there, and unstarring puts it first in
  the rest. **Tiles, recent chops, and groups** (issue 1453): the favorites
  are tiles 36px high under a "Favorites" heading, two side by side and
  never more, or one in a narrow panel. One click runs a tile's chop, and
  its icon turns into a play mark under the pointer or the keyboard; a
  chop that asks before its first run still asks. A tile has no ⋯: its menu
  opens with a right click, Shift+F10, or the menu key, and its card shows
  on rest or with Space. The rest is under "Other chops". From 13 chops,
  counted before any kind is chosen, "Recent" follows the favorites: the last
  three run that are no favorites, wherever they were run from (the panel,
  the palette, a worktree's menu, or a phone), which keep their place below
  too. Then "All chops" has a group for each first word three or more chops
  share, in the alphabet's order, whatever its case, and "Other" the ones
  without one. A group's heading is its word and its count; its rows hang
  from a line, with the shared word dimmed, in the person's order. From 21
  chops the groups start closed. A click, Enter, or Space on a heading opens
  or closes it, and Right and Left do; that is remembered for each
  repository. A chop saved into a closed group opens it.
  **A running chop** (issue 1455) has a blue dot, 8px and pulsing, in place of
  its icon on its row and its tile, and a tile no play mark. A closed group has
  the dot between its word and its count while one of its chops runs, an open
  one leaves it to the row. Run or Send is "Show" then: it goes to the session,
  as a click on the tile does, starts nothing, and is never disabled. The menu
  begins with "Run again" or "Send again". Only the selected worktree counts. A
  command runs until its shell reads the next line, not until its terminal
  closes; a prompt while its agent is Working. Where the app cannot tell, on
  macOS, on Windows, and in a shell without bracketed paste, a command has no
  dot and Run stays Run. The chip of the session has the same dot while a
  command runs in it; an agent's chip keeps its own status mark. A chop keeps
  its dot when it is renamed or its text is edited; one deleted leaves it on no
  other, whatever its name. The dot stands still under reduced motion, and a
  screen reader hears "running" after the chop's name.
  Dragging a row or a tile moves its chop, with a line where
  it will land: beside a tile, between rows, or under the heading of a
  closed group. Dropped on the tiles, or on the drop zone shown
  at the top while there is no favorite, it is added to Favorites; a tile
  dropped below them leaves, into its own group or the rest, and the click
  that ends a drag runs nothing. A recent chop's row goes only to Favorites.
  Escape puts the drag
  away. Dragged near the top or bottom of the list, or past it, the list
  scrolls, faster nearer the edge, so a chop can go anywhere in a long
  list. Alt+Up and Alt+Down move
  the focused chop one place within its part (Favorites, its group, or the
  rest), never across it, as Alt+Left and Alt+Right do on a tile, and the
  keyboard stays on the control that had it. On a recent chop's row nothing
  moves, and a screen reader hears why. A screen reader hears the new
  place ("Deploy, 2 of 4 in Favorites."), or that the chop is already
  first or last, also when the same words are said again. Commands and prompts share one order. The order and the
  favorites are kept for each repository in the app's settings, never in
  the repository, so a `.timber/chops.json` chop can be starred and moved
  and the file never changes; with the saved settings unreadable, nothing
  moves and the panel says why. Renaming a chop, in the panel or in
  Settings, Chops, keeps its place and star, also while the list is read
  again; renamed to a name the order held before, such as a deleted
  chop's, it keeps its own place, not that one. A chop deleted and made
  again with the same name gets its place and star back. A worktree with
  no session offers at most three chops in its empty pane, both kinds, in
  this order, so the favorites come first and a star or a move shows there
  at once; with more than three, a quiet "All chops" button shows the
  panel, or gives it the keyboard when it shows already, and never hides
  it. The palette, the "+" menu, and "Insert chop" keep the
  listed order. Each chop may have a sound, or none: the form's Sound
  field, under More options, picks it with the same choices and Play
  button as Settings, Notifications, and the chop's
  card shows its name. A `.timber/chops.json` chop's View has the
  same Sound field, saved at once in the app's settings, never in the
  file. The sound plays when the chop starts: a command's terminal opens,
  a prompt starts its agent or goes to a running one. Nothing plays while
  a chop asks before its first run, when it fails to start, or for
  "Insert chop" and copying a prompt. It goes through the player that
  alerts use, with its rules: one sound at a time, so a chop's sound can
  make an alert's sound that comes within its few seconds skip (the
  notification still shows), and none longer than 4 seconds. "Play each
  chop's sound" in Settings, Chops (on by default) silences every chop and
  keeps each chop's choice. "Use chops" in
  Settings, Chops, turns the feature off: no button, panel, or chop
  shortcut, and no chops in the palette, the "+" menu, the empty pane, or
  "Insert chop". The saved chops are kept. The mock's Ctrl+Alt+C was a
  placeholder: on Windows AltGr reaches the page as Ctrl+Alt, so it would
  take characters such as the Polish "ć", and in a terminal it is Escape
  then Ctrl+C to the program. Ctrl+Shift+K keeps the app's pattern and
  takes nothing from a terminal program, which cannot tell it from Ctrl+K.
  Chosen by analysis; not yet checked against each desktop.
- Ctrl+Shift+T (Cmd+Shift+T on macOS) searches and runs a chop, as the
  task shortcut does in editors such as Zed, from any focus, also from a
  terminal, with the chops panel shown or hidden. Pressed again, it
  closes. "Run a chop" in the command palette opens it too. It opens a box over the palette's frame, with the selected
  worktree named at its right ("in feature-x") and a chip for which kinds
  show. Typing searches names and text: a name that has the typed words
  comes first, then a name with its letters in order, then a text that
  has the words anywhere, then a first line with its letters in order;
  the matched letters are marked. Within each, the chop last chosen to
  run in the repository is on top, then favorites, then the panel's
  order; with nothing typed, the last chop, then favorites, then the
  rest. The last chop is remembered until the app closes. Each row shows
  the kind, the name, and a command's first line in mono, or where a
  prompt goes ("to Codex"); the highlighted chop's whole text shows under
  the list, so what runs shows before it runs. Enter runs it in the
  selected worktree through the panel's path, asking first for a
  `.timber/chops.json` chop as the panel does. Ctrl+Enter (Cmd+Enter on
  macOS) shows its text to edit for this run only: Enter runs the edited
  text once, Shift+Enter adds a line, Escape goes back to the list, and
  the chop stays as saved. An edited `.timber/chops.json` chop still asks
  for the file's text first, and the question shows the edited text that
  runs once approved. Tab shows only commands, then only prompts, then
  every chop again; Shift+Tab goes back. A chop that cannot run says why
  under the list, and Enter does nothing. The mock's Alt+Shift+T was a
  placeholder: on macOS Option+Shift+T types a character, in a terminal it
  is Escape then T to the program, and on Windows Alt+Shift switches the
  keyboard layout. Ctrl+Shift+T keeps the app's pattern, clashes with none
  of its keys or the text editor's, and takes nothing from a terminal
  program, which cannot tell it from Ctrl+T. It is the new-tab key of
  several terminal apps, which Timber has no use for. Chosen by analysis;
  not yet checked against each desktop.
- Ctrl+P (Cmd+P on macOS) opens quick open, a box on the palette's frame
  over every file of the selected worktree, named at its right ("in
  feature-x"), from any focus, also from a terminal. Pressed again, or
  Escape, it closes. "Quick open a file" in the command palette opens it
  too, and with no worktree selected says to select one first. Typing
  finds files by name: a file whose own name has the typed letters in
  order comes first, then one whose path has them, and a query with a `/`
  is matched against the whole path; within each, files Git does not
  ignore come first, then the better match, then the shorter path. The
  matched letters are marked in the name and in the folder, which shows
  dimmed after it. Case and spaces are ignored. At most 50 rows show.
  Files opened lately in the worktree come first (issue 1417): with nothing
  typed, under "Recently opened", newest first, with the rest under "Other
  files"; while typing, the ones that match, ahead of better matches, with
  no heading. A file that is no longer listed is not shown. The window
  remembers 20 files for each of 20 worktrees, across restarts; a file
  outside the worktree is not remembered, and the phone's recent files are
  its own. A query ending in `:line`, or `:line:column`, such as `store.ts:120`,
  opens the file there, and the line under the list says so ("Enter opens
  src/store.ts at line 120."). Enter or a click opens the highlighted file
  in a file tab, as the Files view does. A file with unsaved edits keeps
  its own tab, since typing kept it, so nothing is asked. Ignored files are listed, as the Files
  view lists them, while Settings, Layout, "Show ignored files" is on, as
  it is by default: after the others and marked "ignored". The files are listed once when the box opens, at most
  50,000; past that, or when Git takes too long over the ignored ones,
  the line under the list says only the first are searched. Ctrl+P is
  taken from shells on purpose, as Ctrl+N and Ctrl+T are: there it
  recalls the previous command. With no worktree selected, or its folder
  missing, the key goes on to the program. A settings file with Ctrl+P
  saved for another shortcut gives that shortcut its default back, as for
  Ctrl+N and Ctrl+T. The desktop window has not been checked yet.
- Ctrl+Shift+F (Cmd+Shift+F on macOS) opens search in files (issue 734), a
  box on the palette's frame, as quick open is, over the text of every
  file of the selected worktree, named at its right ("in feature-x"), from
  any focus, also from a terminal and the text editor. Pressed again, or
  Escape, it closes. "Search in files" in the command palette opens it
  too, and with no worktree selected says to select one first; with none
  selected, the key goes on to the program, as Ctrl+P does. Opened with
  the key, the box starts with the text selected where the keyboard is
  (issue 760): text selected on one line in the editor, a diff, a
  terminal, or rendered Markdown, exactly as selected; in the editor with
  nothing selected, the word at the cursor, as VS Code does. A selection
  across several lines, text the search cannot take, no word at the
  cursor, or opening from the command palette starts with an empty box.
  The starting text is selected, so typing replaces it, and it is
  searched as if typed. Typing searches once it pauses for a moment, and
  each keystroke stops the search still running. The text is literal,
  not a pattern, and case is ignored unless it has a capital letter.
  A Whole word box beside the field, or Alt+W (Option+W on macOS), finds
  it only where no letter, digit, or underscore touches it, so `get`
  does not find `getUser` (issue 754); Shift+F12 in the editor opens the
  box with it on.
  Binary files and files Git ignores are skipped; untracked files Git
  does not ignore are searched. Each row is one matching line: the line,
  its leading spaces left out and every match
  marked, in the monospaced font, then the file's path and line number,
  dimmed ("docs/plan.md:6"). A very long line shows the part around its
  first match, with "..." where it was cut. While a newer search runs, the
  last rows stay and the line under the list says "Searching...". Enter or
  a click opens the file in a file tab with the caret on the match; a file
  with unsaved edits keeps its own tab, so nothing is asked. At most 500
  lines show; past that the line under the list says "Only the first 500
  matches are shown.", and a search still running after 10 seconds stops
  and says only the matches found by then are shown. No replace in the
  box, no search across several worktrees, and no filters by folder or
  file type: people open the worktree in their own editor for that. The
  list scrolls inside the box. The desktop window has not been checked
  yet. With "Find and replace" on, the key, the palette, and Shift+F12 open
  the Search view instead (below).
- Find and replace (issue 1661) is one switch in Settings, Editor, off
  until it is turned on. It behaves as VS Code's where nothing here says
  otherwise. While it is off, Ctrl+F and Ctrl+Shift+F do what the rest of
  this document says, and there is no replace row and no Search view.
  - In the open file, Ctrl+F opens the find widget, a box over the top
    right of the text, with the find row alone, and Ctrl+H (Cmd+Option+F
    on macOS, where Cmd+H hides the app) opens it with a replace row. The
    text moves down so the box does not cover the first line. An arrow
    button at the box's left shows and hides that row, and the keys switch
    it while the box is open, keeping what was typed.
  - The Find field holds Match case (Aa), Whole word (ab), and Use regular
    expression (.*), and the Replace field Preserve case (AB). Beside them
    are the count ("3 of 12", "No results", or "Bad pattern"), Previous,
    Next, Find in selection, and Close, then Replace and Replace all. Alt
    (Option) with C, W, R, P, or L turns the switches from either field.
    A regular expression matches within a line, or across lines when it
    names a line break, and `$1` and `$&` in the replacement are what it
    found. Preserve case gives the replacement the capitals of what it
    replaces: all capitals, none, or the first letter's. Find in selection
    keeps to the text selected when it is turned on, which is shaded, until
    it is turned off or the widget closes.
  - Enter in the Replace field replaces the selected match and moves to the
    next; with no match selected yet it selects the next one. Replace all
    is one undo step. Replace changes only the unsaved text, and Save
    writes it. A read-only file has no arrow and no replace row, and Ctrl+H
    opens its find row.
  - The editable Uncommitted diff has the same widget. Its Replace all
    covers the whole file, lines not shown included, which then show, and
    Replace does nothing to a removed line but moves on. A pattern there
    matches within one line. Find in selection keeps to text selected in
    the diff's editor; a diff that is only read has no such button.
  - The Search view is the side panel's, under a magnifying glass on the
    rail, ordered there as the other buttons are. It has the find field
    with the same arrow and replace row, and Match case (Aa) and Whole
    word (ab, Alt+W) switches inside it. Both start off: case is ignored
    until Match case is on. Matches are grouped by file, one row for each, with a count
    for each file and a total. Files fold. Up and Down move through the
    rows, Left and Right fold a file. A click or Enter opens the file at
    the line, and the list stays. Ctrl+Shift+F starts it with the selected
    text, and Shift+F12 lists a name's references there, with Match case
    and Whole word on.
  - With the replace row shown and a replacement typed, each row shows the
    old text struck through beside the new. A row's replace button shows while
    the row is pointed at or has the keyboard. A row replaces its one match,
    a file's row all of that file's, and both act at once. Replace all
    asks first, saying how many matches in how many files.
  - A replace changes only matches that are listed, and writes them to
    disk. A file changed on disk since the search is skipped and named, as
    is one with unsaved edits or being saved, one reached through a link,
    one that is not UTF-8 text, and one over 1024 KB. Line endings and a
    byte order mark stay. When the search stopped at 500 matching lines
    or after 10 seconds, or the list at 2,000 matches, the view and the
    question say that only the listed matches are replaced. Afterwards the view says how many matches in how many
    files were replaced and what was skipped, and searches again. The
    changes show in Changes like any other. There is no undo of a replace
    across files beyond Git's.
- Settings, Shortcuts, under Workflow after Chops, lists the app's
  shortcuts with their keys as set, in groups (issue 596): General (open
  the command palette (Ctrl+Shift+P), quick open a file in the selected
  worktree (Ctrl+P), search the text of every file in the selected
  worktree (Ctrl+Shift+F), Settings (Ctrl+,), the next session that needs you
  (Ctrl+Shift+J), the next working agent (Ctrl+Shift+M), and the session
  chips from a terminal (Ctrl+Shift+S)), Panels (show or hide the files
  (Ctrl+Shift+E), the changes (Ctrl+Shift+G), the bots (Ctrl+Shift+B),
  the workflows (Ctrl+Shift+O), and the containers (Ctrl+Shift+H)), New (New worktree for
  the selected worktree's repository (Ctrl+N), a new terminal session in
  the selected worktree (Ctrl+T), and a new agent session there with the
  default agent (no key until one is set)), and Chops (the chops panel
  (Ctrl+Shift+K) and the chop search (Ctrl+Shift+T), listed while "Use
  chops" is on). These are the defaults; every key this document names is one
  of them, and each can be set to another. A key is set by pressing it in
  the field: Ctrl and a letter or a digit, with or without Shift, or Ctrl
  and a comma, such as Ctrl+T, Ctrl+5, Ctrl+Shift+K, or Ctrl+, (Cmd on
  macOS). The agent session's field shows None until a key is set, and its
  Reset gives it none again. Ctrl+N and Ctrl+T are taken from shells and
  agents on purpose: in a shell Ctrl+N recalls the next command and Ctrl+T
  swaps two characters; anyone who wants those back sets another key.
  Each of the four runs what its palette row does. With no worktree
  selected, no repository, no default agent to start, or a session already
  starting there, a key that needs one does nothing, and it never reaches
  the program in a terminal either; with another dialog open the key is
  that dialog's, so a shortcut field in Settings can take Ctrl+N or
  Ctrl+T. A new session shows in the Workspace tab and takes the keyboard.
  The palette names each key on its row (the agent session's on the
  default agent's Start row), and so do the tooltips: Settings at the foot
  of the sidebar, the selected worktree's repository's New worktree "+",
  the Workspace tab's "+" and its empty pane's Open terminal and default
  agent's Start buttons. A browser tab keeps Ctrl+N and Ctrl+T for itself;
  the desktop window has not been checked yet. A key saved before these
  shortcuts that is now one of their defaults, such as a palette moved to
  Ctrl+T, is dropped when the settings are read, and the new shortcut keeps
  its default. Alt chords are left out,
  since AltGr reaches the page as Ctrl+Alt on Windows and Option types
  characters on macOS. Every shortcut works anywhere in the window, a
  focused terminal and the text editor included, so the program in a
  terminal does not get its key; General's line says so once, for every
  group. A key that a terminal, the
  text editor, text fields, or zoom keep is refused with the reason, and so
  is one another shortcut has now; the key shown stays. Those kept are
  Ctrl+C, Ctrl+D, Ctrl+Z, and Ctrl+\ (stop, end, or suspend a program in a
  terminal), Ctrl+Shift+C and Ctrl+Shift+V (a terminal's copy and paste),
  the editor's save, find, find next, undo, redo, redo a selection, and
  comment (Ctrl+S, Ctrl+F, Ctrl+G, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z,
  Ctrl+Shift+U, Ctrl+/), select all, cut, and paste in the editor and text
  fields (Ctrl+A, Ctrl+X, Ctrl+V), and zoom (Ctrl+=, Ctrl+-, Ctrl+0, and
  Ctrl+Shift+0, a zoom key on some keyboards), and the keys macOS takes
  first (Cmd+Q, Cmd+W, Cmd+H, Cmd+M, and the screenshot keys Cmd+Shift+3,
  4, and 5). A keypad digit is not a digit key. On macOS the refusal says what
  Cmd and the key does there, or, for a key such as Cmd+D that does
  nothing there, what it does on Linux and Windows, since a shortcut is the
  same key on every computer. On a keyboard where the chord types a zoom
  key, as Ctrl and the 6 key types Ctrl+- on AZERTY, the field says it
  zooms. A chop shortcut keeps its key
  with "Use chops" off, so turning chops on never puts two shortcuts on one
  key; a clash with it says to turn chops on to change it. Reset goes back
  to the default. They save with the section's Save, are kept in the app's
  settings (`shortcuts`, only the ones that differ from the default), and
  take effect at once: the window, a focused terminal, every tooltip, and
  the palette follow the key as set, and a default set aside reaches the
  page and the program as if the app had none. Below them the Fixed keys
  group lists the keys that stay as they are: moving between sessions,
  copy and paste in a terminal, and zoom. Ctrl+C and Ctrl+V are listed there
  only while they copy and paste in a terminal (Settings, Terminal, issue 901).
  The Terminal group has one key, Ctrl+F at first, to find text in the focused
  terminal (issue 1126). It is the one shortcut that works only in a terminal,
  so it may have the text editor's Ctrl+F. The group's line says that it works
  only while "Find text in a terminal" is on in Settings, Terminal.
- Settings, Computers, after Phone, is the computers this one can reach (issue
  1648). Its intro is "Other computers this one can reach. Each runs its own
  Timber.", with a "Phone" button, labelled "What connects to this computer", that shows
  Phone.
  Each action takes effect at once (`SettingsPage`). Its groups:
  - "Add a computer" says where the link comes from, then "Link from the other
    computer" in mono, "Name" (left empty, it takes its own), and Add, off
    while there is no link. Both fields clear once added, so the link does not
    stay on screen.
  - "My computers" says that Remove forgets a computer here only, and that it
    lists this one until revoked there. A card per computer: its name with
    "Check again", "Rename" (the name becomes a field with Save and Cancel),
    and "Remove"; below, its addresses in mono and whether it is reachable, not
    reachable, or no longer takes this computer. They are asked each time the
    section comes into view. "No computers added yet." with none.
  - While the keys are locked, the reason and "Unlock keys" show above.
- Settings, Speech, after Computers, turns speech to text on (issue 922). It is
  off at first and changes nothing else on screen. Its group "Speech to text"
  has one switch, "Turn speech into text", saved at once, and says that the
  audio stays on this computer. Its group "Speech model" names the model and
  its maker, with the size, the license, the languages, and the memory it
  takes, always in view, so they are read before Download. Under them is one
  line that says where it stands and the buttons that fit: Download the
  model; a progress bar and Cancel the download; Try again after a failure,
  whose reason is in the danger color; and Remove the model, also while the
  switch is off. The line is announced when the state changes, not at each
  percent. Nothing in the window records: only a phone's microphone button
  uses it (issue 829).
- Settings, Phone, after Shortcuts, is the phone section. Its intro is
  "Watch and control worktrees, sessions, and agents from your phone or another
  computer on the same Wi-Fi, or anywhere through Tailscale." Each action takes effect at
  once, so it opens with the shared header and no Save (`SettingsPage`), and
  each on or off setting is the shared switch. Its groups are in this order
  (issues 597 and 1647); the last two hold the switches that came after the
  first three were planned, so Connection stays short:
  - "Connection": the "Let phones connect" switch, off by default, with the
    address in mono under it, outside its label but describing it, while the
    bridge runs, and the hint "Paired computers connect this way too.". When
    Tailscale gives the desktop an https address, that shows above the Wi-Fi
    one; why it gives none, when it is on, is a plain hint, not an error.
    What goes wrong shows here and nowhere else in the section, in the error
    color: a problem the bridge has, such as a port in use, which also
    describes the switch, and how the last action failed, as an alert. The
    buttons that can fail sit further down, so a new failure scrolls this
    into view, while the keyboard stays on the button that was pressed.
    While locked keys are why the bridge is off, "Unlock keys" sits under the
    problem, as in About. An agent's key field and Connect Slack show it the
    same way, and Connect Slack starts again once the keys are there.
  - "Connect a phone" ("Steps for an iPhone or an Android phone, on the same
    Wi-Fi. No code to type."), shown whether the bridge runs or not: one filled
    button, "Connect a phone", which opens [the dialog](#connect-a-phone-issue-1224)
    (issue 1224). Closing it comes back here.
  - "Paired phones": a card per phone, in a list of that name, with its name
    and a danger Revoke button on top and, below, "Connected now" or "Last
    seen" and how long ago. A phone with notifications on shows
    "Notifications on" after its state, and a quiet "Send test" button,
    which sends one test notification; that it was sent is told under the
    cards. "No phones paired yet." shows when there are none.
  - "Connect a computer" ("A link to open in a browser on another computer, on
    the same Wi-Fi.") and "Paired computers" (issue 1647), the same two groups
    for computers, with "No computers paired yet." when there are none.
  - "Problem reports" ("Sent with Report a problem on a phone: what its page
    saw, as a file an agent can read."): a card per report, the newest first,
    with its line of what went wrong ("No description" without one) and a quiet
    "Copy path" button on top and, below, the phone's name, the time, "Screenshot"
    when one came, and the file's path in mono. "No reports yet." shows when there
    are none.
  - "Phone notifications" ("These need Let phones connect. A phone turns
    notifications on in its own Timber page, opened from the HTTPS address
    and added to the home screen. A paired computer that turns them on gets them too."): "Notify phones when an agent needs you"
    (issue 460), "Notify phones when an agent finishes", and "Notify phones
    when a terminal rings its bell" (issue 825).
  - "What phones may do" ("These need Let phones connect, and apply to paired
    computers too. Each is on until you turn it off."): a switch per permission, each with a hint. These hints
    run longer than others, since they say what a paired phone is trusted
    with. "Let phones resolve merge conflicts" (issue 817): "A paired phone or computer
    can keep one side of a conflicted file, then continue or abort the merge
    or rebase." "Let phones edit files" (issue 823): "A paired phone or computer can
    change and save any text file of a listed worktree, ignored files such as
    .env included, but not Git's own files under .git." "Allow adding and
    removing repositories from phones and computers" (issue 914): "A paired phone or computer can
    browse the names of folders in your home folder, hidden ones left out,
    add a repository it finds there, and remove one from the list. It can
    open terminals in a repository it adds, so turn this off unless you
    trust every paired phone and computer." "Allow making and changing issues from phones and computers" (issue 1166):
    "A paired phone or computer can make an issue, comment on one, and assign one, in the
    repository's tracker and as you. Each shows its command first. Moving an
    issue needs no permission." "Allow Done, Discard, and removing containers
    from phones and computers" (issues 458 and 1621): "A paired
    phone or computer can remove a worktree with Done, which deletes its folder, its
    local branch, and its uncommitted changes and ends its sessions,
    throw changed files away with Discard, and remove stopped Docker
    containers, keeping their volumes. Each shows its command first."

  The switches of the last two groups are disabled while Let phones connect
  is off. All are on by default (issue 1223) except "Notify phones when a
  terminal rings its bell"; a `phone.json` from before then reads as if it
  were new in this, once.
- No tooltip covers a menu. Whatever opened a menu (a More button, a
  chop's actions button, the terminal "+", a session chip, a worktree row,
  a repository, group, or arena header) has no tooltip while the menu is open, and
  gets it back when the menu closes; its name stays. A marker or button
  inside a row or header keeps its own tooltip: a right-click opens the
  menu at the pointer, over it. Menu entries have no tooltips: an entry's
  words are in sight, a disabled one's reason shows under it, and any more
  it has to say is its description, for assistive technology only. Buttons
  that open a dialog keep their tooltips, since the dialog's backdrop
  covers them.

## Sidebar

- Worktrees are grouped under collapsible repository headers. Selecting a
  worktree in another repository switches to it.
- A repository's header stands apart from its worktree rows: the whole row,
  with its controls, sits on a quiet tint of its own, in every theme quieter
  than a selected row and a step deeper under the pointer; its name is in
  the main text color, a step larger and heavier than a worktree's; and each
  repository after the first has a hairline and extra space above it. An
  unavailable repository's name stays faint.
- Drag a repository header to move it; a line shows where it will land.
  Alt+Up and Alt+Down move a focused header one place. The order is
  remembered between runs.
- Drag a worktree row up or down to move it inside its own repository (issue
  418), the primary checkout too, so `main` can sit at the bottom. A press
  becomes a drag after a few pixels, so a click still selects, and the click
  that ends a drag selects nothing. The pointer may be over the row's second
  line, but not over a control beside it, such as the pull request's or
  issue's link or Pull. A line shows where it will land, and nothing shows where it would
  stay. Alt+Up and Alt+Down move a focused row one place and the keyboard
  stays on it; the row's tooltip ends with "Drag to reorder, or press Alt+Up
  or Alt+Down." and its `aria-keyshortcuts` names the keys. A row never
  leaves its repository, nor, with Group by tag on, its tag's rows (issue
  1526, below): the places
  are the other rows of its tag in its own list, so a
  pointer above them lands first, below them last, and over another
  repository, a group, or outside the sidebar lands at one of those two ends,
  never in another place. The Landing row, while it shows, stays first,
  backups stay last, and an arena's attempts keep to their arena and do not move. While a filter is
  typed, one of the Filters menu is on, or Sort by is not My order (issue
  1635), nothing moves, the rows do not
  say they can, and with only one row there is nothing to move. The order is saved per repository by worktree
  path, next to the repository order, and survives a restart; a worktree
  made later shows at the end, and one removed drops out and leaves the rest
  in order. A worktree removed and made again at the same path returns to its
  old place until the next move.
  The first worktree selected when the app opens is the first in the saved
  order, so with `main` moved down it is no longer the primary checkout.
  Pins, tag groups, and Sort by do not change it: a row drawn above it for
  its pin, its tag, or the sort is not the one selected. That row may turn
  out to be an agent worktree once the transcripts are read (issue 503);
  its list then opens, so it stays in sight.
- A worktree row can be pinned (issue 848): Pin in its menu, Unpin once it
  is pinned, both acting at once with no confirm, as Snooze does. Pinned
  rows sit first in their repository, under the Landing row while it shows,
  grouped by tag (issue 1526), each tag's in their saved drag order; the rest
  follow in the same way. A pinned
  row shows a small pin before its name, and its description starts with
  "Pinned.". A row moves only among the rows of its own block: dragged, its
  places are the other pinned rows (or the others), the line for the end of
  the pinned block shows under the last pinned row, and Alt+Up and Alt+Down
  stop at the block's edges, so a drag never pins or unpins. Since issue
  1526 each tag's rows are a block of their own, among the pinned rows and
  among the others. A row alone in
  its block does not say it can move. Unpinning puts the row back at its
  place in the saved order, which a move changes only for the rows that
  traded places. Only a top-level row has Pin: an arena's
  attempts and agent worktrees stay with their arena or parent. Pins are
  kept per repository in the saved layout, so they survive a restart; a
  worktree that a read of its repository no longer lists drops its pin,
  while a repository Timber could not read keeps them. Pins are the
  window's own: phones do not show them. A repository cannot be pinned:
  repositories already move by drag and into groups, and pinning them is a
  follow-up if it is missed.
- How every repository's rows are arranged is two choices (issue 1635),
  made from the Group and sort button after Filters, or in Settings, Layout,
  "Worktree rows", and saved in the app's preferences. **Group by tag**, on
  by default, keeps each tag's rows together as below; off, a row's tag
  changes only its color. **Sort by** is My order (the default, the dragged
  order), Issue, or Name. Issue puts the highest number first, by the issue
  Timber linked to the worktree: GitHub numbers, then Jira and Linear keys by
  project and number; worktrees with no linked issue, or one that cannot be
  read, follow by branch name. Name is A to Z by the name on the row, with
  numbers in number order. Pinned rows stay first and follow both choices,
  the list of agent worktrees under a row is sorted too, and arenas, the
  Issues row, and backups stay where they are. In Issue and Name nothing is
  dragged, Alt+Up and Alt+Down do nothing, and the saved order is not
  changed, so My order brings it back. The button's menu has a check box,
  Group by tag, and after a line one entry for each sort, the chosen one
  marked; its name and tooltip are "Group and sort", or "Group and sort: by
  Name" in another sort. Changing a choice keeps the selection. The phone
  follows both.
- A Filters button sits after the filter box (issue 848). It
  opens a menu of check box entries, each turning on or off on its own:
  first four filters, Hide snoozed worktrees (except the selected one and any with a
  review not seen yet, issue 1488), Hide the primary checkout (which holds
  the default branch), Only worktrees created with Timber (hiding those
  marked as not, issue 324; the primary checkout and a worktree whose record
  does not say stay), and Only detached HEAD (a worktree a branch is being
  rebased in is not one, issue 1544). After a line come the tags of
  Settings, Tags, each with its color (issue 1636). With none ticked every
  tag shows; with some ticked only their rows do, a row of any of them, and
  the other filters and the typed filter still apply. A worktree with no tag
  is Work, an agent worktree too, which is matched by its own tag, not its
  parent's: ticking Work also shows a Review parent whose agent worktrees
  have no tag. The selected worktree's row is hidden like any other, so
  changing a row's tag shows or hides it at once. Removing a tag in Settings
  unticks it. Another line sets the tags apart from
  Clear filters, which turns them all off and is off, saying "No filter is
  on.", while none is. All are off by default. They are kept in the saved
  layout and survive a restart, so while any is on the button is marked
  and shows how many, each ticked tag counting as one, and its name says "Filters, 2 on". They hold for
  every repository and combine with the typed filter: a row shows only when
  it matches what is typed and passes every filter on. A group with no row
  that shows is hidden, as with a typed filter, but unlike typing, the
  menu's filters open no folded group, repository, or list of agent
  worktrees, and the Landing row and backups stay. A repository with no row
  that shows keeps its header. An arena whose attempts are all hidden is
  not drawn. A menu too tall for the window scrolls inside itself, as does
  every menu drawn the same way. A top-level row that is hidden still shows while an agent
  worktree under it passes, with its list open on the rows that pass, as
  with a typed filter. With no row left in
  any repository, the sidebar says which filters hid them, "No worktree
  passes the filters that are on. Clear them in Filters to see more.".
  Snoozing a row while Hide snoozed worktrees is on hides it at once, or, if
  it is the selected worktree, once another is selected; Wake
  is then reached by turning the filter off. A hidden row shows again while
  its branch has a review round the person has not seen (issue 1488), and
  hides once the round is seen and another worktree is selected. Under the
  issues board or an arena's dashboard the selected worktree's row stays. A hidden row still counts
  where sessions are counted: the title bar's working agents and Needs you,
  and a folded repository's or group's summary. "Hide or show the snoozed
  worktrees in the sidebar" is a shortcut in Settings, Shortcuts, Sidebar,
  with no key until one is set, and a palette entry, "Hide snoozed
  worktrees" or "Show snoozed worktrees", does the same.
- Several rows of one repository can be picked and acted on at once (issue
  849). Ctrl-click a row (Cmd-click on macOS, where Ctrl-click is a
  right-click), or press Ctrl+Enter (Cmd+Enter) on it, to pick or unpick it;
  Shift-click or Shift+Enter picks every drawn row from the row last
  Ctrl-clicked, picked or not, to this one, in place of the picks before, as
  a file manager does. Agent worktrees in an open list and an arena's
  attempts count in the order drawn. A row of another repository starts the
  picks afresh there. Picking never changes the worktree shown, and keeps
  the keyboard on the row. Escape in the sidebar, a plain click on a row, or
  another worktree shown by any means clears the picks; a row hidden by a
  filter, typed or from the Filters menu, or by a folded list is not acted
  on. A picked row has a dashed border
  inside it, so it is told by a shape and never mistaken for the selected
  row's solid one, and its description starts with "Picked.". A line above
  the repository's rows says how many are picked and what to do with them,
  for the eyes and, as a status, for a screen reader. The row's
  `aria-keyshortcuts` names the pick keys and Delete. Dragging a picked row
  still moves only that row (issue 418) and keeps the picks.
  - A right-click on a picked row, or Shift+F10 on it, while two or more are
    picked shows the menu of the picked rows in place of the row's own:
    Snooze, Wake, and Done, each on only when it is for every picked row,
    and otherwise off with the first row that holds it back and why, such as
    "main: The primary checkout is never removed." With one row picked, or
    on a row not picked, the row's own menu shows, unchanged.
  - Each opens one confirm listing every worktree. Done's previews each
    one, as Clean up merged does, with Timber's default options, and
    shows every command Remove runs. Its "Delete my reviews for everyone"
    switch is Clean up merged's (issue 1183): the review of a pull request
    the person opened that has not merged is deleted only when "Delete my
    review on Done" is "Always", and when no other could be, the switch is
    not shown. A worktree whose
    removal would delete files or commits is listed with that loss, ticked
    like the rest, and the title is then "Delete anyway?" with Keep; one
    whose loss cannot be said, or whose preview failed, is skipped with the
    reason and opens its own Done dialog. The primary checkout is never
    listed. Snooze's says how many sessions of each go to sleep, Wake's how
    many sleeping sessions start; neither runs a Timber command. A box
    includes the agent worktrees nested under the picked rows (issue 503),
    off at first; Select all ticks only the picked rows, so only that box
    adds them. Snooze and Wake offer only those they fit.
  - Done is also the Delete key. While rows of the repository are picked it
    is about them, whichever row has the keyboard: two or more open their
    confirm, or, when Done is off for them, a toast says why; one opens its
    own Done dialog. With none picked, Delete on a row opens that row's Done
    dialog, when its menu offers Done. Both names are one action.
  - The worktrees go one after another in the background. One that fails
    never stops the rest, and one toast at the end says how many were
    done and names each that was not, as "Removed 2 of 3 worktrees in shop.
    Not removed: fix/rounding." A removal that failed stays on its row, as
    after Done; a worktree whose sleeping session did not start is named
    with that reason, and the pane says why. The picks stay after a
    confirm, so what was not done is still picked for another try.
- Each repository header has a "+" that opens the New worktree dialog
  directly, and a "Fetch now" control. Both, and More, always show, without
  pointing at the header first. When no branch of the repository tracks a
  remote, Fetch now is disabled, and its tooltip and the palette entry say
  "No branch of <name> tracks a remote, so there is nothing to fetch."; a
  fetch that finds nothing anyway says "Nothing to fetch for <name>" in a
  toast, never "Fetched". An unavailable repository's header has
  only More. An "Add repository" control sits
  below the list. The dialog's Arena (Beta) mode is disabled, with the reason
  as its tooltip, when the Timber found has no arenas for apps.
- An arena's attempts sit together under its header, "Arena <name>" with a
  "Beta" tag and a short detail ("2 attempts from main @ abc1234", or
  "1 attempt, codex-1 kept" after a pick). Each attempt's row shows its label
  instead of the branch, and its agent's state as any row does. A worktree
  belongs to an arena only when Timber lists it at that path and Git still
  has it as Timber created it, never because of its branch or folder name.
  Clicking the header shows the arena's dashboard in the main pane (see
  Arena dashboard under Workspace), and the header stays selected while it
  shows; no worktree row is selected meanwhile. The header has More, and
  the same menu opens from a right-click, Shift+F10, or the context menu
  key: it holds Color, as a repository's header has it (issue 891). Compare is on the
  dashboard. With a Timber that has `--take-name`,
  Keep gives the winner the arena's name (issue 530): the confirm step shows
  that command, says the branch becomes the arena's name and the folder
  moves, and lists the winner's sessions, which stop first and start again
  in the new folder, its agents in their conversations. After the pick the
  arena is one worktree, named as the arena was. With an older Timber, Keep
  says the winner keeps its attempt branch and to update Timber for that.
- An agent worktree, which a Claude Code session made for a subagent with
  a worktree of its own, is not a row of its own at the top (issue 503).
  Right under the row of the worktree the session ran in, one step in,
  sits a toggle line: a chevron and "8 agent worktrees" ("1 agent
  worktree"), in the secondary text color. It is collapsed by default.
  While collapsed it sums up the hidden rows' agents as a folded repository
  header does ("1 needs you, 2 working", Needs you first, unseen states
  only), in the color and mark of the most urgent one; with nothing to
  report it shows only the count. Open, it shows only the count, and the
  agent worktrees follow, one step further in, joined by a hairline at
  their left, each a full worktree row. Subagents run inside their
  parent's session, so a summary shows only for an agent worktree where
  the person opened a session of its own.
- The toggle line is a button with `aria-expanded`; its description says
  the count, open or collapsed, and the summary: "8 agent worktrees,
  collapsed. Agents: 1 needs you, 2 working." Click, Enter, and Space open
  and close it, and its tooltip says "Show the 8 agent worktrees made from
  <branch>" or "Hide ...". Open or closed is kept per parent, by its
  worktree path, in the saved layout, and survives a restart. Selecting an
  agent worktree by other means (the command palette, a notification, the
  next session that needs you), or a selection that turns out to be one
  once the transcripts are read, opens its list, so the selected row is in
  sight; the list can still be closed with it selected. When a session
  was brought to the person, the sidebar also scrolls to the row, and a
  selected row that moves into a list once the transcripts are read is
  scrolled to there.
- Agent worktrees keep the repository's saved order among themselves and
  never move: they cannot be dragged, Alt+Up and Alt+Down do nothing on
  them, and their rows say nothing about moving. Dragging the parent moves
  its toggle line and its agent worktrees with it, as one block, and Alt+Up
  and Alt+Down step among the top-level rows only. While a filter is typed,
  a list opens only when one of its rows matches, and shows only those; its
  parent shows with it even when the parent does not match, and a parent
  that matches with none of its rows keeps its list collapsed. A click on
  the toggle line then still opens or closes the list as remembered, which
  shows once the filter is cleared. A removal of
  an agent worktree whose list is collapsed is said in its group, as one
  whose row does not show. Which session made which worktree, and what
  this does not cover, is in docs/architecture.md, "Agent worktrees under
  their session".
- Each repository header also has a More button (three dots). It opens the
  repository's menu, as do a right-click on the header and Shift+F10 or the
  context menu key on it: "Clean up merged" first, then "Add to" or "Move to"
  each group, named with the groups around it ("Work › Client A"), "New
  group...", "Take out of" its group, "Icon...", "Color", "Settings...",
  which opens Settings, Repository, on that repository (issue 603), and
  "Remove from the list", which only changes the app's list. Closing
  Settings, by Escape or its Close button, gives the keyboard back to the
  repository's header. A missing folder still offers its
  own Remove.
- Repositories can be gathered into named groups, such as Work and Personal.
  There are none until the person makes one, and with none the sidebar looks
  as before. "New group" sits beside Refresh; it, "New group..." in a
  repository's menu, and "Rename" in a group's menu type the name in place:
  Enter saves, Escape cancels. An empty name or one another group has,
  among the groups with the same parent, ignoring case, is said under the
  field. Each group comes first, in order, with its repositories indented,
  and an empty group shows. Then come the repositories in no group, so a
  repository just added, which is in none, shows at the bottom (issue 759).
- A group can sit inside another, such as Work › Client A, at most three
  levels deep so the indentation stays readable. Inside a group its own
  repositories come first, then its subgroups, each indented one step more.
  With no group inside another, the sidebar looks as it did before nesting.
- A group header folds and unfolds the whole group, subgroups included, by
  click, Enter, or Space, and the fold is remembered. Each subgroup keeps its
  own fold, so opening the parent shows it as it was. A folded group sums up
  the agents of every repository inside it, at any depth, as a repository
  does, counts them all, and says "check" when one of them has a removal, a
  failed listing, or a missing folder. While a filter is typed, a group opens
  when anything inside it, at any depth, has a match, and a group without
  one is hidden.
- The group's More button, which always shows, a right-click, or Shift+F10
  opens Rename, "Icon...", "New subgroup...", "Move up" and "Move down" among the
  groups with the same parent where there is room, "Move into" each other
  group it can go inside, "Move to the top level" for a subgroup, and Delete group. A group
  is never offered itself or its own subgroups; a place that would nest it
  past three levels, or beside a group with its name, shows disabled with
  the reason. At the third level "New subgroup..." is disabled the same way.
  Deleting never asks, because its repositories and subgroups move up into
  its parent, or to the top level, and stay in the list.
- Dragging a repository header can reorder it, put it in a group (over the
  group's header, or anywhere in an open one), or take it out (below the
  last group, where a line under that group shows it). Alt+Up and Alt+Down
  move it among the repositories of its group, or among the loose ones.
- Dragging a group header over the middle of another group's header puts it
  inside that group, at the end of its subgroups, outlined while held there.
  Over the top of a header, or between groups, it lands before that group at
  its level; over the bottom of a folded or empty group's header, after it;
  below every group, at the end of the top level. A line shows where. Over
  its own header, or just beside its own subgroups, it stays where it is.
  Inside one of its own subgroups, or anywhere that would nest it too deep
  or beside a group with its name, the group under the pointer is outlined
  in the error color, and letting go says why in the sidebar's
  notice and moves nothing. Alt+Up and Alt+Down move a group among the
  groups with the same parent.
- Grouping only changes the app's saved list. No Git or Timber command runs,
  and nothing in a repository is touched.
- A repository or a group can show a small icon before its name, and a
  repository's icon also shows beside its name in the command palette: in
  the scope chip and on rows that name it. Groups have no rows in the
  palette, so a group's icon shows only in the sidebar. "Icon..." in the
  repository's or group's menu opens a dialog with what is set now, twelve
  bundled icons drawn in the text color, "Choose image file...", and
  "Remove icon". A choice is saved and shown at once, and the dialog stays
  open; Done or Escape closes it. Without an icon the header looks as
  before.
- An image file is a PNG, JPEG, or WebP of at most 32 KB and 512 pixels on
  a side, known by its bytes, never its name. A bigger file or anything else
  is refused with the reason in the dialog ("That image is 2.4 MB. An icon
  can be at most 32 KB."), and the icon stays as it was. SVG is not taken:
  it can hold scripts.
- A repository whose `origin` remote is one github.com or bitbucket.org
  repository is also offered its icon there: "Use the GitHub avatar of
  <owner>", since GitHub has no icon for one repository, or "Use the
  Bitbucket icon of <workspace>/<repository>". It is fetched once, when
  chosen, with no login, and a copy is kept, so the sidebar never waits on
  the network. While that copy is the icon, the button reads "Refresh the
  GitHub avatar" (or Bitbucket icon) and fetches it again. A fetch that
  fails, such as a private Bitbucket repository, which shows no icon without
  a login, says why in the dialog and leaves the icon in place. Jira and
  Linear are not offered: their images need a login only Timber holds.
- Icons are kept in the app's settings, never in the repository. Removing a
  repository or deleting a group drops its icon.
- Worktrees have tags (issue 409), so the sidebar tells kinds of worktrees
  apart, such as the person's own work and pull requests they review. A tag
  is a name and one of the theme's five tag colors, or a color of the
  person's own from the color picker (issue 531). Work, in the first tag
  color, is the default: a worktree with no other tag, such as one made with
  `timber new` in a terminal or by a bot, is Work. Review is in the second.
  More are made in Settings, Tags. Each row has a stripe in its tag's color
  down its left edge, and the worktree on screen trades it for a border all
  around in that color (see Look). The tag's name is in the row's tooltip
  ("Tag: Review") and at the end of its description, so it is never told by
  color alone, and the stripe has no shape or word of its own, so it never
  reads as a status: flags, counts, and pull request marks are words,
  letters, and shapes. The row is also tinted in its tag's color, unless
  Settings, Tags, "Worktree colors" is Left edge only (issue 1414), and a
  merged pull request draws the row's name in the merged purple (see Look).
- Inside each repository, with Group by tag on, as it is by default, the rows of one tag sit together, one tag after
  another in the order of the tags in Settings: Work first, then Review,
  then the others (issue 1526). A tag with no worktrees takes no space, and
  there is no heading: the colors already mark each group.
  Pinned rows stay first, grouped by tag among themselves. In a group the
  rows keep the order Sort by gives them (the saved one in My order), and a drag, Alt+Up, and Alt+Down move a row
  only inside its group: the line never shows outside it, a move never
  changes a tag, and a row alone in its group does not say it can move.
  Setting a row's tag, here or on a phone, moves it to that tag's group at
  once, at its place in the saved order, and the selected row stays
  selected. A tag removed in Settings puts its rows among Work's. The
  primary checkout follows its tag like any other row. Agent worktrees stay
  under their parent, whatever their own tag, and the Landing row, arenas,
  and backups stay where they are. The filters keep the groups, and
  Shift-click picks rows in the order shown. The phone's Workspace list
  groups the same way.
- The row's menu (a right-click, Shift+F10, or the context menu key) has
  "Tag" before Done. It opens the tags beside the menu, each with its color
  and the current one checked, by a click, Enter, Space, Right, or the
  pointer resting on it; in there Left or Escape goes back to Tag. Choosing
  one sets it at once, with no dialog. The palette's "Set tag..." does the
  same for the selected worktree in a small dialog.
- A repository's menu, a group's menu, and an arena header's menu (issue
  891) have "Color", which opens the five
  tag colors, named "Color 1" to "Color 5", "Custom...", and "No color".
  Custom... opens a small dialog, "Color of <name>", with the same choice as
  Settings, Tags, plus No color, the color picker open and the keyboard in
  its square, starting on the header's custom color or a green; Save saves
  it and closes, Cancel or Escape leaves it. A custom color checks Custom...
  in the menu, with its swatch. Headers have no
  tags and no default: a header has no color until one is picked, and its
  color colors only the header; each worktree keeps its own tag.
- Tags are kept in the app's settings, never in Timber's metadata: the list
  of tags in the preferences, a worktree's tag beside its saved repository,
  by the worktree's path, and a header's color beside its saved repository
  or group, an arena's beside its repository by the arena's name. A
  worktree's tag goes once a listing of its repository no longer names it,
  so a worktree made later at the same path is Work again. An arena's color
  goes at the first listing of its arenas after it is gone, as when its
  attempts were removed or its winner took the arena's name, but not while
  Timber could not read it or Git could not be asked about an attempt; and
  it goes when an arena of the
  same name is created, so a new arena starts with no color. A winner kept
  under its own attempt branch keeps the header, and its color.
- The app fetches every repository in the background, on an interval from
  Settings that can be turned off. A failed fetch, such as while offline or
  without stored credentials, shows a quiet grey word beside the
  repository's name ("offline", "sign-in needed", "fetch failed") with the
  reason in its tooltip. Never a dialog, and never a prompt for credentials.
- Each row shows the branch, its state against the remote, each agent with
  its state, other running sessions as a count, and uncommitted changes. Its tooltip gives the path and the base Timber saved
  for the worktree, or "No saved base". Saved base metadata Timber cannot use
  is a warning, "base unknown", never a guess. A Timber that reports no base
  gets none shown. A worktree made from an issue adds the issue's key and the
  tracker's status to the tooltip, such as "(PROJ-123 · In Review)" or
  "(#153 · Open)" for GitHub, or the key and a quiet reason, such as
  "(PROJ-123, offline)", when the status could not be read. The second line
  shows the issue's key in place of "Worktree" when there is no pull request
  (below); the status stays in the tooltip.
- A base is named as people say it, wherever it is shown: a local branch as
  `main`, a remote one as `origin/main`, and a commit by its first seven
  characters. This holds for the workspace header, the row's tooltip, the
  ahead and behind words, the Rebase and Set base messages, the Changes
  view, and an arena's header and comparison, as Timber's own output names
  them. A local branch whose name could be read as something else keeps its
  full ref, `refs/heads/origin/main`: one that starts with a remote's name
  and a slash, one that starts with `refs/`, and one that looks like a
  commit hash. While the remotes are not known, any local name with a slash
  keeps its full ref. Only the command shown before it runs says the exact
  ref Timber gets, `refs/heads/main` for a local branch.
- How far a worktree is from its saved base is a word flag on the row's
  second line, after anything about its removal and before the other flags:
  "4 ahead, 1 behind base", "1 ahead of base", or "1 behind base", in the
  quiet flag color with no arrows, so it never reads as the upstream's push
  and pull counts beside the name. Its tooltip names the base: "4 commits
  ahead of origin/main and 1 behind, as of the last fetch." In a narrow
  sidebar it wraps after its comma instead of being cut short. A worktree
  level with its base, with no saved base, or whose base Timber cannot use
  has no flag, and neither does one whose commits Git could not count.
- The New worktree dialog, in every mode, Start work, and Check out PR have
  a Tag field: each tag with its color, one chosen. In New worktree and
  Start work it sits under the Name field (the branch, or the arena's name)
  and starts on Work, and the choice stays when another mode shows. Check
  out PR starts on Review while that tag exists. Only a worktree the run
  creates takes it, every attempt of an arena included, even when the run
  then fails; one that was there already keeps its own tag.
- A row is its button, which holds the first line (the name and the branch
  state), and its second line beside it, so the pull request's or issue's
  link can be a button of its own. A click elsewhere on the second line
  selects the worktree and shows its Workspace tab, as the row does, and
  puts the keyboard on the row until a terminal takes it; the keyboard
  selects with the row, then Tab reaches the link. The tint under the pointer, the selected tint, and the
  focus ring go around both lines, and so does the row's tooltip.
- The second line starts with the worktree's progress at a glance: one small
  mark whose shape and color say open (a pull request arrow, green), draft
  (the arrow with a dashed side, grey), merged (a merge fork, purple, the
  theme's `merged` color), closed (the arrow struck out, red), force-pushed
  (a loop turning back, amber), or upstream gone (a cloud struck through,
  grey). A row shows one: force-pushed first, then merged or closed, then
  upstream gone, then open or draft. The words stay on the row, so no state
  is told by color alone, and the mark's tooltip is its state's sentence. A
  row with none of these, such as the primary checkout or a branch only
  local, has no mark. Screen readers skip it: the row's description already
  says each state.
- Branch state follows VS Code conventions: a down arrow with a count for
  commits to pull, an up arrow for commits to push, "force-pushed" when the
  remote branch was rewritten, "upstream gone" when it was deleted, and "local
  only" when it was never published and has no commits of its own. A branch
  never published that has commits no remote has shows them as an up arrow
  with their count instead, as `git rev-list --count <head> --not --remotes`
  counts them. "force-pushed" is amber, as its mark:
  red is for closed pull requests and failing checks. It stays until the
  person has selected that worktree and moved on. Modified and untracked counts use
  the yellow `M` and green `U`.
- A branch that is behind and not ahead gets a Pull control in place of its
  down arrow and count: the same arrow and count, outlined as a button,
  beside the row. It opens a dialog that shows `git fetch <remote>` and
  `git merge --ff-only --no-autostash <upstream>` before they run. Pull is
  also in the row's menu and the command palette while it applies.
- The Pull and Push dialogs can be skipped, each with a setting of its own.
  The "Don't ask before pulling in <repository>" box, or "pushing", ticked
  when the dialog is submitted, turns on that switch on the repository's card
  under "Skip for these repositories" in Settings, Pull and push; Cancel saves
  nothing. The section has "Ask before pulling" and "Ask before pushing", both
  on by default, and each repository's two switches. A dialog shows only while
  its Ask is on and the repository's switch for it is off. Otherwise the
  action runs at once from the row, the menu, the palette, and, for Push, the
  commit box, with a toast when it worked; a refusal or a failure opens the
  dialog with what Git or Timber said and the commands that ran. While an Ask
  is off its switches are disabled and keep what they are set to.
- Push runs a Timber command, which is always shown before it runs. Where the
  dialog is skipped, the command, `timber publish --result-file <temporary
  file> -- <worktree>`, is in the tooltip of the row's control and of Push in
  the commit box, under Push in the row's menu, since a menu entry has no
  tooltip, and in the line under the palette's list, which wraps so that the
  command is never cut.
- Push on a branch never published always opens its dialog, without the box:
  it makes a new branch on the remote, and Timber picks which remote. Push on
  a phone always opens its sheet, whatever the setting says, since a phone has
  no tooltip to show the command in.
- While a pull or push runs without the dialog, the arrow of the row's Pull or
  Push control is the working mark, turning, with the count beside it. The
  control keeps its size and the keyboard, takes no click, has no hover
  highlight, and says it is busy (`aria-busy`). A row with no such control,
  such as a primary checkout that is not behind, or a snoozed row, shows
  the mark alone where the control would be, only while it runs. Such
  a row keeps room at the end of its first line whenever Pull, or a Push that
  skips its dialog, can be chosen for it, so nothing moves when the mark comes
  or goes. The mark stands still as every working mark does (see Look). It
  ends as above: a toast, or the dialog, and the mark goes. Push in the commit
  box is off, and says it is busy, for as long.
- A branch that is ahead and not behind gets a Push control in place of its
  up arrow and count, drawn the same way. It opens a dialog that shows
  `timber publish --result-file <temporary file> -- <worktree>` before it
  runs, unless the Push setting skips it. Push is also in the row's menu and the command palette while it
  applies. Neither Pull nor Push shows for a diverged or force-pushed branch,
  nor Push for one whose upstream dropped commits, which a push would bring
  back.
- A branch whose upstream someone else rewrote gets an Align button, the word
  in amber, outlined as the other controls are, beside its two counts, which
  stay. It shows when Git's reflogs say that the upstream was once at the
  branch's commit, also after the "force-pushed" mark is gone. It never
  shows on the row of a branch you rebased or amended yourself, nor when
  the reflogs cannot tell, such as when they expired or the branch has
  commits of its own on top. The row's menu and the command palette list
  Align for every diverged branch.
- Align always opens its dialog, whatever Settings, Pull and push says. The dialog
  shows `git fetch <remote>` and `git reset --keep <upstream>`, and, when the
  branch has commits that were never on the upstream, lists them (up to 50,
  then "and N more") with `git branch
  --no-track backup/<branch>-<YYYYMMDD-HHMMSS> refs/heads/<branch>` between
  the two. While it reads the branch, and while files Git tracks have
  uncommitted changes, the button is off and the dialog says why. Untracked
  files do not stop it; Git refuses when one is in the way. When the fetch
  fails nothing moves. A refusal or a failure stays in the dialog with Git's
  words. A toast says "Aligned feat/x with origin/feat/x.", and, when a
  backup was kept, names it and offers Undo for 15 seconds, as Sync base's
  does. The phone does not offer Align.
- A branch you rebased or amended after publishing it gets a Force push
  button, the words in amber, outlined as Align is, beside its two counts. It
  shows when Git's reflogs say that the branch was once at the upstream's
  commit. The row's menu and the command palette list Force push for every
  diverged branch whose upstream has the branch's own name, so also one that
  someone else rewrote, or one the reflogs cannot tell of. It is never offered
  for the remote's default branch, as far as the app knows it: from Git's
  cached default, or, where the repository has none, from what the remote
  answered at the app's last fetch. Until either says, `main` and `master`
  are not offered it, so also before the first fetch after a start and
  offline. Timber reads the default live and refuses one all the same.
- Force push always opens its dialog, whatever Settings, Pull and push says.
  It reads the branch once, as it opens, and shows `timber publish
  --force-with-lease=<commit> --result-file <temporary file> -- <worktree>`
  with the upstream's commit of then in full, and the commits of the upstream
  that the push replaces (up to 50, then "and N more", in a list that scrolls
  by itself). Those that were never in the branch, as far as its reflog goes
  back, come first, each marked, under a warning that counts them. A fetch
  made while the dialog is open changes neither the command nor the list, so
  nothing is replaced that was not on screen. When the remote moved, Timber
  pushes nothing, and its reason stays in the dialog. A Timber without the
  option gets "This Timber cannot force push" with what to do. A toast says
  "Force pushed feat/x to origin/feat/x, replacing commits there." The phone
  does not offer Force push.
- A branch never published that has commits no remote has gets the same
  Push control in place of its up arrow and count, in the row's menu and
  the palette too, and beside "Committed a1b2c3d" in the commit box. Its
  dialog shows the same `timber publish` command and says it publishes the
  branch under its own name and sets its upstream. Timber picks the
  remote and refuses when there is none or it cannot tell which; the
  dialog shows its words. A toast names the new upstream, and the row reads
  again tracking it.
  A sync control never moves when the row is pointed at: the row's other
  controls show to its right, in room the first line always keeps.
- The second line, after the progress mark, says what the worktree is for
  (issue 477): `PR #42` when its branch has a pull request, else `Issue #230`
  or `Issue ENG-12` (a tracker's key as it is written) when it has a linked
  issue, else "Worktree", which is also what a saved issue link that cannot
  be used gives. With both, only the pull request shows there; the issue
  stays in the tooltip and the workspace header. "PR" and "Issue" say which
  kind of number it is. Each, with a small out arrow, is a button in the
  line's own type that opens it in the browser ("Open pull request #42 on
  GitHub in the browser", naming Bitbucket there, or "Open Linear issue
  API-17 in the browser"), underlined under the pointer, and opening it
  does not select the worktree. A key too long for the narrowest sidebar
  breaks instead of reaching past its edge. The row's accessible name still
  says "Worktree". The primary checkout reads "Primary checkout", with its
  pull request after it among the flags, as below.
- A branch with a review round the person has not seen (issue 731) shows a
  small outlined chip right after what the worktree is for: a magnifier and
  `review 3`, in the text color with a thin outline of the same color. Its
  tooltip is the sentence, "New review round 3 by alice." (the round's
  `ranBy`, or "New review round 3." when the round does not say), and the
  row's description says it too. A click on it (issue 745) selects the
  worktree and shows its Review tab at the latest round, from any tab or the
  issues board, as a click on an agent's mark shows its session; a review not
  read yet is read first. The click does not also select the row the usual
  way, and a click anywhere else on the line does what a click on the row
  does: it shows the worktree's Workspace tab. Like the agent marks, the
  chip takes no focus and has no role: the keyboard reaches
  the review through the row and the Review tab. On a phone, a tap on it
  (issue 1520) opens the worktree's Review tab at the latest round, with a
  hit area larger than the chip. It goes once the worktree's Review tab shows that round in a
  window that shows and has the focus, and stays gone after a restart; while
  the tab cannot bring that round, as offline, it stays. A snoozed row
  shows the chip too, after "snoozed" (issue 1488): a click on it wakes
  nothing, and the worktree stays snoozed. A
  round someone else pushes shows after the next background fetch; one
  published in the worktree shows within two seconds. The phone's rows show
  it the same way.
- A row whose branch has a pull request shows its state, on the line under
  the branch, after its number: nothing more while open, or `draft`,
  `merged`, `closed`; `open` when another state's mark leads the line, such
  as force-pushed. The number is shown once. On the primary checkout the
  number goes with the state among the flags, `#42` or `#42 merged`, and is
  the button that opens it. An open or draft one adds its checks ("checks pass",
  "checks fail", "checks running") and its review ("approved", "changes
  requested", "review required"). Each word has its sentence as a tooltip.
  They are grey, except failing checks and requested changes, which are red
  with their words. A merged or closed one shows only its number and state,
  so "merged" says the worktree can go. A branch with no pull request shows
  nothing.
- A worktree where a branch is being rebased (issue 1544) keeps that
  branch's name for as long as the rebase lasts, though Git has detached
  HEAD: in the row, and everywhere else that names the worktree, on the
  desktop and the phone, and in the typed filter. In place of "detached
  HEAD" it has a quiet "rebasing" flag, whose tooltip names the branch and
  the commit the folder is at: "A rebase of feature-login is in progress
  here. The folder is at commit 241a5e8." It holds with either of Git's
  rebase backends, whether files are in conflict, every one is marked
  resolved, or the rebase paused at an `edit` step, and it goes on the next
  read once the rebase is finished or aborted. A detached HEAD that is being
  rebased has no branch to show, so it reads "detached at …" as before.
  Actions that need a checked-out branch stay as on any detached HEAD.
- A worktree with files in conflict in its index, as when a rebase or a
  merge stopped on conflicts, shows a red "merge conflicts" flag (issue
  839). It comes after "not from Timber" and the removal's word, and before
  every other flag, so mid-rebase it comes before "rebasing", and it comes
  before the pull request's words, such as "checks
  fail". Its tooltip says what stopped, on how many files, and what to do
  next, the same on the phone, which finishes with buttons, and on the
  desktop, whose Changes view does too: "A rebase stopped on conflicts in
  2 files. Resolve them in Changes, then go on with git rebase --continue,
  or undo the rebase with git rebase --abort." A merge, cherry-pick, or
  revert names its own commands; files in conflict with nothing in progress,
  as after a conflicting `git stash pop`, read "2 files are in conflict.
  Resolve them in Changes." It goes on the next read of the repository once
  no file is in conflict: when every file is marked resolved, though the
  rebase may still wait to go on, or once it is aborted. A file fixed in an
  editor but not marked resolved is still in conflict.
- The same red "merge conflicts" flag shows, in the same place, when GitHub
  or Bitbucket says an open or draft pull request conflicts with its base
  (issue 1027), as `timber __app-pr` reports. Its tooltip names the host and the pull request's own base, which
  may not be the worktree's saved base, and says what to do next: "GitHub
  says pull request #42 conflicts with main. Rebase this branch onto main,
  then use Force push in the desktop app." When the worktree's own
  files are in conflict too, the flag shows once, and its tooltip says the
  worktree's sentence first, as that is the next step, then only the fact:
  "Bitbucket also says pull request #42 conflicts with main." An older
  Timber, a merged or closed pull request, and a host that cannot say yet
  (GitHub says unknown for a while after a push to either branch) show
  nothing. The flag follows the last read of the pull requests, so it goes
  after the next fetch once the host has worked it out again. The phone's
  Workspace rows show it, as they come from the same helpers; the workspace
  header and the pull request's own line keep to the pull request's words.
- Pull requests that could not be read get a quiet grey word beside the
  repository's name, once, as one lookup answers for all its branches:
  "PRs offline", "PRs need sign-in" ("PRs need Bitbucket sign-in" for a
  repository on Bitbucket), "not on GitHub" (on neither GitHub nor
  Bitbucket), "PRs failed", or "PRs unknown" when Timber's answer could not
  be read. The reason is in its tooltip, naming the host. Never a dialog,
  and the app never opens one by itself to ask for a login. In the
  workspace header, "PRs need Bitbucket sign-in" is a quiet link-styled
  button that opens Settings, Machine at its Bitbucket login, where Timber
  saves one (issue 661); beside the repository's name, inside its button,
  it stays a word.
- An agent's state comes from the Program Status Protocol (OSC 7501) it
  writes to its terminal: Working, Needs you (approval, question, or
  sign-in), Done, Idle, Error, Stopped, or crashed with its code. Each has
  its own shape as well as its color; Needs you is a diamond, or a raised
  hand when the agent asks a question. A thin rounded outline in the state's
  color holds the shape and the agent's initial; the tooltip names the
  agent. The agents the app knows show their makers' official marks there
  instead of letters, and on their chip: Claude Code (Claude's spark, in
  its orange), Codex (OpenAI's mark), Cursor CLI (Cursor's cube),
  Antigravity CLI (Antigravity's mark), Grok Build (Grok's mark), OpenCode (OpenCode's mark, its inner
  square faint), GitHub Copilot CLI (GitHub's Copilot mark), Qwen Code
  (Qwen Code's mark), Amp (Amp's wordmark), and Pi (Pi's mark); Qwen Code
  0.28.4, Amp 0.0.1795809628-g8ae72c, and Pi 1.7.0 are the versions tested,
  with the others' in docs/architecture.md. Every mark but Claude's is
  drawn in the theme's text color, so it reads in light and dark themes alike. Each
  is its maker's trademark, shown only to say which agent a session runs.
  An agent that reports nothing shows as running. Gemini CLI is deprecated
  and is not an agent of the app (issue 1061): a session that runs `gemini`
  is a custom command, with letters for its mark.
- An agent's tasks (subagents and background tasks) that still run, or
  reported an error, show as a small count beside its mark on its chip, in
  the shape and color of the most urgent one, so a task that needs you shows
  its diamond. An agent that says Done or Idle while tasks run says "tasks
  still running".
- On the sidebar row (issue 559), the same tasks show as a subagents mark
  right after the agent's outline, outside it: a fan (one task to two) and
  the count, in the most urgent task's color, with that state's shape when
  it is not Working, so a task that needs you is amber with the diamond and
  one in error red with its cross. It has no outline: the solid outline is
  the agent's, and a dashed one means seen. Its tooltip sums them up and
  names each by its title, or its path without one, such as "Portability:
  3 subagents, 1 needs you." then "review: needs you: approval",
  "explore: working", and "agent-2/lint: working". The row calls them all
  subagents, though a task can also be a background shell or server: the
  protocol does not say which, and the chip keeps saying "tasks".
- A running task whose title, or path without one, has the word "review" or
  "reviewer", in any case, also gets a review mark after the subagents mark:
  a thin outline in its state's color around a magnifier and the word
  "review", with the Needs you shape when it waits. It still counts among
  the subagents. A task carries no role, so its name is the only sign that
  works for every agent; a reviewer named otherwise shows only in the count.
  Its tooltip says "Issue lookup: reviewing." or "Portability: the review
  needs you.", then each reviewer with its status and what it said.
- While an agent on the worktree is Working, a pencil and a count after the
  agents, before the changed-file counts, in the color of changed files, say
  how many files changed this turn: files changed now that were not changed
  when the turn started. It shows only while an agent is Working, keeps its
  count through a Needs you in the turn, and goes at Done, Idle, Error, or
  when the session ends. The repository watcher cannot tell an agent's
  edits from the person's, so while an agent works every change counts as
  its edits, and the tooltip says so: "Editing: 3 files changed this turn.
  While an agent works, every change in the worktree counts as its edits:
  Timber cannot tell them from yours." A file already changed when the turn
  started does not count again, and a commit in the turn takes its files
  out of the count. Agents on one worktree share one count, from when the
  first started working until the last stopped, since the watcher cannot
  tell whose edit it is. An agent that says Done while its subagents still
  run ends its turn, and the mark goes with it.
- These marks are said in words in the row's tooltip and description, such
  as "Issue lookup: Working. Reading the issue. 2 subagents running: review
  working; tests working. Reviewing. Editing: 3 files changed this turn.",
  never by glyph or color alone. The description is no live region, so a
  change of a count is not spoken. They leave the worktree's tag as it is.
  The phone's Workspace rows show the subagents and review marks too, but
  no editing mark.
- Once the person has seen a Done, Error, or crashed agent, its mark turns
  quiet: the same shape in the theme's quietest text color, with a dashed
  outline on the row, and its tooltip and description say "seen", such as
  "Codex: Done, seen". Seen means the session itself was on screen (its
  chip shows in the selected worktree, on the Workspace tab) in a window
  that shows and has the focus. That is stricter than the notification
  rule, which looks at the worktree: a second agent whose chip never showed
  stays unseen. Needs you is never seen, because the agent still waits. A
  new state from the agent, such as Working then Done again, starts unseen.
  Seen is also set by reading the session on a phone (Mark read, Mark all read,
  or its Terminal screen, issue 815), and a session seen here is read on every
  phone: the main process keeps the mark, so a window reload does not lose it.
  A session kept running while Timber is closed (the "Keep sessions running
  when Timber quits" setting) is still seen when Timber opens again, unless
  the agent left that state meanwhile. When that cannot be known, as with
  sessions held since an older version of Timber, it shows as unseen.
- A collapsed repository header sums up its agents' unseen states, such as
  "1 needs you, 2 working", Needs you first, so "1 done" drops out once
  seen; an agent with a task that needs you counts as needing you, seen or
  not. An expanded one adds nothing.
- While a repository's orchestrator runs, the workers it hands out say
  nothing when done or crashed, and you are told instead of what waits on you
  in the run: a plan, a request, a message to send, a question that is yours,
  a race to pick, or a worker stopped with no pull request (issue 1514). A
  click opens that repository's Orchestration board. A worktree under a board or an arena's
  dashboard does not count as on screen.
- When an agent needs you, is done, reports an error, or crashes in a
  worktree that is not on screen, a desktop notification says so; clicking
  it shows that session. Never for the worktree on screen in a focused
  window, nor for a session whose Terminal screen a paired phone shows,
  which gets no sound either (issue 1342). A session has at most one: its
  next one takes its place, and it goes away once it no longer holds, such
  as when its worktree comes on screen. A sound can say it too, each state
  its own: none until one is chosen. Settings, Notifications chooses which
  states notify and, for each state, its sound: one of the sixteen that
  come with the app, first the
  ones made from notes (Chime, Ping, Knock, Bell, Pop, Rise, Fall, Blip, and
  Sonar), then the recordings (Oh no, Wood split, Log split, Puppy, Cat,
  Monkey, and Drums), the system's, a file of the person's own, or none,
  with Play to hear it. A recording that is missing or cannot be played
  plays the chime instead.
- Right-clicking a worktree row, or Shift+F10 or the context menu key on a
  focused row, opens a menu for that worktree, whichever one is selected.
  It holds Done, which opens the same Done dialog as the workspace header's More menu.
  For a primary checkout, or while Timber removes the worktree, Done is
  disabled, and the menu says why. The arrows
  move through the menu; Escape and Tab give the keyboard back to the row,
  as do scrolling the list, resizing the window, and leaving it. A click
  elsewhere puts the menu away.
- Right-clicking a repository's header, or Shift+F10 or the context menu
  key on it, opens a menu for that repository, which works the same way. It
  holds Clean up merged, disabled with the reason until at least one linked
  worktree of the repository has a merged pull request. The command palette
  has the same action, with how many merged: scoped, only its repository's,
  and unscoped, one per repository. With nothing typed it shows only when
  it can run. While there are merged
  worktrees, the header also shows a Clean up merged button before Fetch
  now, with how many there are, not counting those already being removed.
- A group header's menu (its More button, a right-click, or Shift+F10 or
  the context menu key on it) has Clean up merged first too (issue 690),
  for every repository in the group and its subgroups, at any depth. It is
  disabled with the reason until one of them, with its folder there, has a
  linked worktree with a merged pull request, and works the same while the
  group is folded. The command palette has "Clean up merged in Shop" (or
  "Shop › Admin" for a subgroup) for each group that qualifies, with how
  many merged; a group that does not is not listed.
- Timber's backups are listed below a repository's worktrees, under
  "Backups", with their branch, how long ago they were made, and their
  size. Each has Restore, and Delete unless Timber protects it, which says
  "protected" and why. Unfinished deletions say how to finish them in a
  terminal. Entries that are not usable show Timber's reason; the leftover of
  an interrupted backup that Timber marks removable has Remove, and the
  others offer nothing. The section says backups can hold
  copies of ignored files such as `.env`. There is no section without
  backups, with a Timber that cannot list them, or while the filter has
  text. Backups that could not be read are a quiet grey word beside the
  repository's name, "backups unknown". Compare comes later.
- Settings is a cogwheel at the bottom of the sidebar.

### The Agents view

Issue 1656. A switch under the global rows says **Worktrees** or **Agents**.
Worktrees is the list above; Agents lists the chats, so you can find one
without knowing which worktree it runs in. The choice is kept with the layout
and survives a restart. With no repository there is no switch.

- **What is listed.** Every agent chat, once: a running one, one whose agent
  exited, one that sleeps, an agent typed into a terminal, a reviewer, and
  Timber's resolve while it runs. A shell is no chat, also one an agent left
  behind.
- **Order.** Repositories in the sidebar's order, without the headers of
  repository groups. In each, the orchestrator, then its workers' chats under
  it, then the rest under "Other chats"; in the last two, the chat that asks
  most of you is first. Workers are the
  [Orchestration board](#orchestration-board)'s workers, so a chat in a
  worktree with no issue is under "Other chats".
- **A row.** The chat's name over its worktree, and at the right the mark its
  chip has. The orchestrator's row says "Orchestrator" over its chat and
  worktree, such as "Claude Code in main", and has the arrow that opens
  [the list another is picked from](#picking-the-orchestrator). A worker's
  chat is called by its issue's title, and a second chat in that worktree by
  its own name. A click opens the chat in its worktree, and starts one that
  sleeps. The chat on screen is marked.
- **No orchestrator.** A repository with no chat to lead it says "No
  orchestrator yet", with what one does and **Start orchestrator**, whose
  tooltip has the command and says that the starting prompt is sent. With no
  agent that can start, the button is off and the card says why.
- **With Orchestration off** there is no orchestrator row, no card, and no
  "Other chats": each repository's chats are one list. A repository with no
  chat is left out, and with none anywhere the view says "No chats yet."
- **Folding.** A repository folds as it does under Worktrees, and the two
  views share that. A folded one says what its agents need.
- **Filter.** "Filter chats" matches a chat's name, its worktree, its
  repository, and its issue's key, opens what matches, and hides the offers.
  The typed text is the same in both views. The Filters menu, Refresh, and
  New group belong to Worktrees and are not shown.
- **Keyboard.** The switch and each row are buttons. A row that moves as its
  state changes keeps the keyboard. Where a dialog would give the keyboard
  back to a worktree row, the chat on screen takes it, or the switch. Only
  the list scrolls.

## Issues board

Each repository's work that is waiting, read by Timber with its own
logins. The app never reads a tracker login and never signs in.

- **One Issues row** (issue 1655). "Issues" sits at the top of the sidebar,
  above the filter, for every repository, with Orchestration on or off;
  Orchestration's row is beside it or under it. At its right, in quiet text, is how many issues are
  open, once the dashboard or a board read any repository's open issues. A "+"
  after the number says it may not be all of them: a repository was not read,
  its latest read failed, or its list was cut off; the row's tooltip says so in
  words. The row opens the dashboard in place of the workspace and stays
  selected while the dashboard or a board shows. Choosing a worktree puts them
  away. Its sessions keep running meanwhile.
- **The header and tabs.** "Issues", then "12 open in 4 repositories", or on a
  board "5 open" once that repository's open issues were read. Under it, tabs:
  "Dashboard", then each repository whose folder is there, in the sidebar's
  order. The dashboard has Refresh at the right. The title bar says "Issues",
  and on a board "Issues / repository".
- **The dashboard.** A card for each repository: its header color, name,
  tracker, how many are open, and "Open board"; then up to four issues, those
  in progress first, then those in review, then the rest, each with its key,
  title, its worktree's agent mark when it has one, and its status as the
  tracker names it (a status in progress whose name says "review" is set apart
  in the merged color, on the dashboard only, not on the board). Timber's GitHub
  open list carries no Project Status, so with a GitHub Project the dashboard
  reads the current sprint too and takes each issue's Status from it; an issue
  outside the sprint, or of a Project with no iterations, reads "Open". An issue
  in progress past the end of a cut-off open list does not show on its card. Under them "1 more", or "46+ more" for a list cut off,
  which opens the board. A repository with no tracker set up says so, with
  "Open Issue tracking settings". A read that failed shows on its card alone,
  beside the issues read before. Open issues are read when the dashboard opens,
  on Refresh, and after Issue tracking settings are saved while it shows, never
  on a timer, and three repositories at a time. What was read before shows at
  once while it is read again.
- **Opening an issue.** A click on a card's issue opens it on its repository's
  board with its details, even when the board's list or filters leave it out;
  the details then offer Start work, Open worktree, and the rest from the open
  issues. A GitHub issue of another repository opens in the browser. A worktree
  opened from the dashboard or a board has "Back to Issues" in its header.
- A repository's board is the board below, under the tabs, without a title of
  its own.
- Two toggles at the top filter the tracker's issues: Current sprint
  (Jira's active sprint of a board or a saved query, a GitHub project's
  current iteration or an open milestone, Linear's current cycle) and
  Assigned to me. Neither on shows Open issues; Current sprint alone, the
  whole sprint; Assigned to me alone, open issues assigned to the person;
  both, the person's issues in the sprint, in every status. The toggles are
  remembered per repository between runs; a repository that remembered one
  of the three lists of before shows it as the matching toggles.
- A toggle that would show a list Timber says is not set up is disabled,
  with a tooltip saying which, and a quiet line under the toggles says so in
  Timber's words, which name the setting that adds it. The board learns a
  list is not set up only by asking: turning a toggle to such a list reads
  it, comes back to the list shown before, which is remembered again, and
  only then disables the toggle. A list remembered but not set up when the
  board opens is kept, so it comes back on the next Refresh once set up. With no list set up, both toggles stay,
  disabled, with their lines.
- With both toggles on, a Timber without `sprint --assigned` gets the
  sprint and the list assigned to the person, and the board keeps the
  sprint's issues found in both. Done issues, any past the first 50
  assigned, and on GitHub issues of other repositories in the project can
  be missing, so the summary adds "may be incomplete" and a line at the end
  says why.
- On a Jira board a Custom filters button sits after the toggles, before
  Tracker (issue 628). It opens a menu like Jira's board: a search box
  ("Search custom filters"), then a checkbox per custom filter (Jira's
  quick filters) of the repository's `[jira].board`, in board order, each
  with its description under its name when it has one. Typing narrows the
  list by name, case ignored, and a search that matches none says "No
  custom filters match “...”." Ticking or unticking one reads the list at
  once and keeps the menu open, so several can be ticked in a row. The
  ticked filters narrow Open, In progress, and Done together with Current
  sprint and Assigned to me: only the board's issues that match every
  ticked filter show, so Open issues and Assigned to me then read the
  board, not the Jira project, and still leave done work out. The menu
  says so under the Board filters group. Timber takes at most 20; at 20 the other boxes
  are disabled and a line says to untick one first. The button shows how
  many are ticked, and a screen reader hears "Custom filters, 2 ticked".
  The summary names them before the count, the first three and then how
  many more, such as "TIM Sprint 14, Jira board, matching “To Do” and
  “Needs my attention”, 2 issues" or "Open issues on the Jira board,
  matching “Bugs”, 4 issues". A match of nothing says "Nothing matches the
  ticked custom filters" and how to see more. Enter opens the menu with
  the keyboard in the search box; Tab reaches the checkboxes and Space
  ticks one; Enter in the search box ticks nothing; Escape closes the menu
  and gives the keyboard back to the button, and a press outside it or the
  keyboard leaving it closes it too. While the filters are read for the
  first time the menu says "Reading the board's custom filters...", under
  any ticked ones; a board with none says "This
  Jira board has no custom filters. A team-managed board has none." (with
  saved filters, see below). The ticked filters are remembered per
  repository beside the toggles, in board order, and apply once the
  board's filters were read in this run, so the board reads those first
  when it opens with filters ticked. Filters that could not be read leave
  a line under the pickers with Timber's reason, and the ticked ones still
  apply and can be unticked in the menu. A ticked filter that is no longer
  on the board is unticked, and a line names it: "“Bugs” is no longer a
  custom filter of the Jira board, so it is no longer ticked." It stays
  until the ticks change. Only the board's filters decide that: a list
  answering not found keeps the ticks and shows Timber's reason, since
  that answer can also come from a wrong site or board. A renamed filter
  is remembered by its new name. The single saved filter an earlier
  version remembered is read as none. GitHub and Linear boards have no
  button, and neither does a Timber that cannot list custom filters or
  saved filters (0.4.0 and before); the board then works as without it.
- The same menu lists saved Jira filters (issue 664): the filters the
  login can see in Jira, its own, starred, and those shared with it
  through a project, a group, or everyone signed in, such as "Needs My
  attention". A team-managed board has no custom filters Timber can read,
  so saved filters are where such a team keeps them. The menu has two
  headed groups, "Board filters" in board order and "Saved filters"
  starred first, then the person's own, then shared ones, as Jira lists
  them. Under each saved filter's name it says "Starred", and "Shared by
  <owner>" for one that is not the person's own ("Shared" when Jira names
  no owner), so a starred filter of a teammate says both. The search box
  narrows both groups, and a group with no match loses its heading; a
  group with no filters beside one with filters shows nothing. Ticking a
  saved filter narrows Open, In progress, and Done together with the
  toggles and any custom filters: only issues matching every ticked filter
  show. Without a custom filter the list is read through Jira's search, not
  the board, so the summary says "Open issues in Jira, matching “Needs My
  attention”, 3 issues"; with one it says "on the Jira board" and names
  both kinds. Timber takes 20 of each; at 20 the group's other boxes are
  disabled and the line says so for that group ("Timber applies at most 20
  saved filters at once. Untick one to tick another."). The ticks are remembered per repository, apart from the custom
  filters, in the order ticked, and apply once the saved filters were read
  in this run: opening the board with ticks of either kind reads both
  kinds of filters first, so the list is read once. A narrowed list with
  nothing in it says "Nothing matches the ticked filters", and, with a
  saved filter ticked, that a saved filter may cover other projects than
  this repository's. The menu's one line under the groups says what it is
  reading, what could not be read, "No custom filters match “...”." for a
  search, and when there are no filters at all: "This Jira board has no
  custom filters, and Jira has no saved filters of yours or shared with
  you. A team-managed board has no custom filters: save a filter in Jira
  to use it here." Without `[jira].board` the menu shows the saved filters
  alone (it says "Jira has no saved filters of yours, and none shared with
  you." when there are none), and with a Timber that has custom filters but
  not saved filters it shows the custom filters alone ("This Jira board has
  no custom filters. A team-managed board has none."), with no error. The
  foot of the menu shows the command the list shown is read with, such as
  `timber __app-issues open --tracker jira --limit 50 --filter 10174`, with
  a `--board-filter` and a `--filter` per ticked filter that applies; it
  changes with each tick, and leaves out the separate `--label` read of a
  cut-off list. A saved filter no longer among those Jira lists is
  unticked, and a line names it: "“Team triage” is no longer a saved
  filter you can see in Jira, so it is no longer ticked." Only a whole list
  says so: Timber lists at most 200, and a ticked filter past that stays
  ticked and offered, with no mark; the menu's line then adds "Jira has
  more saved filters than Timber lists. Star one in Jira to list it here.",
  since starred ones are listed first. Saved filters that could not be read
  leave a line under the pickers with Timber's reason, and the ticked ones
  still apply. A Timber whose `filters` is the older list of 0.4.0, or one
  without it, hides the group; 0.4.0, which has neither kind, is not asked
  for saved filters again in that run until a Refresh finds custom
  filters, so a Timber updated meanwhile shows them on that Refresh.
- Under the pickers, one row of quick filters narrows the list already
  read (issue 630): a search box ("Search title or key"), which matches
  any part of a key, with or without `#`, so "123" finds ABU-123, or every
  word of the title, case ignored, as suggestions match; a Label select, "All labels" then each
  label of the list once, by name; Blocked, a toggle like the others that
  keeps the issues Timber says are blocked, by an open blocker or the
  `blocked` label; and a round button per assignee with their initials
  (named "Show issues assigned to ..." for a screen reader) and
  Unassigned. Every kind that is set must match; among people any one
  does. Clear filters, last, shows while any is set and resets these four
  only, not the toggles or the custom filters, and the keyboard goes to the
  search box. They are remembered per repository, and "Showing 3 of 12"
  joins the summary while any is set; a match of nothing says "No issues
  match these filters". Labels match without case, as the trackers do.
  Open issues are read 50 at a time, so when that list was cut off a label
  also asks the tracker for every open issue carrying it (`open --label`),
  and those issues show in its place, still under the other filters;
  until that answers, or if it cannot, the label is matched among the
  issues read and a line under the pickers says so, and a Timber without
  `--label` (0.2.0 and before) is told: "This Timber cannot ask the
  tracker for a label's open issues. Timber 0.3.0 or newer can." A sprint
  is read whole, and Timber takes no label on Assigned to me, so those are
  matched in the app. Timber lists no labels of their own, so the choices
  are those of the list read, with the label's own answer, and a chosen one
  the list no longer has stays offered, in its own spelling, so it can be
  cleared. When every issue's labels or blocks are
  unknown, from an older Timber, Label or Blocked is disabled and its
  tooltip says why.
- After Label, a Milestone select (issue 636) narrows by one idea of a
  milestone across trackers: a GitHub milestone, a Jira fix version, or a
  Linear project. It offers All milestones, each open milestone in
  Timber's order (by due date, undated last) with its open count, "v0.5
  (4 open)", or its name alone when the tracker gave no count, then No
  milestone. A milestone with no open issue is left out, so the menu does
  not have to be scrolled past them, unless it is the one picked. Unlike the other quick filters it does not filter the list
  already read: a pick reads the list again with `--milestone`, on every
  list and with the custom filters, so issues past the first 50 are not
  missed, and an empty result says "No issues in v0.5". The milestones come
  from `timber __app-issues milestones`, read with the lists on opening the
  board, a Refresh, or another tracker. The pick is remembered per
  repository with its tracker, and applies only on that tracker. When a
  whole list of open milestones no longer has it, it is dropped and a line
  under the pickers says "“v0.5” is no longer an open milestone, so the
  board shows all milestones." A failed read keeps the milestones found
  before and the pick; a first read that failed offers the pick alone, so
  it can be cleared, and says why under the pickers. A Timber without
  milestones (0.4.0 and before) is never sent `--milestone`: the select is
  disabled and reads "Milestones need a Timber built from main", with
  Timber's words as its tooltip, and the pick waits. A tracker with none
  set up (Jira without `[jira].project`, Linear without `[linear].team`)
  disables it as "No milestones set up", with Timber's reason as its
  tooltip. Clear filters clears the milestone too. While the narrowed list
  is read, or when that read failed, the bar stays, so the pick can be
  changed or cleared. The list command in the Custom filters menu's foot
  shows `--milestone`.
- A Tracker field shows only when two or more trackers are set up. It starts
  on Timber's default tracker, else the first set up, and a pick lasts for
  the run.
- The board shows its list as a Board of columns or a List of rows (issue
  629), chosen with Board and List, two buttons first among the pickers,
  and remembered per repository. A repository opens as a Board, except on
  GitHub without a Project (`[github].project`), whose issues are only
  open or closed, so columns add little: there it opens as a List. The
  List has a row per issue in Timber's order: the key with the Blocked
  mark and the control that opens it in the browser, the title, the
  status, the assignee as a button that opens the Assign to menu (below),
  the milestone (a small flag and its name, or a quieter "No milestone";
  empty when the Timber found does not say), its first four labels on one
  line with a "+N more" button for the rest (below), so many labels never
  widen the table, and the same Open worktree, Check out PR, and Start
  work as a card. Its head stays in view
  while it scrolls. A priority mark waits for Timber to list it.
- On a sprint, the line under the title shows how much of it is done
  beside the summary: a thin bar and "3 of 12 done" ("12+" when the sprint
  was cut off), counting the listed issues the tracker calls done. Laid
  out by a Project's Status, done is the last column, the Project's own
  done, even while GitHub has the issue open. Timber
  does not say a sprint's dates yet, so none show.
- With a GitHub Project set, a sprint read from its iteration is laid out
  by the Project's Status options, in the Project's order, one column
  each, empty ones too, as on GitHub. An issue with no Status, or one the
  Project no longer has, goes in "No status", first. The options are read
  once per Refresh, from the details of an issue of this repository on the
  Project. Their cards leave the status out, since the column is it, and
  more columns than fit scroll sideways. When they cannot be read, the
  Board shows Open and Done, with a line under the pickers: a Timber
  without `__app-issue --details` "Columns by the Project's Status need a
  Timber built from its main branch, with timber __app-issue --details.
  The board shows Open and Done.", anything else Timber's reason, such as
  a login without the `read:project` scope. Open issues and Assigned to me
  on GitHub read the repository, not the Project, so they keep Open.
- A Jira or Linear Board has one column per status of the board (issue
  631), so a card dropped on a column moves there: the statuses its issues
  are in, and those Timber says an issue can move to, read from the first
  issue listed as soon as the list shows (Linear names every state of the
  team, in its workflow order; Jira the statuses the issue's workflow
  reaches). They are in category order (open, in progress, done), on
  every list, so Done shows beside Open issues too, empty. Once shown a
  column keeps its place and stays for the run, even when its last card
  moves out; Timber does not say how a Jira board groups statuses into
  its own columns, so the Board does not group them. Cards leave the
  status out, since the column is it.
- GitHub without a Project has Open and Done.
- Each column is a shaded panel with rounded corners, at least 240px wide
  (more than fit scroll sideways), headed by a dot of its category (gray
  open, blue in progress, green done, a hollow ring for No status), its
  name, and its count. Each card is a box of its own on that panel, 8px
  apart, as in the board's mock. An assignee's initials sit in a circle
  tinted with one of the theme's tag colors, the same for a name every
  time, mixed down so the letters keep their contrast. GitHub issues
  without a Project are only open or closed: Done shows there only with
  Current sprint on, since Assigned to me alone and Open issues hold only
  issues that are not done. An issue whose status falls elsewhere still
  gets its column; none is ever left out.
- Each card shows the key, the status (the Project's Status when the issue
  has one, else the tracker's; blue while in progress, always with its
  words; a Project's options between the first and the last are in
  progress), a control that opens the issue in the browser, the title, its
  first three labels with a "+N more" button for the rest, its milestone as a small flag
  and the name when it has one (issue 636), and the assignee as initials
  in a circle and the name, or, when nobody has it, "Assign to me" (issue
  633), which runs `timber __app-issue-update --tracker=<tracker>
  --assignee=me -- <key>` at once, the command in its tooltip before it
  runs. A label is a chip: a dot in
  one of the theme's five tag colors, always the same for a name in any
  case, then the name, which carries the label. Timber sends label names
  only, so the colors are not the tracker's. "+N more" (issue 765), whose
  tooltip names the rest and whose name for screen readers is "Show 6 more
  labels", shows the rest of that one issue's labels in place, wrapped onto
  lines of their own (in a List row, below the first four, which keep
  their line, so the Labels column keeps room for them and the other
  columns hardly move), and becomes "Show less", which hides them again, the
  keyboard still on it. Only that card or row grows; its column or the
  List scrolls inside its own panel. The chips still name every label to
  screen readers. Whether they are shown is not saved: they are hidden
  again when the app starts, the view changes, a card moves to another
  column, or the labels fall to the cap. The details panel shows every
  label. A label chip and the initials
  are their own parts, for the issue's details and menus to use again. A card whose issue is
  blocked, by an open issue the tracker links as blocking it or by a
  `blocked` label, has a Blocked mark beside its key, in words and not only
  color, whose tooltip names the open blockers' keys or says "Labeled
  blocked". Its Start work is disabled, and its tooltip says why: "Blocked
  by #12, PROJ-4. Finish those first." or "Labeled blocked. Remove the
  label to start work." When the blockers could not be read it says
  "Blocked in GitHub. Remove the blocked label or finish its blockers to
  start work." A card whose blocks Timber cannot tell keeps Start
  work. A card someone else has keeps Start work and Check out PR too
  (issue 633): Start work asks before taking it. A card whose issue has a
  worktree has an Open worktree pill that shows that worktree, with its
  branch in the tooltip. Every other card has Start work (below), and one
  whose issue has an open pull request also has Check out PR (below); a
  narrow card wraps them under the assignee.
- Start work opens a dialog like New worktree, titled "Start work on
  <key> in <repository>": the issue (key, title, assignee, status), a
  Branch field, Start from, Workflow, and Agent, and the exact `timber new`
  command, which always names the issue as `github:<n>`, `jira:<KEY>`, or
  `linear:<KEY>`, so the worktree is linked to it whatever is changed.
  Branch starts empty, for the name Timber makes from the issue's title,
  with a hint naming the prefix a typed name needs (`GH-42-`, `ENG-42-`);
  a typed name adds `--branch <name>`. The app does not show Timber's name
  ahead of time, since only Timber can make it. The command has
  `--assign`, so the issue becomes the person's. On an issue someone else
  has, a box under the issue reads "Assign to me, replacing jo-park",
  unticked, with "jo-park keeps #44, and the worktree is created without
  assigning it." under it: unticked, the command has no assign option and
  they keep it, so the person can help on it; ticked, it has
  `--reassign` and the line says "#44 becomes yours in GitHub
  (--reassign)."
  A closed or done issue asks first, in a box under the issue, and adds
  `-c`; the button reads "Start work anyway", and Cancel creates nothing.
  When the board could not tell whose the issue is, or someone took it
  since the board was read, Timber refuses, and the dialog shows the
  failure "#44 is assigned to jo-park in GitHub. Nothing was created or
  assigned. Choose whether to replace them, then start work again." with
  the same box, unticked; the card's own Check out PR stays for reviewing
  their work. A worktree that worked closes the dialog as New worktree
  does; the toast also says whom the issue was assigned to, that they
  keep it, or that Timber could not assign it (the worktree stays).
  With Settings, Layout, "Show the new worktree after Start work" off
  (issue 701; on by default), the board stays open instead: nothing is
  selected, the tab stays, and the worktree, its setup, and its agent
  start in the background. The board is read again, so the card offers
  Open worktree, and the keyboard goes to the issue's title. The toast
  names the worktree and adds "<agent> starts in the new worktree in the
  background." when an agent starts (one that waits for setup says so in
  a toast of its own); a setup or agent session that
  does not start says so in a problem toast, "<session> did not start in
  <worktree>. Open the worktree to see why.", since its pane is not on
  screen. Only Start work follows the setting: New worktree, Check out
  PR, and a `timber new` typed in a plain shell always show the new
  worktree. A handoff from an agent's session never does (see below).
- A worktree an agent makes never takes over the view (issue 1475). When
  `timber new` or `timber open` hands one over from a session an agent runs
  in, one of its own or an agent typed into a Terminal chip, the selection,
  the tab, and the keyboard stay. The worktree shows in the sidebar, its
  setup and its agent, or a shell, start in the background, and a toast says
  "An agent made <worktree> with timber new. It is in the sidebar." and,
  with an agent, "<agent> starts in the new worktree in the background." A
  session that does not start is said as Start work's is. An agent typed
  into a Terminal chip is seen on Linux only, and one inside a multiplexer
  is not seen, so there the app still shows the new worktree, as it does
  for a session that a session host started before this.
- Assigning (issue 633). The List's assignee and the details panel's
  Assignee chip are buttons that open an "Assign to" menu: the people
  the tracker allows, from `timber __app-issues people`, sorted by name,
  the signed-in one marked "(you)", then Unassigned. Who has the issue now
  is checked and runs nothing. The menu takes the keyboard on that entry;
  the arrows move and wrap, Home and End jump, Enter or a click assigns,
  and Escape or Tab puts it away and gives the keyboard back to the
  button, leaving the panel open. Under the entries, the exact command of
  the entry with the keyboard or the pointer shows before it runs, such as
  `timber __app-issue-update --tracker=github --assignee=jo-park -- 44`.
  It replaces everyone assigned with that one person, or with nobody for
  Unassigned; on GitHub, where an issue can have several assignees and
  the board shows the first, the others are removed too. The people are
  read when a menu first opens, and again on Refresh, so the menu shows
  Me and Unassigned while they are read. When Timber cannot list them (a
  Timber without `people` says "This Timber cannot list the people an
  issue can be assigned to. A Timber built from its main branch can."),
  or when Timber could not tell who is signed in, "Me" is offered, as
  `--assignee=me`. A cut-off list, or an assignee who is not in it, is
  said under the entries. One assignment of an issue runs at a time, never
  retried, while its button says "Assigning", keeps the keyboard, and opens
  nothing; a toast says "Assigned #44
  to jo-park in GitHub.", "Unassigned #44 in GitHub.", that the tracker
  would not take that person (nothing changed), or Timber's reason, and
  "It may have been assigned" when the run was cut off. A Timber without
  `--assignee` says "This Timber cannot assign issues. A Timber built from
  its main branch can. Nothing was changed." The board's list, and the
  panel when it shows the issue, are read again after any outcome. A GitHub
  issue of another repository, which a Project can hold, cannot be
  assigned here: its assignee is text and its card has no Assign to me.
- Priority, sprint, milestone, and labels (issue 634). In the details
  panel of an issue the board lists, the Priority, Sprint, and Milestone
  chips and the labels are buttons that open a menu, built and keyed as
  Assign to is: what the issue has now is checked and runs nothing, and
  the exact command of the entry with the keyboard or the pointer shows
  under the entries before it runs, such as `timber __app-issue-update
  --tracker=jira --priority=High -- TIM-90`. Priority offers Linear's five
  priorities on Linear and Jira's five defaults (Highest to Lowest) on
  Jira, with any other priority seen on the board's issues and the issue's
  own, most pressing first; Timber lists no tracker's priorities, so a
  Jira site's own names, or a GitHub Project's options, show only once an
  issue on the board has them, and the menu says to open the issue in the
  tracker for another. A renamed Jira default is refused by Timber, and
  nothing changes. Each card shows its priority as the mock draws it: three
  bars of rising height beside the key, more filled and warmer the more
  pressing (red for Urgent or Highest, orange for High, gray below), its
  name the tooltip; the List has a Priority column with the bars and the
  name. An issue with none, or a Timber that does not say, has no mark. Sprint offers the current sprint, by name, and no
  sprint ("Backlog" on Jira, "No cycle" on Linear, "No iteration" on
  GitHub), as `--sprint=current` or `--sprint=none`; it is checked only on
  a sprint list, where the board knows the issue is in the sprint, and
  stays text when no sprint is set up or the sprint is a GitHub milestone
  or a saved Jira query, which Timber cannot set. Milestone offers the open milestones Timber
  lists, the issue's own when it is closed, then No milestone, by ID; on
  Jira it says that setting a fix version replaces the issue's others.
  Labels offers every label seen on the board and the issue's own, those
  the issue has checked; choosing one adds it with `--add-label` or takes
  it off with `--remove-label`. A field with no value yet still shows its
  chip ("No priority", "Unknown" for the sprint, "No milestone"), so it
  can be set; a menu with nothing to choose, such as GitHub's priorities
  when no issue on the board has one, stays text. One
  change of a field of an issue runs at a time, never retried, while the
  chip says "Setting", keeps the keyboard, and opens nothing; a toast says
  what was set ("Set TIM-90 to High
  priority in Jira."), that the tracker has no such priority or milestone
  or no single current sprint (nothing changed), Timber's reason (such as
  a GitHub board without `[github].project`), or that it may have been
  changed when the run was cut off. A Timber without the options says
  "This Timber cannot set an issue's priority, sprint, or milestone.
  Timber 0.5.0 or newer can. Nothing was changed." The board's list, and
  the panel, are read again after any outcome.
- New issue (issue 635). A New issue button sits right of Refresh in the
  board's title line, for the board's tracker ("Create an issue in Jira").
  It opens a dialog, "New Jira issue in <repository>": Title (the keyboard
  starts there), Description (Markdown, optional), then Assignee,
  Priority, Milestone, Sprint, and Labels, each optional. Assignee offers
  the people Timber lists, the signed-in one marked "(you)", read as the
  dialog opens; before they are read, or with a Timber that cannot list
  them, it offers Me. Priority offers what the details panel offers,
  from the issues of the list shown, and says where the others are.
  Labels lists a box for each label seen on the board, for a quick pick,
  and a field under them takes any other name: Enter or Add puts it among
  the boxes, ticked (Enter there never creates the issue), and a name the
  board has, typed in another case, ticks the board's own. On Linear the
  line under it says Linear adds only labels the team already has, and a
  label Linear did not take is named in the toast. Milestone offers the
  open milestones; Sprint is a box, "Put it in
  TIM Sprint 14", only where the details panel can set the sprint, with
  the same line where it cannot. None of them offers nobody or none,
  since a new issue has none already. With Assigned to me or Current
  sprint on, the dialog starts with the person as assignee or the box
  ticked, so the new issue shows on the board as filtered; both are
  visible and can be changed before anything runs. The exact command shows
  in the footer and follows each pick, such as `timber __app-issue-create
  --tracker=jira --title=<title> --label=proxy --assignee=me
  --sprint=current`; the title and description are left out of it, as for
  an issue made from Slack. Create issue is disabled until the title has
  text. Timber makes the issue, then sets the parts. Once it is made the
  dialog closes and a toast names it ("Created TIM-101 in Jira."), and
  the board reads its lists again, so the issue shows once a list shown
  holds it. A part Timber could not set leaves the issue made: the toast
  says which, in Timber's words, and to set them on the board, and is
  marked as a problem; a description over 30,000 characters is cut, and
  the toast says so. A create that failed stays in the dialog with
  Timber's reason, which says when the issue may have been made anyway. A
  Timber without the command (before 0.5.0) says "New issue needs Timber
  0.5.0 or later. This Timber is 0.4.0."
- Check out PR opens a pull request someone is already working on, for
  review. The pull requests are the ones the tracker itself links to the
  issue, as Timber lists them; the app never guesses them from branch
  names. A done card, a card whose links could not be read, and a card
  with a worktree here have no Check out PR. It opens a small dialog like
  New worktree: the pull request by number and branch (a list to pick from
  when there are several, with draft and fork marked), and the exact
  command, `timber open --issue <tracker>:<key> --no-setup --result-file
  <temporary file> --no-editor --no-agent -- <branch>`, before anything
  runs. `--issue` links the worktree to the issue, so the card shows its
  pill on the next read. Timber never asks anything there: an ambiguous
  branch, a worktree linked to another issue, or an issue it cannot look up
  fails with Timber's reason, which stays in the dialog. Once the worktree
  exists it is selected on its Pull request tab, and setup scripts Timber
  left run in a terminal beside it, as for Existing branch: only in a
  worktree the check out created, never in one that was already there.
- Check out PR offers the repository's workflows in the same Workflow field
  as Existing branch, below the pull request and above Tag, on None to
  start with. A picked workflow is `--workflow <name>` in the command, and
  the setup terminal passes it again, since Timber does not remember it.
  With no workflow, or one that leaves the agent unset, there is no Agent
  field and no agent starts, as before. A workflow that sets an agent
  starts it beside setup once the check out created the worktree, never in
  one that was already there; a workflow that turns the agent off starts
  none. Either way New worktree's Agent field shows, defaulting to the
  workflow's choice, and any saved agent, multiplexer, or None can be
  picked in its place, which then starts instead while the workflow's setup
  still runs (issue 769). The same Prompt field shows the workflow's prompt,
  for its own agent or one picked in its place (issue 1202); the footer
  names the command that starts. The Pull
  request tab shows after those start. A read failure or a repository with
  no workflows shows what Existing branch shows. A failed run keeps the
  pick; when Timber created the worktree before it stopped, the next run
  passes the same workflow, even if the list can no longer be read, and
  finishes it: setup runs and the agent that run planned starts, or the
  one picked in the Agent field since.
- A fork's pull request, a github.com pull request of another repository
  (any, when this repository is not on github.com), and every pull request
  of a GitHub issue from another repository (a project's sprint can hold
  them) shows in the dialog with the reason it cannot be opened here, and
  its button stays off. A card whose pull requests are all refused still
  opens the dialog, so the reason can be read; its tooltip says so. This is the app's reason, not Timber's: `timber open`
  resolves a bare branch name in this repository only, so it could open an
  unrelated branch of the same name and link it to the issue. Where the
  tracker cannot tell a fork (Jira here, Linear always), Timber is asked
  and its answer stands. When no branch has the exact name, Timber may open
  one by its ticket prefix and link that; the toast then names the branch
  Timber opened. Linking needs one tracker lookup, so offline or signed
  out, Check out PR fails with Timber's reason where a plain open would
  not. When the list read afterwards does not show the worktree, the toast
  says so, and neither its tab nor setup starts.
- The board reads when it opens, when a toggle is turned, a tracker is
  picked, or a custom or saved filter is ticked or unticked, and on
  Refresh; on a Jira board opening, a tracker picked, and Refresh also read
  the board's custom filters and the saved filters. There is no timer. "Read 2 minutes ago" says when. Each
  column scrolls on its own and a long sprint draws only the cards in view.
  A sprint comes whole, up to Timber's 500, with or without Assigned to me;
  without Current sprint the board shows the first 50, and a cut-off list
  says so at its end.
- Each failure to read is a quiet word or line in the view, never a
  dialog. (Check out PR and Start work run a Timber command, so like New worktree they are
  dialogs, and their failures stay in them.) A failed refresh keeps the last
  list on screen with a grey word beside the title ("offline", "sign-in needed", "no access", "not found") and Timber's
  reason in its tooltip. A first read that fails says so in a line, with
  Timber's reason. One with no usable login points at Settings, Repository,
  Issue tracking first and offers "Open Issue tracking settings": a Jira
  site and login, or a Linear key, is checked or replaced there, and a GitHub login is tested
  there, with `gh auth login` beside it, since Settings cannot sign in to
  GitHub. No tracker set up says the same place sets up Jira or Linear, and
  that GitHub issues need a github.com remote, with the same button. No current
  sprint and an empty list each say so in one line; an
  empty list names the toggles ("Nothing assigned to you in the current
  sprint").
- A Timber without `__app-issues` shows that the board needs a Timber built
  from its main branch. No Timber release has the command yet; the message
  names a version once one does.
- An issue's details (issue 632). Its title, on a card or a List row, is a
  button that opens a panel beside the board, which keeps its place and
  marks the issue shown. A GitHub issue of another repository than the
  selected remote's, which a Project can hold, opens in the browser
  instead, as its tooltip says: Timber reads a number in this repository,
  so its details are never read, or a comment posted, on this repository's
  issue of the same number. The panel reads, top to bottom: the key with
  "Open in GitHub" (or Jira, Linear) and Close; the title, which takes the
  keyboard; the issue's own Start work, Open worktree, or Check out PR, as
  on its card; Blocked, with each blocker, which opens in the panel when it
  is in this repository's tracker and in the browser otherwise; the
  description; the fields; then the comments, oldest first, and a box to
  post one. The fields are a row of chips (the mock's chip bar): Status,
  Assignee, Priority (No priority when the tracker says it has none), the
  sprint when the board knows where the issue is, the milestone, then the
  labels. Assignee opens the Assign to menu, and Priority, Sprint,
  Milestone, and the labels open their own menus (both above), when the
  board lists the issue; a card's status changes on the board (issue 631).
  What the board already knows
  shows at once; the rest comes from `timber __app-issue <key> --details`,
  read when the panel opens and on Refresh. The description and comments
  are rendered Markdown: no HTML runs, images are not loaded, and links open
  only in the browser. When Timber has older comments than the latest 50,
  the panel says to read them in the tracker. Escape or Close puts the panel
  away and gives the keyboard back to the title; Escape keeps a comment
  being written.
- Posting a comment runs `timber __app-issue-update --tracker=<tracker>
  --comment=<comment> -- <key>`, shown under the box before it runs, the
  comment itself left out. Comment is off while one posts, so it is never
  sent twice, and nothing retries it. Posted, the box empties, "Comment
  posted." shows, and the details are read again. Otherwise the draft stays
  with Timber's reason, and when the run was stopped or cut off the line
  says it may have been posted and to check the comments first. A Timber
  without `--details` keeps what the board knows in the panel and says it
  needs a Timber built from its main branch, with no comment box; a failed
  read says why in Timber's words and keeps the details read before.
- Moving an issue (issue 631). A card is dragged to another column, and
  the drop moves the issue to that column's status. A card that can move
  shows a hand to grab it by, and a closed hand while it is carried. While
  it is dragged, only the column under the pointer speaks: the exact
  command a drop runs, `timber __app-issue-update --tracker=<tracker>
  --status=<name> --any-direction -- <key>`, before the drop, with the
  column ringed; or why it cannot go there ("TIM-88 is here.", "TIM-88
  cannot move to No status.", the forward-only reason, or "Jira offers no
  move from In Progress to To Do for TIM-80." when the statuses Timber
  read for the issue, as it was pressed, leave that one out). A drop
  there says the same in the line under the pickers and runs nothing. A
  read that failed limits nothing: Timber's answer to the move decides.
  The columns stay as they were while a card is dragged. A press becomes
  a drag only after the pointer moves a little, so a click on the title
  still opens the details; controls on the card keep their own press.
- The keyboard does the same from each card's Move to button (an arrow
  beside Open in the tracker, shown while the pointer is on the card or
  the keyboard in it), and the List from its Status, which is a
  button with a small arrow: a menu lists each status with the command
  under it. Up and Down move, Enter chooses, Escape closes and gives the
  keyboard back to the button, which it keeps after the move draws the
  card in its new column.
- A move shows the card in its new place at once, and the board is read
  again after it, whatever happened, since even a stopped move may have
  landed. Done, the line under the pickers says "Moved TIM-88 to Done.";
  refused, the card goes back and the line says Timber's reason, as an
  alert. There is no Undo: a wrong move is corrected by moving the card
  back, which is why moves pass `--any-direction`. Bots' moves never do,
  so they still never go backward.
- Which moves the Timber found makes is read as soon as a list shows, with
  a probe that changes nothing, so a card can be dropped at once, and
  again after Refresh unless it moves both ways, so a newer Timber shows
  without a restart. A Timber without
  `--any-direction` (0.4.0 and before) moves only forward: a status behind
  the issue (an earlier category on Jira and Linear, any status for a
  closed GitHub issue) shows disabled with "This Timber moves an issue
  only forward, so a move back to an earlier status needs a Timber built
  from its main branch.", and its commands leave the option out. A Timber
  without `__app-issue-update` (0.2.0) says the board cannot move issues
  and that Timber 0.3.0 or newer can. GitHub moves only through a
  Project's Status field: without `[github].project` the board says to set
  the Project in Issue tracking, and a Project's issue of another
  repository says Timber moves only this repository's. On a list whose
  columns are not the Project's, the issue's options are read when it is
  picked up.

## Orchestration board

A repository's workers on one screen (issue 1090): every worktree linked to
an issue, and every quick fix Dispatch made, with its agent's live screen, the ones that need you first, under
the orchestrator's tile (see [The orchestrator](#the-orchestrator)). A
worker is a worktree Timber lists as linked to an issue, however it was
made (Start work, a bot, or the command line), the primary checkout too,
or a worktree Dispatch made for a quick fix (issue 1233), unless it is an
arena's attempt, or the orchestrator's tile holds the primary checkout's
conversation. A worktree made by hand and linked to no issue is not one,
but while its agent asks a question with `timber crew ask` it has a card too
(see Crew questions, below).

- **The switch.** Settings, Orchestration, in the Workflow group after
  Agents, has the group "Orchestration board", with one switch, "Show
  Orchestration", and the hint "Adds an Orchestration row at the top of the
  sidebar, for every repository." Under it, "Orchestration row" chooses
  where the row sits against the Issues row: "Beside Issues", the default,
  or "Under Issues", off while the switch is off. Both save with the
  section's Save. The group
  says that turning it off hides the row and the board, that
  agents can then use no `timber crew` command, and that nothing that waits in
  the queue starts; it stops no agent and removes no worktree. With issues
  queued, the switch's hint says how many, and that none starts by itself
  while this is off. It is off on a new install and after an update, and
  nothing asks about it at start. The Settings search finds it.
- **The row** (issue 1654). With the switch on, one "Orchestration" row, with
  a grid of four squares, sits at the top of the sidebar, above the filter,
  which searches worktrees only, after the Issues row: on the same line, or
  under it as Settings places it. On one line, Issues keeps its name whole
  and a narrow sidebar shortens Orchestration's. In an amber pill at its right it shows how
  much waits for you in every repository, folded ones and folded groups too,
  and nothing when nothing does. It opens the dashboard in place of the
  workspace, and stays selected while the dashboard or a board shows.
  Choosing a worktree, a session, or another row puts them away. Turning the
  switch off hides the row at once and, while the dashboard or a board shows,
  shows the selected worktree again. The window reads what the count needs of
  every repository as it opens, so the count is right before any board was
  opened. A click on a crew notification still opens its repository's board.
- **What waits for you** (issue 1654). One definition, used by the row, the
  tabs, the cards, the header, and the board's Needs you group:
  - each worker in Needs you, once, however much of it waits: a question
    only you or also you may answer, an agent that needs you, a review that
    waits for you, an orchestrator's message that waits for Send or Remove,
    a merge that waits for you, or a race to pick;
  - the orchestrator itself, once, for a question or an agent that needs you;
  - each decision on its plan: a proposed plan, each task asked for outside
    it, and each request to add.

  A proposed plan that no decision reaches (its orchestrator ended) shows on
  the board and is not counted, as it has no notification. A worker's plan
  limit, an orchestrator switch, a held queue line, a failed Dispatch, and a
  worker stopped with no pull request are not counted either.
- **The header and tabs** (issue 1654). "Orchestration", then a line such as
  "2 waiting for you · 6 workers in 3 repositories", or on a board "1
  waiting for you · 3 workers"; merged workers are not counted as
  workers. Under it, tabs: "Dashboard", then one for each repository that
  has a card (below), each with its own amber count, in the sidebar's order.
  Many tabs wrap. The header stays as the tabs change what is under it, so
  the keyboard stays on its tab. The title bar says "Orchestration", and on a
  board "Orchestration / repository".
- **The dashboard** (issue 1654). A card for each repository that has
  agents: an orchestrator that runs or sleeps, a worker that is not merged,
  anything queued or waiting, or any agent that runs or sleeps. Two columns
  where they fit. A card's header has the repository's color, its name,
  "3 workers", its count, and "Open board", and the whole header opens the
  board. A card with something waiting has an amber edge. Under the header,
  one row each: the orchestrator first, then the workers, those that need
  you first. A row has the agent's mark as the sidebar draws it, the name of
  the task, under it why it waits, or what the agent last reported, or the
  worktree's name, and its state at the right. One click opens its session or
  worktree. The orchestrator's row opens its chat full size, also while its
  plan waits, where a line above the chat leads to the plan on the board; with
  no chat yet, it opens the board, as a race's row does. Beside it is the
  button with the chat's name (see
  [Picking the orchestrator](#picking-the-orchestrator)). A card with
  only other agents says "Its agents are in worktrees that are not workers."
  Under the cards, "No agents running:" names the other repositories; a click
  on a name opens its board, where Start starts an orchestrator. Only the
  cards scroll, never the window.
- **Back to Orchestration** (issue 1654). A worktree opened from the
  dashboard or a board has this button in its header, and keeps it while you
  move between worktrees. It goes back to what you left, or to the dashboard
  when that repository has left the list, with the keyboard on its tab.
  Opening any board, the dashboard, or an arena forgets it.
- **The board.** Under the header, "Scorecard" and "Dispatch…" (see
  Dispatch, below) at its right. The board's first line is "At most 3 at
  once", or "Workers run `implement`, at most 3 at once" when every
  dispatched worker runs one workflow, and the number is a list to change it
  in. Under it, the groups, each with its name and count, in the order Needs
  you, Pull request open, Working, Queued, Idle, Merged; an empty group is
  not drawn. The orchestrator's tile is above them all. Only the groups
  scroll, never the window. With no workers, under the orchestrator's tile
  the board says "No workers yet" and "A worker is a worktree linked to an
  issue, or a quick fix. Use Dispatch to start several, or Start work on an
  issue on the Issues board to start one." Over the groups, and scrolled with
  them, the board says which worktree Dispatch is making and which issues are
  next, and names each issue that went wrong with Timber's reason.
- **The groups.** Each worker is in one group, the first rule that fits
  deciding: Needs you, it waits for you (see What waits for you; a subagent
  that needs you counts, as in the sidebar), whatever its pull request says;
  Merged, its pull request is merged and its worktree is still there; Pull
  request open, its pull request is open or a draft; Working, its agent is
  working or runs without reporting a status; Idle, every other, as when
  its agent is done, ended, asleep, or not started. A pull request closed
  without merging puts it in neither pull request group, and a repository
  whose pull requests cannot be read still shows its workers in the others.
- **A tile**, in Needs you, Pull request open, Working, and Idle, is the arena
  dashboard's tile, one shared part: its head has the issue's key ("#41",
  "TIM-88") and title, or the key alone when the title could not be read,
  and the agent's state in the dashboard's words ("Working", "Needs you:
  approval", "Running", "Asleep", "Not started"); under them, the agent's
  name, the workflow of a worker Dispatch made, and the worktree's name, as
  in "Codex · implement workflow · GH-51". Its middle is the live, read-only
  screen of the worker's newest agent session, drawn only while the tile is
  in view, or why there is none ("No agent runs in this worktree."). Its foot has
  the worktree's changes in the sidebar's words ("4 ahead, 1 behind base",
  "6 modified, 1 untracked", "Clean") and, for an open pull request, its
  number, checks, and review as the row's flags say them ("#38 · checks
  fail · changes requested"), on GitHub and on Bitbucket. "Open" selects
  the worktree and puts the keyboard in that session; a click on the
  screen does the same. Beside it, a tile with an open pull request has
  "Open pull request", which opens it in the browser. A tile in Needs you
  has the amber border.
- **A quick fix's tile** (issue 1233) says "Quick fix" where an issue's says
  its key, and its brief, on one line, as the title. Its foot also has "Copy
  brief", which puts the whole brief on the clipboard and shows it on hover.
  It moves between the groups as any worker does, and it stays when its
  agent moves to another branch. A worktree that is linked to an issue later
  shows as that issue's worker.
- **Card add-ons.** Under a tile's foot, a card has its add-ons, each a part
  of its own under a 1px line, drawn only when it has something to say.
- **Stacked start** (issue 1241), on a worker that started from its blocker's
  branch: "Started from GH-12 (#12).", and under it what there is to say, such
  as that the blocker's branch has new commits, that #12 was merged or closed,
  or that the pull request goes elsewhere and so shows #12's changes. Where
  there is something to do, one button, "Rebase…" or "Set base…", opens that
  dialog with the ref filled in; nothing runs until pressed there. The part
  goes once the worktree's base is no longer the blocker's branch and no pull
  request is left on it.
- **The question** (issue 1228), the first add-on. While the worker's agent
  waits on a question that is read for certain (Claude Code and Codex, the
  forms in [docs/phone.md](phone.md)), the card shows the dialog's words,
  such as the command it asks about, in 12px mono `text2`, a line each as
  the terminal has them, then a button for each choice, one under the other:
  the digit in mono `text2`, the choice in 13px, and what the agent says
  about it in 12px `text3`, on `bg-pane` with a 1px line and 6px corners. A
  click answers, with no confirm step, and the buttons are off while the
  answer is on its way. An answer in the terminal takes the question off the
  card. When nothing was sent, a line over the buttons says why ("The
  question changed. Nothing was sent."). A question takes no press in its
  first half second, nor in the half second after its buttons moved, since a
  card that was answered leaves Needs you and another slides into its place.
  Any other question, another agent's, or a subagent's, shows nothing more
  than "Needs you", and Open answers it. There is no switch for it.
- **Crew questions** (issue 1235), the second add-on. An agent in one of the
  app's terminals asks with `timber crew ask`; while Settings does not show
  Orchestration, a new question is refused, saying how to turn it on. The card shows the question's text
  as it was written, in a box of its own that scrolls when it is long, then a
  field "Your answer" and "Send". A question that ends in a numbered list of
  two to six lines also has a button for each, which sends exactly the words
  it shows; the request carries only text, so nothing else gives choices.
  Enter sends and Shift+Enter breaks the line. What you wrote is kept while
  the card is away. The buttons take no press in their first half second, nor
  just after they moved, as an agent's question above. Several questions show
  oldest first, and one asked by another session than the card's screen says
  "Asked by" and its name. A card with a question is in Needs you, says "Asks
  a question", and counts in the sidebar, as the orchestrator does once for
  a question of its own (see What waits for you). A worktree that is no worker, or an
  arena's attempt, has a card while it asks, named by the worktree; a quick
  fix keeps its own name. The orchestrator's questions are on its tile. While no command waits for the
  answer the card says "The agent is not waiting right now. It gets your
  answer when it asks again." The first answer wins, and the card says why
  when one was not taken. Ending the command in the terminal takes the
  question off the card about half a minute later, or at once when the agent
  itself ended; a session that ends or closes takes its questions with it. A
  question of a kept session is there again after the app restarts; other
  sessions end with the app. A phone's board shows them too (issue 1236; see
  Phone orchestration below).
- **Who answers** (issue 1242). Settings, Orchestration has "Who answers
  workers' questions", with a box for "Orchestrator" and one for "You", both
  ticked at first. The only ticked box cannot be unticked. With both, either
  may answer and the first answer wins. With only "You", the orchestrator sees
  that the worker waits and the app refuses its answer. With only
  "Orchestrator", the card shows the question, no answer controls, and "The
  orchestrator answers this. Settings, Orchestration changes who may."; it
  also stays out of Needs you. You answer all the same while the orchestrator
  may not: none runs, it is paused, the question is from a worker outside the
  approved plan or from an agent with automatic follow-ups off or no recorded
  terms, or the orchestrator passed it on ("The orchestrator left this one to
  you."). A change applies to questions already waiting. A permission prompt
  is no crew question, so the orchestrator can never answer one. The card
  keeps the last answered question with "Answered by the orchestrator" or
  "Answered by you".
- **Reports** (issue 1242). The brief of a task the orchestrator hands out ends
  by telling the worker to ask with `timber crew ask` and to write a short
  report, under 4 KB, to `report.md` in its crew folder. The plan card shows
  those words under its tasks, before you approve. The worker's card shows the
  report, in a box of its own that scrolls when it is long. A handed-out
  worker that ended without one says "It left no report." The app reads
  nothing an agent prints to find a report. Writing it can ask for your
  permission, as Claude Code does in its default and acceptEdits modes: the
  card then shows Needs you before the worker ends.
- **Files another worker changes** (issue 1234), the third add-on, under the
  questions. When two workers change the same file, both cards say "Also
  changed by fix/other", the other worker's worktree name, in amber 12px, and
  under it the files, in 12px mono `text2`: five, then the rest under a line
  that opens ("7 more files"), up to 50, then how many are not listed. One
  such part for each other worker. Committed changes since each worktree's
  base count, and uncommitted ones, untracked files too, so it shows before
  any pull request. It goes once one of the two no longer changes the file,
  or its pull request is merged, and a merged worker is compared with nobody.
  Nothing is stopped, and there is no switch for it.
- **Merged** is one line for each worker: its key, its title, and a button
  "Open pull request #57". Cleaning up a merged worker stays with Done.
- **What it reads.** The worktree list and its links, the linked issues'
  titles the window already reads, the pull requests and changes the
  sidebar already has, the sessions, where Dispatch stands, and, while the
  board shows, the files each worker changes.

### The scorecard

"Scorecard", beside Dispatch in the board's header, shows in place of the
groups which models do the best work in the repository (issue 1248). "Back to
the board" returns. Only its body scrolls.

- **What is counted.** Merged pull requests of workers Dispatch made, for one
  repository. One block for each agent, model, and effort level, the one with
  the most issues first: Model and Effort ("Agent's default" when neither the
  choice nor the command names one), Issues, Review loop rounds, Checks passed
  first time, and Time to merge.
- **The numbers.** Issues are distinct tasks. Review loop rounds is the mean,
  Checks passed first time the share that passed, and Time to merge the middle
  time from opened to merged. Each says how many pull requests it is over, and
  "Not known" when none says; nothing unknown counts as zero. Under 5 issues a
  block says "Too few issues to compare", and a number over fewer than 5 is
  marked "too few".
- **The period.** "Merged in": Last 7 days, Last 30 days (the default), Last
  90 days, or All time. One whose merge time is not known is only under All
  time, and the view says how many those are.
- **Each pull request.** A block opens to its pull requests, each with its own
  rounds, first checks ("Passed", "Failed", "No checks", "Still running", or
  "Not known"), time to merge, and link, so every number can be checked.
- **Said on the view.** How several agents are counted, that pull requests
  closed without merging are left out, that a check run again on the same
  commit replaces its first result, the command that reads dates and first
  checks, and "Kept on this computer. Not sent anywhere or used to train a
  model." With Timber older than 0.5.8 it says how many pull requests have no
  dates or first checks, and why.
- **Clear record.** Asks once more on the view, then removes what has merged.
  Open pull requests are counted when they merge.

A phone has no scorecard.

### The orchestrator

The first tile on the board, under the heading "Orchestrator", is the
repository's orchestrator (issue 1229): an ordinary agent session in the
primary checkout, which you can open and type to like any other. It is not a
worker, and is in no group or count. With none started, the board works as it
does without it.

- **Which agent.** The orchestrator of the repository's crew (issue 1231, see
  [Crews](#crews)), with its model and effort, else the repository's default
  agent. No provider is built in. An agent whose provider rule is "Never" or
  not offered cannot be it, and the tile says so. With no default agent, the
  tile says why, and Start is off. A crew's orchestrator that is not
  installed, or not looked for yet, starts nothing, and the tile says which;
  one no longer saved in Settings, Agents gives way to the default agent, and
  the tile says so.
- **What the tile holds.** The orchestrator, running or asleep. With none,
  an agent conversation already running or kept in the primary checkout,
  so you can open it and type to it without starting a second one. With
  neither, what Start would run. A session in a multiplexer is not looked
  into.
- **The tile** is the workers' tile: the state, the agent's name and "Main
  checkout", and the live screen. Running, it has "Open", "Stop" and
  "Plan…"; asleep, "Start", "Stop" and "Plan…"; else "Start" and "Plan…".
  "Stop" closes the session, as closing its chip does. Before anything runs,
  the tile shows the command Start runs and, closed at first, "Starting
  prompt", the exact text it sends.
- **The starting prompt** says the job: look for issues that already cover
  the work, propose a plan, wait for approval, hand out work with the
  `timber crew` commands, and bring anything outside the plan back to the
  person. It gives the shape of the plan file, says how `timber crew send`
  sends a worker a follow-up, and says what it may not do: merge, force-push, remove a
  worktree, or answer another agent's permission prompt. It is pasted and sent
  with Enter once the agent is ready, as a prompt chop is, and never put on
  the command line.
- **Plan** opens the Plan box: a goal to type, the tracker's open issues
  with a tick each, or both. It shows the command (or that nothing starts)
  and the exact message before "Plan" sends it. A new or sleeping
  orchestrator starts and gets the starting prompt with the plan; a running
  one gets them in its session. A chat that was sent the starting prompt
  before gets the plan alone (issue 1557). The board stays on screen. An issue goes as
  its number and tracker, never its title.
- **Nothing is sent** while the agent asks something (as far as the app can
  tell: an agent that does not report it may still be asking, and the box
  says to answer first), while its starting prompt is on the way, or when it
  no longer runs. The box stays open and says why. An agent typed into a
  terminal gets the message pasted with no Enter, its session is shown, and
  you press Enter.
- **After a restart** it comes back as other kept sessions do, and is sent
  nothing. Only one session of a repository is the orchestrator at a time.
- **On the phone** it is the first card of the board (issue 1243; see Phone
  orchestration below). Like the tile, that card holds the primary checkout's
  conversation, so it is no worker there.

### Picking the orchestrator

With several chats in the main checkout, you choose which one orchestrates
(issue 1557).

- **Where.** A button with the leading chat's name on the repository's
  dashboard card and on the orchestrator's tile, and an arrow on that chat's
  chip in the main checkout, which also carries the Orchestration mark. All
  three name the same chat. Nothing of it shows with Orchestration off.
- **The list.** The main checkout's agent chats, those running and then those
  asleep, each with its name, mark and state, the current one ticked. One that
  cannot be picked is listed with why: the provider rules, or an agent typed
  into a terminal. It is reached with the keyboard, so its reason is read.
  Under them, "+ New chat".
- **What a pick does.** The picked chat orchestrates and the others run on as
  ordinary chats. The first time a chat is picked it is sent the starting
  prompt, never again. A dialog shows the message and what runs before the
  press; a sleeping chat is woken first. A running chat with nothing to be
  sent is picked at once. Nothing is sent while a chat asks something, is in a
  turn, or does not say which: the pick is refused with why, and the old
  orchestrator stays. An agent that reports no status can therefore be picked
  only when there is nothing to send it; "New chat" works for any.
- **A plan that waits** stays on its card, with your edits. The command the
  old chat waits on is refused, saying another chat is the orchestrator now,
  and the new one is asked to propose the plan again, so that it hears your
  answer. Decided before it does, the answer is given to it as it proposes.
- **Locked.** While an approved plan's work is not finished (a task not handed
  out, queued or running, or its pull request opened or stuck), no chat can
  be picked, and the list leads to "Switch orchestrator". It opens again once
  each pull request is ready, merged or closed; "Clear plan" ends it at once.
- **Commands.** Only the picked chat's `timber crew` commands that lead the
  work are accepted. `timber crew ask` works from any chat.
- **The phone** picks nothing; its board shows the orchestrator as before.

### The orchestrator's plan

`timber crew propose` shows the orchestrator's plan as a card under its tile
(issue 1238). The card is there while there is a plan, a task that waits for
you, or Pause. It holds the whole of what would happen, and nothing is made or
started before you approve.

- **Each task** has a number, which is the order they start in, a title, the
  brief, its issue choice, agent, model and effort, and the commands it runs.
  Every part can be edited, and a task can be moved up or down or removed. A
  task can also be a race (see [Racing a task](#racing-a-task)).
- **The issue choice** is one of three: "Use an issue" (tracker and number or
  key), "Create an issue first" (tracker, title and body, all shown), or "No
  issue" (a branch name). "Create an issue first" creates it only on approval.
  The number is not known before, so its `timber new` line says
  `<the new issue>` in its place. The agent is sent a first line the app
  writes, shown on the card, then the brief.
- **Why a task holds approval** is said under it: an agent that may only be
  started by hand, a missing agent, a model the command already sets, or a
  branch or issue that cannot be read. A race is also held when it is wider
  than "Workers at once", or when the Timber found has no arenas or does not
  run one of its agents' tools in one (issue 1325). Approve asks the desktop
  again before anything is made. A phone says the width under the task; a tool
  Timber does not run is said beside its Approve once pressed. A limit lowered
  after approval refuses the `delegate` with the same reason.
- **Approve** creates the issues first, one at a time, then answers the
  orchestrator with the plan as approved. An issue the tracker did not confirm
  stops the approval and is marked on its task; it is made again only when you
  press "Create it again", after you looked in the tracker. A tracker that says
  it made none, as for a sign-in, stops the approval with no mark. Issues
  already made stay, as "Use an issue". A decision on tasks that changed since
  you saw them is refused, and so is a plan too long to send back.
- **Send back** gives the orchestrator your comment, and nothing is made.
- **A plan whose orchestrator ended** stays, and says that it will not hear
  your decision.
- **An approved plan** shows where each task stands: not handed out, queued,
  running, finished, or did not start. "Clear plan" takes it off the board and
  stops nothing.
- **Collapsing it** (issue 1513). The "Approved plan" heading is a button. A
  press leaves one line with the number of tasks, such as "Approved plan: 3
  tasks", hiding the goal and the tasks; another opens it. It starts open. The
  choice is kept by the plan, so it holds while its tasks change, and a newly
  approved plan starts open. "Clear plan", Pause, a proposed plan, tasks that
  wait, and requests to add stay. Each device keeps its own: the window in its
  saved layout, a phone on itself. It has no setting.
- **Handing out.** `timber crew delegate` puts an approved task in Dispatch's
  queue, under the same limit, with the command the card showed. A task that
  is not in the plan, was handed out already, or differs in its brief (line
  breaks and spaces aside), agent, or model waits under "Outside the plan" for
  "Start it" or "Refuse". Only the implementer role can be handed work, and a
  crew's label rules are not applied: the plan names each task's agent.
- **Why a command waits** (issue 1555). While a `send` or `delegate` waits for
  you, `timber crew` says so: the button to press where the card offers one,
  then why.
- **"Start it" also covers the messages** (issue 1529). The orchestrator's
  follow-ups to that worker go by themselves while the agent you approved, or
  the one that took it over at a plan limit, runs there, with or without an
  approved plan, and also after a newer plan or "Clear plan". Pause and the
  provider rules still apply. It covers messages alone: the worker's questions
  still come to you, and failing checks and review points wait as for any
  worker outside the plan. It goes with the worker's record, and "Add to plan"
  replaces it, so the plan says what goes from then on. A worker started this
  way before this version has no such approval.
- **Pause** holds what the orchestrator handed out and has not started, over a
  restart, and Resume lets it go. Running workers go on, a worktree already
  being made gets its agent, and what you dispatch yourself still starts.
- **`timber crew wait`** answers when a worker it handed out moved on, did not
  start, or asks a question (issue 1242). Each is given once, and what happens
  while the orchestrator is busy or closed is kept until it asks. A worker
  that sits idle with no pull request is not reported, even with its report
  written, so the orchestrator also reads `timber crew status`, which also
  gives the approved plan with its briefs. The questions of workers you
  dispatched yourself do not reach it.
- **How a worker moves on** (issue 1376). Each comes with its report, branch,
  pull request, and checks, and `status` shows the same words:
  - `opened`: its pull request is open. Its place is free from here, so the
    next task starts.
  - `ready`: every check passed, and the review loop passed or is off. A pull
    request with no checks counts as passed once a later read still shows
    none. It comes once for a commit, and again when a later push passes. It
    says when the pull request is a draft, conflicts, or has commits the
    review did not read.
  - `stuck`: failing checks used up their 3 tries, the review loop stopped
    without passing, or checks are still pending after 30 minutes. It says
    which. `ready` can still follow.
  - `finished`: its agent ended without a pull request. It says when it left
    no report, or when the pull requests could not be read.

  A worker you dispatched yourself has no events, and `status` shows it as
  `opened`, `merged`, or `closed`, never `finished`, once its pull request is
  known.

  A pull request is read when the app reads it anyway (see Pull requests), so
  with background fetching off these wait for the next read. A failing check
  the app does not send back, as when the worker's agent ended, leaves the
  worker `opened` with failed checks. The orchestrator is told to say a pull
  request can be merged only after `ready`. All this needs a Timber release
  that reads it; with an older one `wait` says `finished` once the pull
  request opens, and `status` shows only the older states.
- **Its answer** is `timber crew send --question`. It may answer inside the
  approved plan, and sends "ASK THE PERSON" alone to leave a question to you.
- **Turning Orchestration off** takes no new crew command, each refused with
  how to turn it on, and starts nothing from the queue. The plan is kept, and
  what already waits for you is answered once it is on again. A question
  still open when the app is restarted while off is refused.
- **On the phone** the plan is a card under the orchestrator's, and is edited
  and approved on a screen of its own (issue 1243; see Phone orchestration
  below). "Clear plan" is there too (issue 1560), where it asks first: the
  phone's sheet says what clearing does and how many tasks were not handed
  out, are still running, or did not start. The desktop keeps its single press.

#### A request to add an issue

Any session of the repository in the app can ask with `timber crew add` to put
an issue, or `worker:<name>`, into the plan (issue 1343), with a brief in a
file or with none. The other crew commands but `ask` stay the orchestrator's.
The request is shown under "Asked to add" on the plan card, with who asked,
and nothing starts and nothing joins the plan before you press "Add to plan".

- **With no worker** it is a task with its brief, agent, model and effort,
  all editable, the command that would run, and the line the agent is sent
  first. The agent is the crew's implementer, else the default agent. Adding
  puts it in the plan and in Dispatch's queue, where "Workers at once",
  Pause, and the provider rules hold for it as for any task.
- **With a worker that runs** it is added as "Add to plan" adds it (below),
  and the card says what that lets the orchestrator do. Nothing is started or
  typed. A worker that started, or went, since the request was shown is shown
  as it is now before anything is done.
- **The asking session hears** added, added with what you changed, or your
  refusal with the reason you typed.
- **Refused without asking you,** with the reason: Orchestration off, no
  orchestrator running, an issue already in the plan, queued, in the plan
  that waits for your approval, outside the plan and waiting, or already
  requested by another session, and a worktree whose worker cannot be added.
  The same session asking again with another brief replaces its request.
- **It is kept over a restart.** A request whose session ended says that it
  will not hear your decision.
- **A later plan** does not keep a task added with no worker, as it keeps no
  other task it handed out.
- **A running orchestrator learns of it** from `timber crew status`.
- **On the phone** the plan card says how many requests wait at the desktop.
  They are answered there.
- **`timber crew add` needs a Timber release newer than 0.5.8.**

#### Workers that already run

A worker you started yourself, with Start work, Dispatch, or `timber new`
outside the board, can join the orchestrator's plan (issue 1341). "Add to
plan" is on its card, and the Plan box lists the workers with a tick each.
Before the press the app says what the orchestrator may do with it from then
on. Adding closes, restarts, and types nothing, and changes nothing in the
worktree.

- **It joins as a task already handed out.** With no approved plan, adding
  makes one that holds only the added workers. `timber crew status` lists it
  with its agent, branch, and pull request. `timber crew wait` gives its
  questions and its finish, each once, a finish or pull request it had already
  included. `timber crew send` follows the same rules as for any worker, and
  an open question it already had can be answered by you or the orchestrator,
  whichever is first. Delegating its issue again is refused.
- **What the plan does for its tasks, it does for this one.** The app sends it
  the pull request's later failing checks, and where the plan has a reviewer,
  reviews its pull request, which can start soon after the add. Checks that
  already failed are not sent by the add.
- **Places.** A worker counts toward "Workers at once" as it did before. One
  Dispatch did not start never takes a place for itself, also when you send it
  a follow-up. A reviewer of it takes one, as any reviewer does.
- **Not offered,** with the reason on the card and in the Plan box: the
  orchestrator's own checkout, an arena's attempt, a worktree with no agent,
  with an agent asleep, with more than one agent, or with an agent typed into
  a terminal. A worktree linked to no issue that Dispatch did not make, such
  as `timber new` with a plain branch name, is no worker and has no card.
- **A new plan keeps them.** A proposed plan's card says which added workers
  approving keeps, and which proposed tasks it drops as the same work. The
  orchestrator is then told the plan was changed.
- **"Remove from plan"** is on its card and on its row in the plan, which is
  also there once its worktree is gone. It stops nothing: the worker runs on,
  and the orchestrator hears no more of it. Its messages that were still
  waiting are dropped, and a review of it that was open is closed.
- **Phones** show an added task and the note on a new plan. Adding and
  removing stay on the desktop.

### Follow-ups

You can send a worker that already started something more to do (issue 1239).
"Follow up" on its card opens a field; Enter sends, Shift+Enter breaks the
line. The orchestrator does the same with `timber crew send`.

- **It is never typed into a question.** A message waits while the agent asks
  something, works, is still starting, or is not at its prompt. It also waits
  while something is typed in its terminal and not sent, or while Timber
  cannot tell whether it asks, as with an agent that reports no status. The
  card says which.
- **You can answer the question** whenever you like; the message goes after.
- **What the card offers** for a waiting message is Remove, Edit, Hold, and,
  where a press can do something, "Send now", "Type without Enter" (over
  typed text or an unknown state, so you press Enter yourself), or "Send
  again". Editing holds it until you save or cancel. A held message stays
  until you send it, and others pass it. A message that was not held goes in
  the order written.
- **It is typed once**, also after a restart. When a question came, the agent
  ended, or the app closed between the text and Enter, the card says to look
  in the terminal first, and only your press sends it again.
- **Which conversation.** It goes to the agent it was written for. If that
  one ended, the message is kept and says so. Another conversation started
  there gets it only when you press.
- **The orchestrator's** message starts with "Follow-up from the orchestrator
  in the Timber app." Inside an approved plan, to a worker the plan handed
  out and the agent the plan names, or to a worker you started outside the
  plan and the agent you approved (issue 1529), it goes by itself. Otherwise,
  while the orchestrator is paused, or for an agent with automatic follow-ups
  off, it
  waits for your press. The orchestrator is answered when the message is
  accepted, sent by you, or removed. A follow-up never answers a worker's
  question; `timber crew send --question` does (see Crew questions).
- **A worker sent back** takes a place of Workers at once again, also with a
  pull request, and gives it up when its turn ends. With no place free the
  message waits, and it gets the next one before a queued issue does. Typing
  in its terminal takes no place.
- **Send, also on a second device** (issue 1529). A message whose text may be
  in the terminal already is typed again only by "Send again", so a "Send now"
  or "Type without Enter" pressed before the card said so does nothing.
- **On the phone** a worker's waiting messages are on its card, with why they
  wait, "Remove", and the desktop's Send button (see Phone orchestration).
  Writing, editing, and holding stay on the desktop.

### A worker at its plan limit

When a worker's agent stops and its account's plan limit is used up, its card
says which limit and when it resets, and offers who can go on (issue 1247).

- **Stopped** means the agent reported an error, or it is idle or done and
  left no report. A worker whose pull request is merged or closed is not
  stopped. One that shows a question is offered a switch too, and the card
  says the question goes with the agent.
- **Who is offered.** Every other saved agent that is installed, that its
  provider's rules allow, whose plan has room past what Timber keeps back,
  and that is not a second account of a provider the worker already used.
  Where Timber cannot tell whose account an agent uses, it is not offered.
  "Continue with Claude Code" shows the command before the press.
- **What the new agent gets.** The same worktree, the task, the last report
  or "It left no report.", the commits and changed files, and the questions
  that had no answer. Not the old conversation. The old agent is closed
  first; if it goes on meanwhile it is not closed, and if it does not end, or
  another agent is started there, nothing starts. "Copy handover" keeps what
  was sent, for an agent that was not ready for it.
- **One agent at a time.** With a second agent running in the worktree nothing
  is offered; end it first. An agent typed into a terminal is seen only where
  it reports a status, so one that reports none is not.
- **By itself** Timber switches only for a task of an approved plan that names
  who takes over ("If it hits its limit" on the plan card, filled in from the
  crew), and only when the agent reported an error, asks nothing, and a read
  made then says it has no pull request. Otherwise the card says why it asks,
  or why the switch failed, and it tries again within 5 minutes.
- **A switch that did not finish**, as when the app closed, is said on the
  card with "Continue with" and "Dismiss". It never starts by itself.
- **Waiting.** "Wait for the reset" writes a follow-up, shown before the
  press, that is typed after the reset. It goes if the agent goes on by
  itself or another takes over. With no reset time known there is no wait,
  and the card says so.
- **Who worked on it.** After a switch the card says "Worked on by Codex, then
  Claude Code."
- **Limits.** An agent whose plan limits Timber cannot read gets no offer. An
  agent asleep at its limit says to wake it or close its chip. The primary
  checkout has the orchestrator's switch instead (below), and phones have no
  switch.

### Switching the orchestrator

A run goes on when its orchestrator hits its limit: another agent takes over
the lead (issue 1249). The orchestrator's tile has "Switch orchestrator", at a
limit or without one, and shows the switch by itself once the orchestrator
stopped at its plan limit.

- **Only you switch it.** Timber never does by itself. A crew's fallback for
  the orchestrator is offered first, with its model and effort.
- **Who is offered.** Every other saved agent that is installed, that its
  provider's rules allow as orchestrator, and that is not at its plan limit.
  Once an orchestrator's limit is used up, or cannot be read, a second account
  of its provider is never offered. "Continue with Codex" shows the command
  before the press, and the panel says whom it takes over from.
- **What the new one gets.** The usual starting prompt, then the run: the
  goal, the plan's workers and tasks with each state, pull request, checks,
  last report and last answer, the questions with no answer, what you decided
  that the old one never read, and what waits for your press. Not the old
  conversation. `timber crew status --json` has each brief. "Copy handover"
  keeps what was sent.
- **The old one is closed first**, and only it: no worker is stopped. One in
  the middle of a turn is closed too, and the panel says so before the press.
  A closed session's commands go with its crew folder, and a command of any
  session but the running orchestrator is refused, so only one agent leads.
  An agent you started yourself in the primary checkout, with no orchestrator
  mark, is never closed.
- **Nothing is lost or done twice.** Results and questions not read by
  `timber crew wait` stay, and go to the new one there, once. A question the
  old one asked you with `timber crew ask` is named in the new one's prompt.
- **What you approved stays approved**, and allows the new one no more: the
  plan keeps each task's agent, model and brief, and what is outside it still
  waits for you. A proposed plan stays on the card; the new one is told to
  propose it again, so your decision reaches it.
- **A closed orchestrator** can be taken over from too, while there is a plan,
  a task outside it, or a worker it handed out. One that sleeps is woken or
  closed first.
- **A switch that did not finish**, as when the app closed or the start
  failed, is said under the tile with "Continue with" and "Dismiss". It never
  starts by itself.
- **Phones** have no switch.

### Failing checks

When a worker's pull request has a failing check, the app can send it back to
that worker (issue 1246), so you do not copy logs.

- **What is sent** is a follow-up that starts "A check failed on your pull
  request" with the check's name and link and the end of its log, for up to
  three checks. It names up to ten. What looks like a secret is hidden, but
  only known shapes are, and the log is the check's own output.
- **By itself** in an approved plan, to the agent the plan names, or the one
  that took the worker over at a limit, once for each commit. The app first
  waits for the other checks of the commit, for up to half an hour. A message
  still waiting goes to whoever that is when it can go.
- **At a plan limit** a message waits behind "Wait for the reset", as typing
  it would end that wait. With no wait chosen it may be typed into the stopped
  agent. After a switch the new agent is sent the check again, which counts as
  another try.
- **Otherwise the card has "Send failing checks"**: outside a plan, while the
  orchestrator is paused, for an agent with automatic follow-ups off, and for
  a check that fails after the others were sent. Its tooltip names the Timber
  command it runs.
- **Three tries** for each pull request. The card says how many are left.
  When a new commit still fails after the third, the card says so and a
  notification tells you once.
- **A check that passes on its own** takes a waiting message back, as does a
  new commit. One whose text may already be in the terminal stays.
- **A waiting message** can be edited, held, and removed like any follow-up.
  Once edited it is yours, and a passing check no longer takes it back. A
  removed one is not sent again by itself.
- **With background fetching off** the app reads nothing by itself, so a
  message that could not go at your press goes after you press Fetch now, or
  Send.
- **On the phone** this is not shown.

### The review loop

When a worker of an approved plan opens its pull request, a reviewer reads its
changes and sends it back until they pass or the rounds run out (issue 1245).

- **A round** is one review. A limit of 3 is three reviews and two passes of
  fixes. Settings, Orchestration, "Review loop", "Review rounds" sets it: Off,
  or 1 to 5, and 3 at first.
- **Who reviews** is the crew's reviewer, or the default agent, taken when the
  plan is proposed. The plan card, on the desktop and on a phone, says who,
  how often, with which command, and how the review is published, so approving
  the plan covers it. One the app cannot start by itself is said there too.
  A plan approved before the loop has no reviewer and is not reviewed.
- **Publishing** follows "Publish agent reviews without asking". Off, which it
  is at first, the reviewer asks in its terminal before it publishes, so each
  round waits for you there. On, the rounds run by themselves. The reviewer is
  told to change no file, commit, push, or merge.
- **On the card**: "Review round 1 of 3: reviewing.", then "sent back to the
  worker.", "passed. Nothing was merged.", or "stopped.". While a round cannot
  start it says why: the worker's turn, its question, a follow-up that waits,
  the reviewer's plan limit, no free place, or a paused orchestrator.
- **Sent back.** The blocking and issue points, and every point where the
  verdict asks for changes and has only smaller ones, go to the worker as a
  follow-up from the review. Points someone chose to leave are not sent. The
  next round starts once the worker has ended its turn with a new commit.
- **Needs you.** A reviewer that asks, reports an error, or ends a turn with
  no published review keeps running and holds one of the workers at once. Its
  card offers "Open reviewer" and "Take over".
- **Stopped** says what is still open. At the limit, with no new commit, or
  with the message removed, it offers "Stronger model", "Another round", and
  "Take over". "Stronger model" picks an agent, model, and effort, shows the
  command, and continues in the same worktree with the open points, as a
  switch at a plan limit does. "Another round" sends the open points back and
  reviews once more. A verdict with nothing to fix that does not pass is shown
  as it is. A reviewer that could not start offers "Try again".
- **Take over** closes the reviewer, removes a message of the loop that was
  not typed yet, and reviews that worker no more.
- **A pass merges nothing** by itself; see Merge when ready for a plan you
  ticked. A branch with commits newer than the review says
  so. A merged or closed pull request ends the loop.
- **Limits.** Only workers handed out from an approved plan are reviewed, and
  only while the app runs. The orchestrator's follow-ups and failing checks
  wait while a review runs. A race's attempts are not reviewed; the one you
  pick is, from then on. A phone shows who will review a plan, not the loop's card.
- **Turned off, or the plan cleared**, a reviewer is closed. Turned off, the
  round starts again once the loop is back on. A worker no longer in the
  approved plan loses its loop.

### Merge when ready

The app merges an approved plan's pull requests once they are ready (issue
1554).

- **The tick** "Merge when ready" is on the plan card, off at first, on the
  desktop and on a phone. Ticked before Approve, the approval covers it. On
  the approved plan it turns merging off or on at any time. The words beside
  it say what it does and that no agent can turn it on. A plan proposed again
  starts with it off.
- **A worker's card** says where its pull request stands: "Merges when
  ready", with why it does not yet, "Next to merge", "Rebasing", "Merging",
  "Merged", or "Waits for you:" and the reason. The command that runs is
  shown before it runs. "Do not merge this one" keeps that pull request back.
- **Which ones.** Ready ones of tasks the plan handed out, one at a time,
  the longest ready first. A task outside the plan and a race nothing was
  picked from wait for you, as does anything GitHub or branch protection
  holds back. The app never passes branch protection.
- **A branch behind** the default branch is rebased with `timber rebase`,
  pushed with a lease, and merged once its checks passed again. Conflicts go
  to the worker, 3 tries at most.
- **Adding a running worker** to a plan that merges says that its pull
  request merges when ready, with "Do not merge this one" to tick first.
- **Review.** With the review loop on, commits the reviewer has not seen wait
  for you. Settings, Orchestration, Review loop, "Merge commits the reviewer
  has not seen" lets passing checks alone merge them.
- **Told to you.** A crew notice comes when a pull request waits for you.
  `timber crew status` shows a merged pull request as `merged`, so the
  orchestrator starts what depended on it.
- **Landing.** While a landing runs or waits for approval, and while its pull
  request is open, the cards say so and nothing is merged.
- **Not on Bitbucket**, where the card says why instead of the tick.

### Plan limits kept

Above the provider rules, a group "Plan limits" (issue 1230) has two lists,
"Keep back of each plan" and "Keep back more for the orchestrator", each
"Nothing", 5%, 10%, 15%, 20%, or 30%, and 10% at first. The second is added
to the first: 10% and 10% hold a worker on the orchestrator's plan under 20%
left. They save with the section.

### Provider rules

Settings, Orchestration has a third group, "Provider rules": what Timber may
do by itself with each agent, and why (issue 1227). The rules themselves are
in [the architecture](architecture.md#provider-rules).

- **The group** says "What Timber may do by itself with each agent, as it
  orchestrates work and as your bots start agents." Under "What these rules
  cover", closed at first: opening an agent yourself works whatever its rule
  says, and picking it in Dispatch does too, unless the rule says not from
  Dispatch, except that one signed in as never by itself, or not offered, can
  hold no role of a crew, the orchestrator's included; Timber does not change
  an agent's program, and never reads, stores or passes on a sign-in; and an
  agent not listed is by hand only.
- **A card for each agent the app knows**, in the registry's order: its mark
  and name, then the switch "Automatic follow-ups for Claude Code". Below the
  line, the rule in a few words, why, and the provider's page, a link, with
  the date it was read ("not read, tried 2026-12-26" for one that could not
  be).
- **The rule** reads "May start and follow up by itself, inside a plan you
  approve", "May start by itself inside a plan you approve. No automatic
  follow-ups." with the switch off, "By hand only", "By hand only, not from
  Dispatch" (Cursor, issue 1232), or "Never by itself with this sign-in". It
  says "May": the card says what Timber is allowed, not that something does
  it now.
- **The switch** is on by default where Timber may start the agent, and off
  and disabled where it may not. It stops follow-ups only, never a start.
- **OpenCode** asks "How OpenCode signs in", a list that begins at "Not
  said", with "With more than one, pick the strictest one you use." Its rule,
  its link and its switch follow what is chosen before Save.
- Both save with the section's Save, and the Settings search finds the group,
  each switch, and the sign-in list.

### Crews

A crew says which saved agent leads, which one builds, and which one reviews,
each with a model and effort level (issue 1231). Settings, Orchestration has
a "Crews" group between "Plan limits" and "Provider rules".

- **A card for each crew**: its name, then "Orchestrator", "Implementer", and
  "Reviewer", each with an Agent list, and for an agent that takes them a
  Model field and an Effort list. The list begins at "Default agent", which
  names none. "Delete" removes the card, and "Add crew" adds one. A crew needs
  a name no other crew has, or Save is off. There can be 20.
- **An agent that can hold no role** stays in the lists, marked "(not
  allowed)" and off, and a line above the cards says why in its provider's
  words. One by hand can hold a role: a person starts it.
- **A role whose agent was deleted** keeps the name, marked "(not saved)", and
  says that the default agent is used.
- **The reviewer** says "Reviews the pull request of each task of an approved
  plan. With none, the default agent does." (issue 1245)
- **If it hits its limit** (issue 1247): under a role that names an agent, the
  agent that takes over, or "Ask me". Agents of the same provider are marked
  "(same provider)" and off. The orchestrator is not switched yet.
- **Rules by label** (issue 1240), under a card's roles: "Dispatch builds an
  issue with the agent of the first rule whose label it has, in place of the
  implementer." Each rule has a Label field, an Agent list that begins at
  "Pick an agent", the Model and Effort fields of a role, "Move up", "Move
  down", and "Remove". "Add rule" adds one at the end. A rule needs a label
  and an agent, or Save is off. One whose label an earlier rule has says that
  it is never used. A crew holds 20. A label is the text the repository's
  tracker lists, in any case.
- **With a crew**, "Default crew" picks one or "No crew", and "Crew by
  repository" gives each repository "Use the default", or a crew. A repository
  removed from the app is forgotten, and a deleted crew leaves what used it on
  the default, or on no crew.
- **Renaming an agent** in Settings, Agents renames it in every role.
- **What a change reaches.** Only what starts after Save. A worker that runs,
  and an issue already queued, keep their agent, model, and effort.

### Dispatch

"Dispatch…" on the Orchestration board starts an agent on each of several
issues with one press (issue 1091).

- **The dialog**, "Dispatch in timber", says "Each issue gets its own
  worktree and one agent, which runs the workflow you choose. A quick fix
  needs no issue: its agent is sent what you type." It lists the
  tracker's open issues under "Open issues, 6", and says when the tracker has more
  than are listed. With two or more trackers set up, a Tracker field
  chooses one. While there is no list, it shows the issues board's words for
  why, and Refresh.
- **Crew** (issue 1237), over the list, shows once a crew is saved: "No crew"
  and every crew, starting on the repository's own. The pick is for this
  Dispatch alone and changes no setting. "For this Dispatch. Crews are made and
  changed in Settings, Orchestration." Rows and typed tasks not changed follow
  it, with its label rules, and drop the model and effort touched on the last
  crew's agent; one whose agent was picked keeps its own.
- **With a crew's implementer** (see [Crews](#crews)), each row starts on it,
  with its model and effort, in place of a workflow's own agent too, keeping
  the workflow's prompt. The row's Agent can be changed for one issue,
  "The workflow's agent" included. An implementer that is barred or not found
  takes no other agent's place: the row says why, until another is picked. One
  no longer saved counts as none set, and the row says so. A model or effort
  its command cannot take, since the command sets its own, is left out, and
  the row says that.
  A quick fix starts on it the same way. It has no labels, so no label
  rule applies.
- **With a crew's label rules** (issue 1240), an issue starts on the agent,
  model, and effort of the first rule whose label it has, as it would on the
  implementer, and the row says "Label "area: phone" chose Codex." With no
  match it starts on the implementer. A rule whose agent is deleted, barred,
  not found, or cannot start says why and what is used instead: the
  implementer, else what starts with no crew. No later rule takes its place.
  Unlike the implementer, such a rule blocks nothing. An agent picked for one
  issue wins, the note goes, and the rule stays as it is. Labels that could
  not be read match no rule, and the row says that. Like the crew's other
  notes, these show on a ticked row.
- **A row** has a tick, the issue's key and title, a note, and its Workflow and
  Agent. A ticked one says "Starts now". Over the
  free places it says "Starts when a place is free", and a blocked one "Waits
  for #51 and #52", "Labeled blocked", or that what blocks it could not be
  read. Issues start in the order they were ticked. One not ticked says "Left
  out", or what blocks it, and its two fields are dimmed and off. Workflow begins as None, as in Start
  work, and there is no column without workflows. Agent begins as the
  default agent; a workflow that sets its own shows "The workflow's agent",
  and another can be picked in its place, which then gets the workflow's
  prompt. A ticked row with no agent to start says why, in the words used
  elsewhere, and Dispatch is off until one is picked.
- **Start from** (issue 1241), under a ticked row with one open blocker that
  has a branch: a list with "Wait for #12", chosen at first, and the branch,
  marked "(not published yet)" while it is only here. With the branch chosen
  the row waits for that blocker no more, the footer has `--base` with it and
  the `git config` line that tells `gh` where the pull request goes, and a
  queued line says "from GH-12".
- **Tasks** (issue 1233), under the issues. "Add a task" adds one: "What do
  you want done?", a box of three lines, then "No issue", which is chosen at
  first, or "Create an issue first", and "Remove task". The tasks are there
  whether or not the tracker's issues could be read, or one is set up.
  Typed text keeps a click outside from closing the dialog.
- **No issue**, a quick fix, has Branch, and Agent with its model and effort.
  The branch is suggested from the first words ("fix-the-typo") and follows
  the text until it is typed over. A name that is not a branch name, that
  Timber would read as an issue ("12", "ENG-42"), that a worktree or a queued
  quick fix has, or that another task has, is refused under the task. It runs
  no workflow. The task says "Starts now" or "Starts when a place is free":
  quick fixes start after the ticked issues, and a line over the tasks says
  so.
- **Create an issue first** has "Issue title", suggested from the first line,
  the `timber` command that makes the issue, and "Create issue". Nothing is
  made before that button: Enter in the title does nothing. While it runs,
  the task's fields are off. Once made, the task is gone, and the issue is in
  the list above, ticked, with the usual Workflow and Agent. A failure shows
  Timber's words under the task, and nothing is tried again by itself. Until
  each such task is created or removed, Dispatch is off.
- **Model and effort** (issue 1226) sit under the Agent of a ticked row whose
  agent takes them, in the same column, headed "Agent and model". Model is the
  arena dialog's field, empty with "Default model": type, or pick from
  Timber's list for that agent. Where Timber lists none, any name can be
  typed. Effort is a list that begins with "Default effort" and holds the
  model's levels, or else the agent's. A model listed once for each level
  shows once, and its level is picked in Effort. A command that already names
  one says "Model fixed by the command: opus" in place of the field. Leaving
  both as they are starts the agent as before. The command under the list
  shows what was chosen. Another model typed or picked begins at its own
  level. The fields belong to the agent's program: they show empty for another
  program, and two saved agents of one program share them.
- **Cursor is not offered** (issue 1232). A saved agent whose provider rule
  keeps it out of Dispatch is not in the Agent list, and one line under the
  issues says why: "Dispatch does not start Cursor." and its provider's
  reason. A row that would start one anyway, the repository's default agent or
  a workflow's own command, says why and "Pick another agent.", and no other
  agent takes its place by itself. A default agent stays shown in its row's
  list, off.
- **What cannot be ticked** says why in its note: "Has a worktree", "Being
  dispatched", "Queued", or "Assigned to jo-park". Start work on the issues board still offers an issue
  someone else has, and asks first.
- **Workers at once**, under the list, is 1 to 20, 3 at first, with "The rest
  wait their turn." and that the queue goes on only while the app is open.
  Dispatch saves it for the repository; Cancel changes nothing.
- **The commands.** The footer has the `timber new` line of each ticked issue
  and then of each quick fix, in the order they run. Under the list, once
  each, is what starts after them: setup, the agents, and a prompt, with the
  issues each is for, and each quick fix's brief with its agent.
- **The buttons** are Cancel, which starts nothing, and Dispatch, which counts
  ("Dispatch 3") and is off with none ticked.
- **After it**, the dialog closes and the board stays. Worktrees are made one
  after another, and each tile appears as its worktree does. An issue that
  fails never stops the rest: the board names it with Timber's reason, or a
  toast does while something else is on screen, and Dispatch offers it
  again. Dismiss beside it takes the line away. One whose worktree is there but whose setup or agent did not start
  says what to do in that worktree.
- **A quick fix that started nothing** keeps its brief on the board's line,
  with "Edit and dispatch again", which opens Dispatch with the task typed
  in as it was. Sent on another branch, the old line goes.
- **Queued** (issue 1092) is one line for each issue or quick fix that waits:
  its key or branch, its title, a note, the `timber new` it will run, "Start now", and
  "Remove". The note names its agent and workflow, "Codex, implement, when a
  place is free" (with what was chosen, "Codex (gpt-6.2-sol, high),
  implement"), or what it waits for, "Codex, implement. Waits for #51
  and #52". Start now starts it whatever the limit; meanwhile its line says
  "Starting in a new worktree, before #51 and #52" and its buttons are off.
  One that was closed or got a worktree some other way leaves the group, and
  the board says why over the groups.
- **A held issue** (issue 1232), queued for an agent Dispatch does not start,
  stays in the group. Its note gives the reason, Start now is off, and Remove
  works. Below it are "Pick an agent" and "Give it another agent", which keeps
  its place in the queue and drops a chosen model and effort. Picking in the
  list alone changes nothing. With no saved agent that can take it, the line
  says so.
- **An issue its plan holds** (issue 1230) stays in the group too. Its note
  gives the limit and when it resets, "Codex, implement. Codex's 5-hour limit
  has 6% left. Resets 3:45 PM.", and its button reads "Start anyway", on the
  desktop and on a phone. One whose limits cannot be read starts as any
  other, and its note ends "Plan limit unknown".

### Racing a task

Several agents can try the same hard task, and you keep the best (issue
1244). A ticked row of the Dispatch dialog, and a task of the orchestrator's
plan, has a "Race" box.

- **The agents.** With it ticked, the row lists two or more agents, each with
  its model and effort. "Add agent" adds one, up to what an arena takes. The
  same agent may be listed twice. An agent an arena cannot run is off in the
  list, and a line under the fields says why: its provider's rule, a command
  with its own arguments, path, or config folder, or a Timber that does not
  run it. A race runs no workflow.
- **The commands** are `timber arena new` and then the command that assigns
  the issue to you, which `arena new` cannot do.
- **It takes a place for each agent** of Workers at once. A race wider than
  the limit cannot be dispatched. A queued one that waits for places is not
  passed by the tasks behind it. Its queue line reads "Race of Claude Code
  and Codex, when a place is free".
- **The arena** is Timber's own, named by the issue, with its screens and
  safety rules. Each agent is sent the task, and told to open no pull
  request. An arena that is there already is never written over, and nothing
  is created for an issue someone else has.
- **The board** shows one card for the race, under Working or Needs you: each
  attempt with its agent, state, and questions, "Open" for each, and "Open
  arena". It needs you when one agent does, and once every agent stopped,
  when it reads "Pick a winner". An agent that waits at its prompt keeps its
  place until the pick or the end of its session. One whose agent reports no
  status counts as stopped only when its session ends.
- **You pick the winner** in the arena, with Keep, as in any arena. Nothing is
  removed before that. A pick made in a terminal or on a phone counts too.
  The kept attempt is then an ordinary worker.
- **In a plan,** the orchestrator is told once every agent stopped, with what
  each reported and its branch, and may recommend one (`timber crew send`
  with `recommend <label> <reason>`). The card shows it. It can send the
  racers nothing else, and their questions go to you alone. Once you pick,
  the rest of the plan goes on with the winner's branch.
- **On a phone** a plan's race is shown with its agents, models, and effort,
  and approved as it is; its agents are changed at the desktop. The phone's
  Dispatch screen starts a race too, and its board has the race's card (see
  [Phone](#phone)).

## Mass-merge

The Mass-merge screen (issues 1538 and 1558; the code calls it landing) merges
finished worktrees into one tested branch and opens one pull request after one
approval. How it works is in
[architecture](architecture.md#landing-finished-branches).

- **On at first.** Settings, Orchestration, has the group "Mass-merge": the
  switch "Show Mass-merge", "View the branches as" List or Cards, the colors,
  and each repository's check command, with a button that uses the command its
  files suggest. While it is on, each repository has a "Mass-merge" row under
  Issues, with a mark when its mass-merge is ready, stopped, or failed. One
  that becomes ready or fails while another screen shows also says so in a
  toast.
- **The header** has the name, List and Cards, the buttons, a sentence that
  says what happens, and a line under it. Planning, creating, combining,
  checking, or searching has Stop. Stopped has Continue, Again, and Forget;
  failed has Again and Forget. Forget says that the mass-merge worktree stays
  and that Done removes it.
- **Pick.** Finished worktrees with a checkbox, ticked at first when the pull
  request is open, its checks do not fail or run, and no changes are
  requested. Those that cannot be merged are listed below, each with why.
  Beside them: the planned order, the conflicts Git cannot merge by itself, the
  check command, and the Timber command that will run.
- **Run.** Each branch in order with its state, the steps with the commands
  they ran, and what the last failed check printed.
- **Review.** What was set aside and why, what was merged, and each conflict
  the merge decided: its rule, both sides, and the result, in the app's diff.
  In Cards the board takes the wider column, three tiles a row, so twenty
  branches show whole beside the conflicts at 1440 by 900.
- **Approve.** The pull request's title and description, which can be edited,
  the `timber pr` command as it will run, and one button that says how many
  branches it approves. With no check command there is no approval. When main or
  a branch moved, or Timber refuses, the reason shows and Again is offered.
- **List and Cards** show one state, and give a branch the same number and
  color. In Cards every branch is drawn once, as a tile in a solid color with
  its number, its name, its state in words, and a short detail: the file of a
  conflict, or the branch a reason names. In List each row has a 3 px bar on
  its left edge in the same color, and the row stays dark. A state with no fill
  has a plain line-colored bar. On Run a slim row of the seven steps is above
  the tiles, each with a mark and a short count, in place of the header's
  phases line. A narrow panel says only the current step in words. On Pick a
  tile is the checkbox of its branch.
- **Colors and marks.** Each state has its own mark, so none is told by color
  alone. Seven colors, the same in dark and light:

  | Color | Default | States |
  |---|---|---|
  | Good | #73c991 | ticked, merged, passes together |
  | Conflict solved | #45c9b0 | conflict solved |
  | Working | #6ea8fe | combining, testing |
  | Meets a conflict | #d7af00 | meets a conflict, approval that waits |
  | Fails or breaks the check | #eb4a4a | fails together, set aside: breaks the check |
  | Refused by the merge | #ff8162 | set aside: refused, or another reason |
  | Set aside with its base | #f5aaa0 | set aside with its base |

  Waiting is grey; left out, not ticked, and cannot be merged are outline only.
  Settings has a picker for each and one "Reset colors". A pick is saved at
  once (`landingColors`), and changes tiles, List bars, the legend, and the row
  of steps. The words on a tile turn dark or light to keep 4.5 to 1. Words
  beside a tile, on the panel, keep the theme's hue, or take the picked color,
  and have at least 4.5 to 1 too.
- **The legend and the line.** Under the tiles a legend counts only the states
  shown ("14 merged", "1 conflict solved"). The line sums up the mass-merge.
  While a tile is pointed at, focused, or chosen, it tells that branch, its
  state, and its reason.
- **Keyboard and names.** The tiles are one tab stop, and the arrow keys, Home,
  and End move among them. A long name is cut with an ellipsis on a tile, shows
  whole when pointed at and in the line under the tiles, and wraps in List.
- **Changes** of state are soft. With reduced motion there are none, and the
  working spinner stands still.
- **Scrolling.** The window never scrolls, and no panel scrolls inside another.
  Only a column scrolls: the steps, the output, and the command are as long as
  they are, and the newest step is kept in view unless the person scrolled
  away. In a narrow window the columns stack and scroll together. The
  description's field keeps its own scrolling.

## Workspace

- **Arena dashboard (Beta, issue 782).** An arena's header in the sidebar
  shows it in place of the selected worktree, as the issues board does; the
  selected worktree's sessions keep running behind it, and the title bar
  reads "<repository> / Arena <name>". Its header has "Arena <name>", the
  Beta tag, the sidebar's detail, a "Compare…" button that opens the
  Compare dialog as before, a summary of the attempts, the most urgent
  first ("1 needs you, 1 working, 2 not started"), and the read-only
  command that counts their changes, `timber arena pick <arena> --inspect
  --json`. Under it, one tile per attempt Timber lists, in Timber's order,
  wrapping at 300 pixels and up; only the tiles scroll, never the window.
  Each tile, the same part as the Orchestration board's, has:
  - the attempt's label, and what it runs ("codex, gpt-5, high effort",
    "manual");
  - its agent's status, from its newest agent session, in the sidebar's
    shape, color, and words (Working, Needs you: approval, Done, Stopped),
    "Running" for one that reports nothing, "Not started" with no agent
    session, and quiet once a Done was seen. An agent the person typed
    into a Terminal chip counts as its agent too. While an agent's chip
    sleeps there, as after a restart, and no agent session is open, the
    tile says "Asleep" and "Its agent is asleep. Open the attempt and
    Start brings it back in its conversation." (issue 791).
    A tile that needs you has an amber border;
  - a live, read-only view of that session's screen, at the session's own
    size, shrunk to the tile's width, with the rows down to its cursor in
    sight. It takes no keys and draws only while the tile is on screen.
    A click on it does what Open does;
  - how it differs from the arena's base, as Compare counts it ("2
    commits: 3 files, +84 -12", then uncommitted and untracked). Until the
    count is read, or when it cannot be, the uncommitted files the list
    has ("2 modified, 1 untracked"). The count is read when the dashboard
    opens, when Compare closes, and a moment after an attempt's files or
    commits change;
  - "Open", which selects the attempt and shows its Workspace tab with
    that session chosen and taking the keyboard, and "Start agent" where
    Compare offers it: for a tool Timber names, while nothing runs in the
    attempt and no agent's chip sleeps there. Start agent starts it with Timber's command and the dashboard
    stays, so it can be watched there. For a tool Timber lists as ending
    after its task (`interactive: false`, such as Amp), Start agent asks
    first on the tile, as Compare does (issue 940): in place of Start
    agent, "Amp runs the task again, for one turn, on this attempt's
    current work. Start it?", the exact `timber __app-arena launch <arena>
    --attempt <label>`, "Cancel", which has the keyboard so Enter never
    starts it, and "Start Amp". Cancel starts nothing and gives the
    keyboard back to Start agent. The dashboard reads Timber's tools once
    as it opens; until they are read Start agent cannot be clicked, and
    when they could not be read it starts at once, as for any other tool.
    The question goes away by itself when a session opens in the attempt
    meanwhile.
  A manual attempt says "A manual attempt has no agent. Open it to work in
  it yourself." and offers only Open. An attempt whose worktree Git no
  longer has as Timber made it keeps its tile, dimmed, with why ("Worktree
  missing", "Something else is at its folder", or "Removed; its work is
  saved under <ref>" after a pick) and the path Timber made it at, and
  offers nothing. Choosing a worktree, a session, a worktree's tab, or the
  issues board puts the dashboard away. A pick from the dashboard whose
  winner took the arena's name leaves the arena no header, so the winner
  is selected and shows. Sessions watched in tiles still count as unseen
  until their worktree shows, as for any session off screen.
- Two tabs, Workspace (panes) and Pull request. The changed files are in
  the side panel's Changes view, so the agent stays in sight while they
  are read.
- File and diff tabs (issue 746). A file opens, and a changed file's diff
  opens, as a tab of the Workspace panes, beside the sessions' chips, in
  the pane that last had the keyboard. They drag, split, reorder, pin, and
  close as sessions' chips do (see Tab groups), and the top row never
  holds them.
  - A single click on a file in Files, on a changed file in Changes, on a
    link in a terminal, or a pick in quick open or search in files, opens
    a preview tab: its name is in italics, and the next file opened that
    way takes its place, in the same tab. A preview with unsaved edits, or
    one saving, is never replaced.
  - Settings, Editor, "Opening a file" (issue 910) changes that for a
    single click: "Replace the preview tab" (the default, and everything
    above) or "Always open a new tab", which gives each file opened by a
    single click, a pick in quick open or search in files, a link in a
    terminal, a changed file's diff in Changes, or a commit's file in the
    commit graph, a kept tab of its own,
    so several files stay open. A double click keeps the tab either way.
    It is saved at once and applies to the next file opened, with no
    restart. Tabs already open stay as they are, except that a preview
    that is opened again becomes a kept tab. Next file and Previous file
    still move on in the tab they are in, a diff tab's and a file tab's.
  - A preview becomes a kept tab, whose name is upright, by a double click
    on its file in Files or Changes, a double click on the tab itself,
    typing in it, or dragging it to another pane. A double click opens a
    kept tab straight away.
  - A worktree holds any number of kept file and diff tabs. Opening a file
    or diff that is open already shows its tab, with its unsaved edits.
  - A file tab has the file's icon before its name and a diff tab a small
    "diff" mark; a long name ends in an ellipsis inside the chip, and
    hovering gives the full path. While the file has unsaved edits, the
    tab has a dot after the name, its tooltip ends in "(unsaved)", and
    assistive technology hears the same word after the name. Saving or
    discarding the edits, or undoing them all, takes it away.
  - Closing a file tab with unsaved edits asks Save, Discard, or Keep
    editing. A closed tab that showed gives way to the tab of its pane
    used before it, as a closed session does; the last tab of a pane gives
    way to a file or diff tab another pane shows. Pinning a preview keeps
    it. Showing a file or diff tab gives the keyboard to its text.
  - Alt+1 to Alt+9, Ctrl+Tab, Ctrl+Shift+[ and ], and the pane keys work
    on them as on sessions. Their menu has the tab entries without Rename.
  - Each worktree has its own; another worktree shows none of them, and
    coming back shows the one that showed. Kept ones come back after a
    restart with the layout (issue 909); preview tabs do not.
  - One diff is read at a time. A second diff tab shown in another pane
    says another diff is read and offers "Show this diff". When the diff
    read goes out of sight, a diff tab still in sight is read by itself.
  - Closing a diff opened from the Review or Pull request tab no longer
    goes back to that tab: the Workspace tab stays, showing what its pane
    showed before.
- Find in a terminal (issue 1126), on until "Find text in a terminal" is
  turned off in Settings, Terminal. Find in the pane's menu, after Paste, or the
  key in a focused terminal opens a bar with the diff's find controls over the
  pane's top right corner, filled from the text selected in the terminal when
  that is on one line. The terminal keeps its size. Every match is marked in the
  theme's yellow, and the one stepped to stands out; one under the bar scrolls
  out from under it where there is room. Typing goes to the match printed last;
  Enter goes to the next one and Shift+Enter to the previous one, round at either
  end. On the alternate screen a line under the controls says "Only the rows
  shown are searched: this program keeps its own history." Escape or Close closes
  the bar and gives the keyboard back to the terminal. Showing another session in
  the pane closes it too. With the setting off the menu has no Find and the
  program gets the key.
- Copy on select (issue 415). Text selected with the mouse anywhere in
  the workspace center is copied when the button is released, as Claude
  Code and Codex do: a terminal or agent session, a diff tab, the Pull
  request tab, and the Review tab, and, only while "Copy text when it is
  selected in file tabs" is on too (issue 997, off by default), a file tab
  (Edit, and a Markdown file's Rendered and Source). A drag copies once,
  on release, never while it is held; a double click copies the word and a triple click the line.
  Only a selection the press itself made counts: a click that leaves an
  older selection where it was copies nothing, so it never writes over
  something copied since. A selection made by search, by the editor's
  search bar and its buttons, or by code copies nothing, and so does one
  that is empty or only white space, one in a text field, and one that
  ends outside the center. The sidebar, the side panel, the title bar,
  dialogs, and the palette never copy on select. While a program in a
  terminal takes the mouse, the app writes nothing: Claude Code, Codex,
  and OpenCode in full screen copy by themselves, and the app never writes
  over what they copied. Under one that takes the mouse without copying,
  such as Copilot CLI, Shift+drag selects and copies. On
  macOS xterm forces a selection only with Option and an option the app
  leaves off, so nothing copies there while a program takes the mouse.
  Ctrl+Shift+C, Ctrl+C in the editor, and Cmd+C on macOS, still copy, and so
  does Ctrl+C in a terminal while Settings, Terminal says so (issue 901).
  File tabs have their own setting because there, with copying on,
  selecting a word in Edit and pasting over it pastes the word itself back;
  off, the paste replaces the word with what was copied before. The
  settings are Settings, Layout, Workspace, "Copy text when it is
  selected", on by default, and under it "Copy text when it is selected in
  file tabs", off by default and disabled while the first is off. Both
  take effect at once.
- A session's terminal draws only while it shows (issue 604), so agents
  working behind other chips cost the window no drawing. Shown again, it
  draws what was printed meanwhile in one go and keeps its scrollback and
  scroll position. After a long, busy time off screen it is drawn afresh
  from the last 512 KiB the app kept, in the modes its program set, such as
  bracketed paste or the full screen: older history is gone from it, and it
  opens at the bottom. Questions a program asked its terminal in that text, such as
  where the cursor is, go unanswered, so their answers never land at a
  prompt.
- When the terminal takes the keyboard. The shown session's terminal takes
  it when a worktree is chosen by any route but the arrows in the sidebar: a
  click, Enter, or Space on its row, its chip, the command palette (also for
  the worktree already shown), the issues board, or the jump to the next
  waiting session, and when the app starts a session. A click, Enter, or
  Space on a row shows the worktree's Workspace tab first, from any tab and
  also for the worktree already selected, so a Pull request or Review tab
  does not stay open. Its shown chip does not change: a file or diff that
  showed there still shows, and then no terminal takes the keyboard. The
  palette's worktree entries and the issues board keep the tab, and move the
  keyboard only when it is the Workspace tab. Every jump to an
  agent puts the keyboard in that agent's terminal, in its pane: the
  working agents menu, the next-waiting and next-working keys, the
  palette's agent and next entries, an agent's mark on a sidebar row, an
  arena tile, a desktop notification, and a sleeping chip woken by
  showing it, which also shows the Workspace tab. A jump made while a
  dialog or the palette holds the keyboard lands once it closes, not on
  what opened it. A click, Enter, or
  Space on the Workspace tab gives it to the shown session's terminal too,
  also when that tab already shows; with no session there it stays on the
  tab. With several panes, the focused pane's shown session takes it. Arrows
  in the sidebar keep the keyboard in the sidebar, arrows on the chips keep
  it on the chips, and the arrows, Home, and End in the tab row keep it on
  the tabs. When the window gets the focus back, by Alt+Tab or a click from
  another app, the keyboard goes back where it was while that still shows.
  Otherwise the shown file tab's editor takes it, or the shown
  session's terminal on the Workspace tab, also after a click that brought
  the window back and landed where nothing takes the keyboard. An open
  dialog or palette keeps it, and with no session or file showing it is not
  moved.
- The header's first line is the worktree's name, a quiet label after it
  ("Primary checkout" for the primary checkout, "Removing" while Timber
  removes the worktree), and one action bar at its end: "Open in editor",
  then More (three dots), whose menu holds "Rebase…", "Merge in <base>…"
  (issue 1629), the folder's
  entries (below), "Start workflow…", and "Done…", last. Rebase, Start
  workflow, and Done open their dialog,
  which shows each command before anything runs. A disabled entry
  says why under it, such as "The primary checkout is never removed."
- The row's menu (a right-click, Shift+F10, or the context menu key) also
  has "Rebase…" (issue 758), first among its actions: after Set up with
  Timber, when the row has it, and before Pull or Push and the folder's
  entries. It opens the same Rebase dialog as More, for the row's own
  worktree without selecting it, and the dialog shows the Timber command
  before it runs. It is off, saying why under it, when More's is: while
  Timber removes the worktree, and while its folder is missing.
- Directly below "Rebase…" in both menus, "Merge in <base>…" (issue 1629)
  names the saved base, such as "Merge in origin/main…", and reads "Merge in
  base…" without one. It is off whenever Rebase is, and, saying that a newer
  Timber is needed, with a Timber before 0.5.11. Where Pull takes Rebase's
  place, it stays. The palette lists it after Rebase, without the ellipsis.
  No button is always shown for it.
- Both of a worktree's menus have "Start workflow…" (issue 1415), which
  starts a named workflow on a worktree that is already there, the primary
  checkout too. It is off, saying why under it, while Timber removes the
  worktree and while its folder is missing. Its dialog, "Start <workflow> in
  <worktree>", has a Workflow field with the repository's workflows, a "Run
  setup scripts" box that starts ticked, the workflow's description, that
  scripts not safe to run twice may fail or change files, and each command
  before Start: `timber open --setup --workflow <name>` for the worktree,
  then the workflow's own agent or the default agent's command, under a note
  saying whether it waits for setup, as Timber's `wait_for_setup` says. A
  primary checkout has the box off and says setup scripts do not run there.
  The dialog says why it cannot start: nothing to start, or agents not yet
  looked for ("Look again" once the look failed). With no default agent,
  setup still runs and a note says why no agent starts. A list that cannot be
  read shows Timber's reason and Retry, and an empty one says so; neither has
  a command. Start opens the sessions as New worktree does, shows the
  Workspace tab, and closes the dialog.
- Both of a worktree's menus, the row's and More, have three entries for
  its folder (issue 336), after the row's Rebase and its Pull or Push and
  before Tag, Run setup, Start workflow, Snooze, and Done; in More after
  Rebase or Pull and before Start workflow and Done.
  None opens a dialog, since none runs Git or Timber:
  - "Copy path" puts the worktree's path on the clipboard and says so in a
    toast. It stays on while Timber removes the worktree.
  - "Show in Files" ("Show in Finder" on macOS, "Show in Explorer" on
    Windows) opens the folder in the system's file manager: `xdg-open`,
    `open`, or `explorer.exe` with the folder as one argument, never
    through a shell. A toast says why when it could not. Only the opener
    was tried, by hand on Linux (COSMIC Files), not from the app's window;
    macOS and Windows are not tried yet.
  - "Open terminal here" starts a shell in the worktree, as the palette's
    "Open terminal" does: it selects the worktree, shows the Workspace tab,
    and the new session takes the keyboard. It is the one entry of the
    row's menu that selects the row's worktree.
  Each is off while the folder is missing, saying why under it. Show and
  Open terminal here are off while Timber removes the worktree.
- On a primary checkout whose base is its own branch's upstream, the More
  menu, the row's menu, and the command palette offer Pull in place of
  Rebase, since a
  rebase there would be a `git pull --rebase` under another name that
  rewrites local commits. That is so when its saved base is its upstream,
  or when it has no saved base, its branch tracks the remote branch of the
  same name, and that is the remote's default branch as of the last fetch
  or the branch Timber's `base_branch` setting names. The default is the
  cached one (`refs/remotes/<remote>/HEAD`), or, where the repository has
  none, what the remote answered at the app's last fetch. When neither can
  be told, as before the first fetch after a start and when the remote
  could not be asked, Rebase stays; `main` and `master` are not guessed.
  Where Pull takes its place, the app offers no rebase there, onto any
  base; `timber rebase` in a terminal still can. The entry is the row's
  Pull, with the same
  commands, checks, dialog (or none, as the Pull setting says), and
  toasts, and it is offered also when the branch is not behind, is ahead,
  or has diverged: Pull fetches and only fast-forwards, so Git refuses
  what is not a fast-forward and nothing is rewritten. Its refusal for a
  diverged branch says to decide in a terminal, not to rebase. The menu
  reads "Pull…" when Pull asks first and "Pull" when it runs at once;
  typing "rebase" in the palette finds it. The row's menu has no Rebase
  there and lists Pull first, once, even when the row offers Pull of its
  own; it reads "Pull" as the row's Pull and Push do. Any other primary
  checkout's row menu offers Rebase. Enter, Space, or Down on More opens the menu
  on its first entry, Up on its last; the menu moves and closes as a row's
  menu does, and gives the keyboard back to More, as does a dialog opened
  from it when it closes. When Open in editor cannot open anything, why
  shows as one quiet line under the details. A terminal editor opens as a
  new session on the Workspace tab instead of a window of its own. In a
  narrow window the name shortens first.
- A worktree holds any number of sessions: agents such as codex and claude,
  terminals, and terminal editors. Each session has a chip that shows or
  hides its pane; a hidden
  session keeps running. Closing an agent pane stops the agent. An agent's
  chip shows its state as on the sidebar, with its message, such as "approve
  Write: src/a.ts", in the tooltip. Beside the shown agent's state, a button
  such as "4 tasks" opens the list of its tasks as a tree, each with its
  state, progress, title, and message.
- "Run a command" (issue 1472), a field in the fixed width font and Run, sits
  at the top of the "+" menu, above its entries, for a command typed there.
  Enter or Run starts it in a new terminal in the person's shell, so aliases
  work, closes the menu, and gives the terminal the keyboard. The session is
  named after the command, stays a shell once the command ends, and is not
  saved as a chop. The limits are the phone's: one line, no tab, no control
  character, at most 1000 characters; a command past them stays in the field
  with why under it (a single-line field itself takes the line breaks out of
  a paste). One that cannot start says why in the pane. The menu still opens
  with the keyboard on its first entry: Shift+Tab goes back to Run and the
  field, ArrowDown or Tab past Run returns to the entries, Escape closes the
  menu, and Shift+Tab from the field leaves it. Keys typed in the field move
  no entry and no chip. A worktree with no session yet has no "+" menu, so no
  field.
- The chips wrap onto more lines instead of scrolling sideways (issue 658),
  with "+" right after the last chip. Past three lines the chip area stays
  three lines tall and scrolls up and down inside itself, so the chips never
  take over the pane; the shown chip is scrolled into view however it was
  chosen: a click, the arrow keys (which keep reading order across lines),
  a shortcut, or the sidebar. The shown session's controls (shell, state,
  tasks, Sleep, Rename, and close) sit at the right of the first line, beside
  the chips' area, which takes what its chips need up to half the strip; when
  both do not fit on one line, the controls take a line of their own below
  the chips, where the shell and state shorten first. The "+" menu opens on
  the window from where "+" is, below it or above it when there is more room
  there, and inside the window's edges, so the scrolling chip area never cuts
  it off; it closes when something that holds "+" scrolls or the window
  changes size, and stays open while a terminal or the sidebar scrolls. The terminal gets the
  height left below the strip and fits itself again when the strip gains or
  loses a line, in the stacked layout of a narrow window too, where the page
  no longer scrolls to hold a terminal sized from its rows.
- Tab groups (issue 131). The Workspace tab shows a layout of panes, and
  each pane has its own tab strip of chips and its own shown session. One
  pane looks as it did before.
  - Clicking a tab shows it in its pane only and gives that pane the
    keyboard. A pinned tab has a pin mark and sits first in its strip.
  - Dragging a tab starts after 10 pixels; Esc cancels. Over a tab strip a
    bar shows where it lands, to reorder or to move it there. Over the
    outer fifth of a side of a pane, half the pane is marked "New split":
    the tab opens a new pane on that side. Over the middle of a pane, the
    pane is marked and the tab moves into it. A mark shows only where the
    drop changes something: the only tab of a pane cannot split its own
    pane. Anywhere else nothing is marked and a drop does nothing. A
    sleeping tab drags without waking.
  - A click on a sleeping tab starts it, also one put to sleep (issue 1221).
    Its tooltip and its pane show the command it runs, in mono. One that cannot
    start, or whose start failed, has "Start fresh" beside Start: the
    repository's default agent for an agent, off with the reason when there is
    none, and else a shell.
  - A pane closes when its last tab leaves, and the pane that lost its shown
    tab shows the one used most recently. Dividers drag, and a double click
    makes both sides equal.
  - Right click a tab: Split right, Split down, Close others (keeps pinned
    tabs), Close pane (with two or more panes), Rename, Pin tab or Unpin
    tab. Right click in a pane: Copy, Paste, Split right, Split down,
    Equalize pane sizes, Expand pane or Collapse pane. Right click on the
    rest of a strip, a sleeping tab included, opens no menu, never the
    webview's own; only the rename field keeps that one, for Copy and Paste.
  - Keys (Linux and Windows / macOS): Ctrl+Shift+D / Cmd+D a new terminal
    in a pane to the right; Alt+Shift+D / Cmd+Shift+D below; Ctrl+Shift+W
    merge this pane's tabs into the pane beside it; Alt+Shift+Arrow
    (Option on macOS) focus the pane that way when there is one, and
    when there is no pane in that direction the key is left alone, so on
    macOS Option+Shift+Left and Option+Shift+Right select by word in the
    terminal (issue 1379); when a pane is that way the chord still
    focuses it, including from a terminal; Ctrl+Alt+Shift+Arrow
    (Ctrl+Option+Shift) swap panes; Alt+Shift+= and Alt+Shift+- grow or
    shrink the pane; Alt+Shift+0 equalize; Ctrl+Shift+Enter expand or
    restore the pane; Ctrl+Shift+PageUp and PageDown move the tab; Alt+1 to
    Alt+9 (Ctrl+1 to Ctrl+9 on macOS) show that tab, 9 the last; Ctrl+Shift+[
    and ] previous or next tab; Ctrl+Tab the tab used before. They are
    listed in Settings, Shortcuts, which cannot be given to a custom
    shortcut.
  - The layout, the tab order, the pins, and an expanded pane are kept with
    the sessions across a restart (issue 840): each worktree's sessions come
    back in the panes they sat in, and a chip keeps its place when it wakes.
    A session that did not come back leaves its pane, and an empty pane
    closes. A worktree with no saved layout, or one that cannot be read,
    shows its sessions in one pane and says nothing of it. A removed
    worktree's layout goes with it.
  - Kept file and diff tabs come back too (issue 909), in their panes and
    places, with the same tab showing, also in a worktree with no session,
    up to the newest 50 of a worktree.
    A preview tab, whose name is in italics, does not come back, and
    unsaved edits are never kept: a file comes back as the disk has it. A
    file that is gone is left out, and a diff whose change is gone closes
    at the next read of the changes, with no message. An arena winner's
    file and diff tabs do not follow it to its new folder.
- Multiplexers (issue 131). Settings, Multiplexers lists a name and a
  command for each, with Zellij and tmux as presets; `{session}` in the
  command stands for a name made from the repository and branch, so each
  worktree attaches to its own multiplexer session. A multiplexer starts
  from the "+" menu (after the agents; "Set up multiplexers" opens the
  section), from the Start buttons of a worktree with no session, and from
  the New worktree dialog's "Agent or multiplexer" field. Its chip has its
  own mark. Closing it hangs up on the client only; the multiplexer's
  sessions keep running, and the close button says so. Its chip comes back
  after a restart and attaches again, its sleeping pane says "Zellij,
  attached to its session again", and the Quit dialog says that what runs
  in it keeps running (issue 1115). It is never put to sleep. The phone cannot
  start one and shows such a session as "Shell".
- When an agent's process ends by itself, such as after `/exit` in Claude
  Code, Ctrl+C twice, or Codex quitting, its chip does not go dead. The same
  session goes on as a shell in the worktree's folder, so the person can
  type at once: run the tests, look at `git diff`, or start the agent again.
  What the agent printed stays above, followed by a dim line saying it
  exited and that this is now a shell. A chip shows what runs in it now:
  it takes the shell's `>_` in place of the agent's mark, and a numbered
  terminal name such as "Terminal 2" (after the terminal name the naming in
  Settings gives, the first no other session of the worktree has), unless
  the person renamed it, which keeps the name. It has no "exit 0" mark while
  the shell runs, since nothing on the chip has exited; how the agent ended
  stays in the chip's tooltip and accessible name, which say "Claude ended.
  Exited with code 0. Now a shell", and in the dim line in the terminal.
  When the shell exits, the chip shows the shell's exit, as any terminal's
  does. Rows keep the agent's mark for a crashed agent, as before. A crash keeps its glyph on the chip, and its alert and row still name the agent. Bringing back the agent's icon and name when it
  starts again in the chip is left to Resume (#284). An agent that
  ended with exit code 0 leaves a plain terminal, counted on its row with
  the other running sessions. One that crashed (another code, or a signal)
  still raises its alert and keeps a crashed mark on its row while the
  shell runs. The session counts as a terminal for the running counts and
  the quit warning, and after a restart it comes back as a Terminal, with
  its name kept only if the person renamed it. Agents from a workflow and
  arena attempts follow the same rule, so unlike before they are now saved
  at quit and come back as terminals in their worktrees, and an attempt
  whose chip is a shell counts as still running in the Compare dialog. Closing the chip, removing the worktree, and quitting end it as
  before. A worktree's setup does the same (issue 885, below), and resolving
  a paused rebase still ends and stays. A shell that
  exits later stays exited. What the agent ended with (its name, exit,
  command, and conversation) is kept on the session, for offering Resume
  later.
- A Terminal chip also shows what the person typed into it (#512, Linux
  and Windows, issue 1592). While an agent of the registry, or the executable of an agent row
  in Settings, runs in its shell, the chip shows that agent's mark in place
  of `>_`, and its tooltip and accessible name say "running Claude Code".
  The name stays, whether numbered or renamed. When the agent exits, `>_`
  comes back. Status (working, needs you) shows only for an agent that
  reports it, as before; one that reports nothing keeps the plain dot.
  When the agent exits, or another program takes its place in front,
  what was reported doing (working, needs you, idle) ends, as at a new
  prompt, while done and error stay; so a turn never finished does not
  stay on the chip, carry over to the next agent, or stay in the working
  agents (issue 693). While it works it counts among the title bar's working
  agents.
- Quitting and opening the app again brings every worktree's running
  sessions back as chips in their places, with the same chip showing. A
  chip starts only when it is shown: the shown chip of the selected
  worktree starts at once, and any other starts when the person clicks it,
  steps to it, or selects its worktree. Agents go back to their
  conversations, multiplexers attach to their sessions, terminals start a
  fresh shell. An agent that ended and
  left a shell in its chip comes back as a terminal. An agent the person
  typed into a Terminal (`claude`, `codex`, or an agent row's own command
  such as a wrapper) comes back as that agent in the same conversation,
  from its row in Settings when one matches and has nothing after its
  executable, else by the name it was typed as, with only the words that
  go back to the conversation, never what else was typed. It must run in
  the chip's worktree. When its conversation cannot be found or told apart
  from another session's, the chip comes back as a shell, never as a fresh
  agent; at launch such a shell starts with a dim line, "Claude Code could
  not go back to its conversation, so this is a shell." This works on
  Linux and Windows; on macOS a typed agent's chip comes back as a fresh
  shell. Closing a chip that
  has not started forgets it, as closing a running one does. A chip that
  was never shown stays saved for the next launch.
- A chip that has not started shows its name (the saved name, else the
  agent's, else "Terminal"), the agent's mark or `>_`, a hollow dot, a quiet
  name, and a close button. It has no rename or chop menu, and the controls
  at the right of the strip are those of a running session only. Its pane
  says what will start: "Claude Code, back in its conversation", "Claude
  Code, in a new conversation", or "Terminal in" the folder, with Start.
  Start is disabled while a session starts there, while the worktree cannot
  start sessions, or while Timber removes the worktree. A start that failed
  says why in the pane, and Start tries again. A chip that has not started does not count as running, in a row's
  count or in the quit warning.
- The worktree's row shows a mark for each chip of an agent that has not
  started (issue 554), in the place of its chip, so after a restart the
  sidebar says which agents each worktree has before any chip is clicked.
  The mark is drawn "not started": no state color, a moon where the state's
  shape goes, a dotted outline in the quietest text color, and the agent's
  icon (or letters, for an agent that left Settings or has no icon)
  dimmed. Its tooltip and the row's description say "Claude Code: not
  started". A sleeping shell adds no mark, as a running shell with no
  status adds none. Showing the mark starts nothing; a click on it shows its
  chip and starts it, also one put to sleep (issue 1221). Once its chip starts, the
  mark turns into the running mark in the same place and the same size, so
  the row does not move. Closing the chip, or removing its worktree, takes
  the mark away. Past three marks, a not-started one is the first to go
  behind "+N". A chip put to sleep (issue 533) shows the same way. The
  command palette's entry for the worktree shows the same moon and words. Two chips of the same agent that were never
  named read the same name until they start, when the second is numbered.
- Dropping files from the file manager on a running session's terminal, or
  dragging a file or folder row from the Files panel onto it, pastes their
  absolute paths at the prompt, quoted for the shell when needed, separated
  by spaces, with a space after the last. It is a paste, so an agent does
  not submit it. While files are over a session, a dashed outline marks it.
  Dropped anywhere else, files do nothing: the window never opens them. On
  Linux the webview lets the page read only one path of a drop from the
  file manager, so a drop of several files pastes one of them.
- The header names the worktree's saved base beside its sync state and
  changes, in the same words as the row's tooltip, then how far the
  worktree is from it: "Base origin/main · 4 ahead, 1 behind". Its tooltip
  says the same in a sentence, or that the commits could not be counted, as
  when the base branch was deleted. A worktree level with its base shows the
  base alone.
- The header shows the worktree's pull request with the same words as its
  row. Its number, such as "#42", is a quiet underlined link, as the issue
  is, that opens it in the browser. When pull requests
  could not be read, the header has the same quiet word as the repository.
- The header shows the issue the worktree belongs to, after the base, as a
  quiet underlined link: "PROJ-123 · In Review", the key and the tracker's
  own status name, which opens the issue in the browser. The full title,
  status, and assignee are in its tooltip. An issue in progress is blue,
  always with its words. When the status could not be read, the link is the
  key from the saved link, with a quiet grey word beside it ("offline",
  "sign-in needed", "issue not found", "no access", "issue not read") and
  Timber's reason in the tooltip. Never a dialog, and never a prompt to sign
  in. Link metadata Timber cannot use is a warning, "Issue unknown", with no
  link. A worktree without a link, or a Timber that reports none, shows no
  issue.
- The header has one quiet item for the worktree's ports, such as "6
  ports", or "no ports". It opens a list grouped by source: Docker, each
  service of the worktree's Compose project with `host port -> container
  port`, and Sessions, each port a process in one of the worktree's
  sessions listens on, with the session's name. Each line has "Open in
  browser" and "Copy" for the port's address: `http://localhost:<port>`,
  or the repository's own template with the port filled in, such as
  `http://www.example.localhost:<port>` for a stack that answers only at a
  named host. Address... under the list opens a small dialog for the
  repository with one field: the saved template, or the default as
  placeholder text, and a live preview with a port from the list ("Port
  8080 opens http://www.example.localhost:8080."). A template without
  `{port}`, or that is not an http or https address once it is filled in,
  is refused with the reason under the field, and Save stays off. Saving
  an empty field clears it. Every port of every worktree in the repository
  uses it at once. It is kept on this machine only. A host port another
  worktree also claims says so in red with that worktree's name, "also
  feat/b", and only then does the sidebar row show a small "port clash"
  with the ports and names in its tooltip. The claim of a container in no
  worktree says so, by its folder's last part or its own name: "also
  old-folder (no worktree)" (issue 1619). No Docker, Docker stopped, or no
  permission to use it means no Docker group and a quiet reason in the
  item's tooltip, never a dialog.
- The Pull request tab shows the worktree's pull request: its title, state,
  number, and base, "Open in browser", then Review (the review decision in
  a word and a sentence, then each reviewer with where it stands,
  "team" or "bot" beside the name, and an Open link), Checks (a summary line, then each run with its
  status and an Open link when it has one), and Description, as plain text
  with its lines kept, never as markup. Hairlines part the sections.
  Failing checks and requested changes are red with their words, and so
  is a reviewer who asked for changes. With no reviewers, or some Timber's
  login could not read, a quiet line says so. Showing a pull request runs
  no command, and only opens links. Offline, sign-in needed, not on
  GitHub, or an answer that could not be read is said in its place with
  the reason, never as a dialog. It follows each new read.
- The phone has a Review tab of its own (issue 1520; see
  [phone](phone.md#issue-1520-the-review-tab)), after Pull request on the
  Worktree screen, with the desktop's words and rules. It differs where a
  phone has no hover and little width: parts below the findings and the
  questions fold, decisions are buttons in place of radios, a note or an
  answer has its own Save and is kept on the phone until then, and the
  command of a decision and of a sync is written under its control, without
  the `-- <worktree>` the screen already names. It has no Copy link. Copy and
  "Send to agent…" end the tab (issue 1521; see
  [phone](phone.md#issue-1521-sending-a-reviews-decisions-to-an-agent)).
- The Review tab (issue 662) shows a branch's review report, written by
  review agents through Timber and kept on the branch's review ref,
  `refs/timber/reviews/<branch>`, beside Pull request. It shows only for a
  worktree whose branch has a review, and only with a Timber that has
  `__app-review` (0.5.0 and later); without
  one, About says "Reviews: Not available". Chosen and then gone, the
  Workspace tab shows. Its text has one root size, with the rest in em.
  Settings, Layout, "Review text size" (issue 663) scales that root from
  80% to 150%, 100% by default, and the tab's buttons with it, so findings,
  questions, verification, and the score grow together. Nothing else in
  the window changes size. It applies on Save, at once and with no restart,
  and the zoom draws on top of it: 125% text at 150% zoom draws at 1.875
  times.
  - The lead: "Code review · issue <n> · round" with a picker of the
    rounds, the verdict's sentence, and a box with the verdict in a word
    and the score; then branch, commit, against, the diff's size, the
    pull request (an https link only), and who reviewed. "How the score
    was reached" folds out the deductions. In a review that says which
    finding a deduction is for (issue 1176), such a deduction is a link: it
    scrolls to its finding, puts the keyboard on it, and outlines it for 1.5
    seconds. One for no finding ends with "(not from a finding)".
  - The score bar (issue 1176): once the box with the score is scrolled out
    of view, a thin bar at the top of the tab keeps the verdict and the
    score, with Back to top. It lies over the report, so showing it moves
    nothing, and what the keyboard or a link scrolls to stops below it. A
    review without a score has no bar.
  - The sync bar says whether the remote has every decision made here: in
    step, with when it was fetched; not pushed yet, with Push decisions;
    or that the remote was not reached, with Timber's reason and Retry.
    Fetch, Push decisions, and Retry run `timber __app-review sync`, named
    in their tooltip before they run. A first look in a run reads the ref
    with no network and then syncs once when background fetching is on,
    and a fetch of the selected worktree's repository syncs it again,
    with or without a review, so a round published since shows. Opening
    the Review tab syncs it too (issue 896), each time it opens: a click
    on the tab, the new-round chip on a worktree's row, or another
    worktree selected while the Review tab shows, with background fetching
    on or off. The copy already read shows at once, and the tab updates
    when the sync ends, keeping the scroll position, an older round being
    read, and text being typed. A sync already running is used instead of
    another, and the tab opened within 30 seconds of a sync that succeeded
    does not sync again; Fetch always syncs when pressed. These run with
    no button, as a background fetch does: the sync bar shows that one
    runs, a failure such as being offline shows there with Retry and no
    toast, the local copy stays, and they push any decision the sync bar
    says is not pushed.
  - Findings: one raised card each, with a stripe by severity (red for
    blocking, amber for an issue, grey for a nit or a thought), the
    severity, the points it took off, `path:line`, the confidence and the
    agents, the title, the problem, and the fix. The points (issue 1176) are
    the total of the deductions that name the finding, such as `-15`; a
    click, or Enter or Space, shows and hides each one's points and reason
    on the card. A finding with none says "no points off". A review whose
    deductions name no finding, as every one from Timber 0.5.5 and older,
    shows nothing about points on its cards: none are guessed. The person's own decision is a row of choices:
    Fix when there is a fix, Leave, each alternative, and Other, which
    asks what to do instead. Clicking Other, or Space on it, puts the
    cursor at the end of its note (issue 1471); arrowing onto it leaves
    the keyboard on the choices, and Tab reaches the note. Each choice names its
    exact `timber __app-review decide --finding=<slug> --pick=<pick> --
    <worktree>` in its tooltip and under the row while it has the pointer
    or the keyboard. A decision shows at once, runs one at a time per
    worktree, and stays marked until Timber answers; a refused one says
    why with Retry. A decision saved but not pushed marks the sync bar.
    Everyone else's picks show as initials chips with their notes.
  - When the tab saves (issue 951): a pick other than Other is saved the
    moment it is picked. Other's note, the "What to do" note of a finding
    with no fix (which picks Other), and an open question's answer are
    saved when the person leaves the field for anywhere outside its row,
    with its Save button, or when the field goes away: another tab, another
    worktree, another round, or the quit question showing. Typing alone
    never runs Timber, and nor does looking at another app. Picking another
    choice drops a note not saved yet; Other left with no note runs
    nothing and shows the saved choice again; a note or answer Timber
    would refuse, such as one over 20,000 characters, stays with the
    reason. Text being typed stays while a sync or a save brings the
    review again; untouched, a field follows the saved text. While text is
    not saved, a decision is still being saved, or Timber did not save one,
    quitting asks, and the question says so: quitting then may lose the
    decision, and Keep editing lets it finish. With no session that would
    end and no file with unsaved edits, the app quits by itself once every
    decision is saved. A save that fails stays on its card with Retry, and
    keeps the quit question until it is saved. Restart now and restarting
    into an update are reached by leaving the field, which saves it, but
    do not yet wait for a decision still being saved.
  - `path:line` opens the diff against the base with that line marked and
    in view, as a review note's reference does; a file the branch's
    changes do not list is said on the card.
  - Open questions take the person's answer, saved as a note is (above). Then
    requirements, verification as a table, evidence screenshots (read only
    when unfolded), follow-ups, and what was checked and dismissed. The
    verification table's cells wrap only between words, State stays on one
    line, a command with no spaces longer than 24em wraps inside its
    column, and a table wider than its pane (a narrow pane, or a long word
    in Result) scrolls sideways in its own box.
  - An older round is read from the ref, read-only, and says so.
  - Coming back (issue 1175): another tab, a file, a diff, or another
    worktree and back shows the review where the person left off, with the
    sections they had open (the score, evidence, dismissed checks, the
    reasons for a finding's points) open
    again. Each worktree keeps its own place while the app runs, not across
    a restart. The place is the part of the report at the top of the view,
    so it holds when the panel's width or the review text size changes, and
    a sync or a saved decision that changes the report above does not move
    it. A new round, or another round picked, starts at the top with the
    sections closed, also when the new round comes while the tab shows.
  - The footer counts the findings to act on from the person's decisions,
    on the latest round whichever round shows; a decision Timber did not
    save is not counted or sent. Copy puts the message on the clipboard,
    and "Send to agent…" opens the review notes' dialog as "Send
    decisions": the same preview, agents, and paste, with the decisions
    instead of the notes, which stay as they were. A message longer than
    a paste takes is refused there, and Copy still works.
  - The person's own decisions are told by the login Timber names on a
    decision, kept per repository across runs. Every word of a review is
    other people's text, shown only as text; the message says so to the
    agent.
  - Copy link, in the footer (issue 676), copies
    `timber://review?remote=<remote URL>&branch=<branch>&round=<n>` for the
    round shown, with the URL of the remote Timber shares the review
    through, credentials, a query, and a `#` part taken out, and a toast shows the link. A remote
    that is a folder on this machine, or one the repository no longer has,
    says so instead.
  - A teammate opens the link with "Open review link…" in the command
    palette, on every platform, or, on macOS only, by clicking it: the
    app asks for the `timber` URL scheme, which Electrobun registers on
    macOS only (its documentation says only for an app in /Applications),
    and Linux and Windows have no click-to-open yet. Clicking a link has
    not been tried on macOS yet, with the app open or closed. Either way the "Open review link" dialog shows where the link leads
    before anything runs: the repository, the worktree's path, the round,
    and the `timber __app-review sync` that Open runs. Open selects the
    worktree, brings its row into sight, shows its Review tab at the
    link's round as soon as the local copy has it, and syncs it. A round
    the review lacks shows the latest and says so; a branch with no review
    yet says so and stays on the Workspace tab; a review that could not be
    read says why instead. Once the tab and the round show, later answers
    leave the person where they went.
  - The link's remote finds every listed repository with that remote under
    any remote name, ssh and https forms of one host and path counting as
    one (the host's case is ignored, and the path's on github.com,
    gitlab.com, and bitbucket.org, which ignore it). When the remote that
    matched is not the one Timber shares the worktree's reviews through,
    as in a fork's clone, opening says the review shown may not be the
    link's. Several worktrees
    on the branch, as with two clones, are each offered by repository,
    never one guessed. No listed repository names the remote. No worktree
    on the branch offers New worktree…, which opens the New worktree
    dialog on Existing branch with the branch filled in and its
    `timber open` command shown, as the branch is a teammate's that
    exists already (the issue said `timber new`, which would make a new
    branch); a branch not fetched yet is Timber's to refuse there. A text
    that is not a review link says why.
  - A link is someone else's text: only `timber://review` with `remote`,
    `branch`, and `round`, each once, is accepted, the remote a remote URL
    without credentials, a query, or a leading dash, the branch a name Git
    would take, neither with characters that change how text reads, such
    as right-to-left marks, and the round a whole number. Any other scheme, place, part, or `#` is refused. A link
    clicked while another dialog is open does not replace it: a toast says
    a link arrived, and "Open review link…" starts with it.
- An agent can write the form's text. Generate, with a spark, sits inside
  the Description box at its lower right and writes the title and the
  description; Stop takes its place, with a progress bar and who is writing
  under it. "Generate and create" is beside Publish and open. Text that was
  typed is never replaced without agreeing: what the agent wrote then waits
  in a panel with Replace mine and Keep mine, or Use it anyway and Discard
  it when the worktree changed meanwhile. A failure shows the agent's
  message. A disabled button gives its reason in the tooltip, which
  otherwise shows the exact command.
- "Create pull request", in the commit box, and "Generate and create" open
  one dialog: the agent writes, then "Open this pull request?" shows the
  title and description, editable, the files that are not committed, links,
  mentions, images, HTML, and closing words under "Check before you
  publish", and the `timber pr` command, with Cancel and Publish and open.
  Nothing is published before that. Under the text is the form's Reviewers
  field, the same list, chips, and quiet lines as the tab's: it edits the
  tab's form, so reviewers chosen in either show in both, each is its own
  `--reviewer` in the command shown and the one run, and they stay after
  Cancel. It shows only once the agent has written, and is disabled while
  the request runs. Who can review is read when the dialog opens, in the
  background as the tab's form does, so the dialog never waits; a failed
  read offers what the tab's field offers then, with a quiet line saying
  why. The list opens over the fields below, and the dialog scrolls to show
  it. Space or Enter on a marked entry checks it, and Enter with the list
  open or text typed only marks the first match; Escape with the list open
  only closes it. With the list closed and the box empty, Enter publishes,
  and Escape cancels. Reviewers Timber could not request
  show in the tab as they do for the form. Cancel leaves the form's title
  and description as they were.
- A worktree on a branch with no pull request yet gets a form in the tab,
  "Open a pull request": Title (the last commit's subject, else the
  branch; with a saved Jira or Linear link it starts with the issue's key,
  as `PROJ-123: subject`, unless it already does, and a GitHub link adds
  nothing, since Timber mentions that issue in the body), Description
  (with a saved link, a quiet line under it says what Timber adds, such as
  "Timber adds Refs ENG-42 unless the description already mentions it",
  or `Refs #102`, and `owner/repo#102` when the pull request opens in
  another repository, for GitHub; without a saved link there is no line,
  and the app never guesses from the branch name), Base (the saved base as Timber takes it, `origin/main`, or empty for
  Timber's own choice when the saved base is a local branch, a commit, or
  none),
  Reviewers (a multiselect list, issue 616: focusing or clicking the box
  opens everyone who can review, without typing: who Timber lists, read
  in the background when the form opens so the form never waits, then on
  GitHub the people and teams the repository's pull requests already list,
  each once, without bots, at most 100 with "N more. Type to narrow the
  list." after them. On GitHub that is collaborators, teams as `org/team`,
  and the pull requests' reviewers; on Bitbucket, workspace members, with
  the default reviewers first. Typing only narrows the list, by login,
  team, or display name. Each entry has a checkbox and a quiet "team",
  "code owner", or "default reviewer" beside the name, and two Bitbucket
  people of one display name show the end of each account ID. A click, or
  Space or Enter on the entry the arrows marked, checks or unchecks it,
  and the list stays open. Enter with the list open or text typed, and
  nothing marked, marks the first match, never submitting the form, which
  would publish the branch; Escape closes the list. The list opens over
  the fields below, and what holds the form scrolls to show it. The
  ones chosen show above the box as chips, in the order chosen: the login
  or team on GitHub, the display name on Bitbucket, with the end of the
  account ID when two share it. A chip's button, or Backspace in the empty
  box, takes it out. Only listed entries can be chosen: what is typed is
  never a reviewer. The command and the run pass each chosen one once, in
  order: the login or team, or the Bitbucket account ID. Nothing is ever
  checked for the person, default reviewers and code owners included.
  While Timber reads, the list says "Reading who can review." beside what
  it offers so far; with nobody to offer it says "Nobody to offer.", and
  with nobody matching, "Nobody listed matches that."
  Quiet lines under the field name the code owners GitHub asks anyway,
  which are not added, the lists Timber could not read whole and why, and,
  when Timber could not say who can review, why, with the field offering
  what it did before: the pull requests' reviewers on GitHub, nobody on
  Bitbucket. Since only listed entries can be chosen, a reviewer cannot be
  typed by hand then; Timber's own `timber pr --reviewer` still can), and
  an "Open as a draft" switch. A quiet line says
  Timber publishes the branch and opens the pull request, and the app never
  pushes on its own. The exact `timber pr` command shows above "Publish and
  open" and changes as the fields change. While Timber runs, the fields and
  the button are disabled and a progress bar shows; leaving the tab or the
  worktree keeps the run and what was typed, and never starts a second
  run. Each reviewer is its own `--reviewer` in the command. Created: a
  toast, "Pull request #12 opened", and the tab shows the
  pull request as soon as GitHub lists it, with its number and "Open in
  browser" until then. Already open: a quiet line above that pull request
  says so, until the pull requests are read again. A reviewer Timber could
  not request adds "1 reviewer could not be requested." to the toast, and
  a red line in the tab, "Review could not be requested from bob." with
  Timber's reason, under what says the pull request was opened or already
  open and above the pull request once it shows, so it never hides that
  the pull request was created. It stays, through later reads, until
  "Dismiss" or the next run, and shows even while GitHub does not list the
  pull request yet or the pull requests cannot be read. While Timber runs,
  no reviewer is offered. A new commit on the
  branch puts its subject in the title, and a link attached, changed, or
  removed makes the title again, unless one was typed. Refused or failed:
  Timber's reason stays in the form with the fields as typed, ready for a
  retry, with Timber's output in a details area that starts closed, and a line that says what happened to the
  branch: nothing was pushed (refused), the branch was published before
  the failure, or that it is unknown. A detached HEAD keeps the quiet
  placeholder.
- Above the pull request, in every state of the tab, an Issue section shows
  the linked issue: its title, the tracker with the key and status, the
  assignee or "Unassigned", and "Open in browser". When the status could not
  be read it shows the key, the quiet word, and Timber's reason. Text from
  the tracker is plain text, never markup.
- The side panel's Changes view holds, top to bottom (issue 757): in its
  header the worktree's name, Refresh, which turns while it reads, and ⋯
  with "Change base…" and "Discard all…" (Uncommitted only, every file that
  can be discarded, asked first as the group's Discard all is), then, after
  a line, the five sections at its foot, each with a check mark while it
  shows; under the
  header a full-width Uncommitted or Base switch, whose name "Compare with" is spoken but not shown, and a
  "Filter files" box; pinned under those, above the files, the commit box
  in Uncommitted or Commit… in Base (issue 908), with the side panel on
  either side of the window; in its body the compared
  base with "Change base…", the counts with the lines added and removed in
  all, and the changed files in their groups; and pinned at its foot five
  sections, Graph (the commit graph, below), Branches, Stashes, Remotes,
  and Review (see Review notes). Review's heading
  folds it to one line with its count, and "Send review…" sits on that
  line ("Send…" below 300 pixels); unfolded, its notes scroll within 168
  pixels with Discard and Copy review under them. The footer takes at most
  45% of the panel, and less where the files would have under 160 pixels.
  Each open section scrolls its own rows, and the open ones share the
  footer's room evenly, none taking more than it needs, so one never pushes
  another's heading out of sight; from 800 pixels of window a Review with
  notes keeps room for one. In a window 690 pixels tall or less the headings
  do not all fit: an open section keeps about two rows, and
  the footer scrolls to the sections that do not fit. There the footer gives
  way first, then the files, and the commit box last, which stays in sight:
  the files keep 130 pixels, a first file, until the footer is at 66, and 72
  at the least. Only when the window is too short for those does the commit
  box scroll inside its place, so nothing runs under anything else. Below
  280 pixels a row's folder goes, and stays in its tooltip. Shown by its key
  or the palette,
  the view gives the keyboard to the selected file. With no worktree
  selected it says to pick one, and a failed read is a red note with the
  reason and Retry. Create pull request stays at the top of the commit box. A
  click or Enter on a file opens its diff in a preview diff tab of the
  Workspace panes (see File and diff tabs), named after the file with a
  small "diff" before the name; a double click opens a kept one. The
  file's row stays marked while its diff is open. Up, Down, Home, and End
  move through the files without opening them. Another file opened with
  one click replaces the preview, unless Settings' Opening a file keeps
  each file in a tab of its own. Closing it, from its close button or the
  Close at the end of its title line, shows what its pane showed before. A
  diff tab closes by itself when its file is no longer changed, unless it
  holds unsaved edits, and when "Compare with" switches, since the other
  comparison lists other files.
  Each worktree keeps its own diff tabs. A
  layout saved before the Changes view moved here reads as it was.
- **Each of the five sections can be hidden** (issues 1110 and 1215), by
  itself and for every worktree. All five show by default. Choosing one in the
  ⋯ menu hides it, heading included, or shows it, and the menu stays open
  with the keyboard on that entry, so several can be changed in one go;
  Escape, ⋯, or a press outside closes it. A right-click on any of the headings, or Shift+F10
  or the Menu key in it, opens the same list alone; the keyboard goes back to
  the heading, or to ⋯ when that heading went. The menus are the only place
  to choose: Settings has no switch for them. The files take the room: hiding
  Review leaves an open graph as tall as it was, and with nothing left the
  footer goes. A hidden or folded section reads nothing; a branch clicked in
  Branches shows a hidden Graph again. Hiding Review deletes no notes: while
  there are some, its entry in the list says how many, and the diff tab's
  Review button shows the section again.
- **The sections go in the person's own order** (issue 1216), one order for
  every worktree, kept after a restart. Drag a section by its heading, open
  or folded: a press becomes a drag after a few pixels, the section fades, a
  line shows where it will land, and Escape puts the drag away. A click still
  folds or opens it, and a drag never does. A heading's own controls, such as
  the graph's switch and Send review…, start no drag. In a short window,
  where the footer scrolls, it scrolls while the pointer is near its top or
  bottom. The menu a right-click or Shift+F10 opens on a heading starts with
  "Move up" and "Move down", each only where there is a place to go; the
  keyboard stays on the heading that moved, and a screen reader hears "Graph
  moved, 2 of 5". Both menus list the sections in that order, and the ⋯ menu
  ends with "Reset order", dimmed while the order is the default: Graph,
  Branches, Stashes, Remotes, Review. A hidden section keeps its
  place, and one added in a later version goes at the end. The files and the
  commit box stay where they are. Settings has no field for it.
- The commit graph sits in the Changes view's footer, at the top until the
  person moves it (issue 836), under a "Graph" heading that folds it to one line, slimmer than
  Review's (28 pixels). Folded, it reads nothing. On that line a small
  switch, "This branch" or "All", picks what it reads, and each worktree
  keeps its own choice while the window is open. Each commit is one row of
  24 pixels: its lanes, its badges, its subject, then the author's first
  name and how long ago ("Ada · 3h"). The lanes are drawn from the
  commits' parents, at most 8 wide: a dot per commit, hollow for a merge,
  and a line to each parent. A lane is blue (the theme's ahead color) for
  the worktree's own commits from HEAD, amber (behind) for the upstream's
  commits HEAD does not have yet, a branch another worktree has checked out
  in that worktree's tag color, and grey for the base, other branches, and
  merged-in lines. Badges, in order: HEAD when detached, each branch (the
  worktree's own outlined blue), that branch's pull request ("#42"), remote
  branches, tags, and the other worktrees whose HEAD is on that commit, each
  in its tag color, so a glance shows where every worktree stands. A screen
  reader hears a row's subject, the author and time, the badges, and
  "merge". Each choice of the switch has a tooltip: This branch, "Every
  commit the current branch contains."; All, "Also the commits of every
  other local branch, remote branch, tag, and worktree." It reads 50 commits
  at a time, the next 50 as the
  rows scroll near their end ("Reading more commits" while it reads), and
  stops at 1,000 with a note that older history is in a terminal (`git
  log`). A commit, a checkout, a push, a fetch, Refresh, or a switch reads
  it again from the top, as does a branch moving against its upstream;
  saving a file does not. An opened commit stays open across those reads
  while it is still listed. A later page that
  fails says so under the rows, with Try again. Up, Down, Home,
  and End move between rows, and the rows are one stop for Tab.
- Resting the pointer on a row, or moving to it with the keyboard, shows the
  commit's card (issue 1214) after a short delay: its short hash, author,
  and date, its whole message, and every badge in words, which replaces the
  row's and the badges' tooltips. The card sits beside the side panel, or
  under or over the row in a window too narrow for that, always inside the
  window. It stays while the pointer is on it, or the keyboard is in it, as
  after a press in it to select text; a card the keyboard asked for also
  stays while its row has the keyboard, wherever the pointer goes. A long
  message scrolls inside it. Escape closes it (a panel lying on top stays),
  as do a click on a row, a scroll of the graph, a resize, and the window
  losing the focus. Tab goes from a row into its card, to read or scroll it with the
  keyboard. The message is read only when a card shows.
- A click or Enter on a row opens it under the row: its files as the Changes
  list draws them (icon, name, folder, counts, kind letter), against its
  first parent. Another click closes it. Settings, Layout, Changes, "Show
  commit details on hover" is on by default. Turned off, there is no card: a
  row's tooltip says the full hash, author, date, subject, and every badge,
  and an opened commit says its short hash, author, date, and the rest of
  its message above its files. A click on a file opens its diff in a
  preview commit's diff tab of the Workspace panes, named after the file
  with "diff" before it as a diff tab is; a double click, or Settings'
  Opening a file, opens a kept one.
  The tab is read-only and one column: its title line has Previous file and
  Next file, which go round the commit's files, the kind letter, the file,
  the commit's short hash and subject, the counts, and Close. It has no
  notes, Viewed, or Split, and it is not kept across a restart.
- Branches, Stashes, and Remotes sit between the graph and
  Review, each a section of its own with a heading as slim as Graph's. Each
  starts folded, keeps its fold across a restart, and reads only its own
  rows, and only while it is open. Branches
  lists the local branches no worktree has checked out, with "↑2 ↓1",
  "local", or "gone", and how long since their last commit. A click opens
  a small menu under the row (issue 1613), as Shift+F10 and the menu key
  do, and a right-click opens it at the pointer. Nothing runs until an
  entry is chosen: Open in worktree opens New worktree on Existing branch
  with the branch filled in, and nothing is created until it is confirmed
  there; Copy name copies the full branch name and says so in a toast; Show
  in graph shows that branch in the graph, named beside the switch with an
  × to go back to This branch. The arrows move, Enter chooses, and Escape
  closes it and gives the row the keyboard. Scrolling puts it away. Last,
  set apart, is Delete branch (below).
  Stashes lists each stash's message, branch, and age, with its files, Pop,
  and a menu (below).
  Remotes lists
  each remote and its address, without any credentials (below).
- The Branches heading says how many branches it lists, and each remote's
  row how many it has, whatever the filter holds (issue 1622). A screen
  reader hears the number after the name, as in "Branches, 12". A list cut
  short says so, such as "500+". The numbers come from the lists those
  sections read, so Branches has none until it is first opened. Folded, it
  keeps its number until the branches checked out change, the app writes a
  branch, or the view reads again, as by Refresh or by going to another
  worktree. A branch made or deleted in a terminal
  meanwhile is counted when Branches is next opened.
- Delete branch (issue 1614) asks before anything is deleted. Its dialog
  shows the branch's last commit with its full hash, the commits that would
  be lost with Timber's reason, or where they are kept, and Timber's command.
  It says that the remote branch stays, and so does a review on the remote,
  and it starts on Cancel. Opening it asks Timber for a preview, which
  deletes nothing; Delete branch approves exactly that preview, once. A
  refusal shows Timber's reason. After a delete the list reads again, a graph
  of the deleted branch goes back to This branch, and the keyboard goes to
  the next row, else the one before, else the section's heading. With a
  Timber before 0.5.11 the entry is off and says why. The phone has no
  Branches section, so it has no Delete branch.
- Remotes (issue 1618) says when the repository was last fetched and has
  Fetch now; opening it fetches nothing. Each remote folds, starting folded,
  and lists its remote-tracking branches, newest commit first, with their
  age; `origin/HEAD` is left out. A branch with a worktree, the primary
  checkout included, says "worktree". A branch has a worktree when a local
  branch that follows it is checked out, or being rebased, in one; its name
  alone never counts. A filter narrows the branches by name, and while it
  holds text, each remote with a match is open. A remote draws at most 500
  branches and says so; the filter searches all of them. A remote that no
  local branch follows says Fetch now skips it, as Fetch now fetches only
  followed remotes.
  - A branch opens the same menu as a row of Branches. Open in worktree
    reads Git again first. With one worktree it switches to it, with no
    dialog. With several, a second menu asks which. With none, it opens New
    worktree on Existing branch with the local branch's name filled in (one
    that follows it, or else one of the same name, as Timber refuses the
    remote name beside it), or `origin/foo` when there is no local branch.
    When that local branch follows another remote branch, the dialog says
    so. Copy name copies the name without the remote. Show in graph shows
    the remote branch.
  - A remote's row opens its own menu by a right-click, Shift+F10, or the
    menu key: Copy address, and Open in browser when the address has a web
    page (an http or https address, or an ssh one on github.com, gitlab.com,
    or bitbucket.org). Its click only folds.
- With Uncommitted the groups are Merge conflicts, Staged, Unstaged, and
  Untracked; with Base, Merge conflicts, Changed, and Untracked. A group
  shows only when it has files. A new file is never listed under Unstaged,
  so it is not lost among edited ones, and a screen reader hears its row
  as "Untracked" once, not with the group's name again.
- Each file in the Changes list, in every group, shows the same icon
  before its name as the Files view does (see Files): matched by the
  file's own name, not its folder, so a renamed file takes its new name's
  icon and a deleted file still has one; anything else gets the plain file
  icon, never a blank. It follows the light or dark theme, loads from the
  app's own files only when its row shows, and screen readers skip it, so
  the row's label is as before. A long name ends in an ellipsis once its
  folder has given way, and the counts and letter stay at the row's end.
  A diff tab's title and chip and the phone's Changes list have no icon; a
  file tab's chip has its file's icon.
- With Uncommitted, each file can be staged or unstaged from the list. A
  file of Unstaged or Untracked has Stage, a file of Staged has Unstage,
  and a file of Merge conflicts has "Mark resolved", since that is what
  `git add` does to it. The button shows over the end of the row, in place
  of its counts, only while the pointer is on the row or the keyboard is
  used on it, so a file that was clicked shows its counts again once the
  pointer leaves, also while its diff is open (issue 1517)
  (a conflicted file's buttons have their own line, below);
  Tab goes from the file to its button, also right after a click. Space on a file does the same as
  its button, and Enter still opens its diff. Each group's heading has
  Stage all, Unstage all, or Mark all resolved at its end, for the files the
  group shows through the filter, with only Discard all (below) after it. Above the groups, the row with the
  counts has one more Stage all, at its end, for the whole list: one
  `git add` of every file shown in Unstaged and Untracked through the
  filter, and its label says how many ("Stage all: 4 files"). It never
  takes Merge conflicts, which stay with that group's Mark all resolved,
  and it shows only while Unstaged or Untracked has a file through the
  filter. Neither Stage all takes a nested repository (below). When the counts do not fit beside it at the panel's narrowest,
  they end in an ellipsis, and their tooltip has them whole. Every button's tooltip is the command it
  runs, such as `git add -- src/a.ts`. The list reads again at once, and
  the keyboard stays on the file in its new group; a diff tab open on it
  stays open on its new entry. When Git refuses, as when another Git holds
  `index.lock`, an alert under the counts says "Could not stage" or "Could
  not unstage" with the command and Git's message, and the list is as it
  was. Base is review only and has no write buttons.
- **Merge conflicts (issue 1416):** with Uncommitted, each conflicted file
  has Ours, Theirs, and Mark resolved on a line under its name, starting
  where the name does, always shown (they wrap in a narrow panel),
  and under the group's heading a line says what Ours and Theirs are, which
  depends on what stopped (during a rebase, Ours is the base). A submodule's
  Ours and Theirs are off, with the reason as their tooltip. While a merge,
  rebase, cherry-pick, or revert is in progress, a box over the list, shown
  also when no file is left to list, says where it stands, and once no file
  is in conflict, whatever the filter shows, has Continue and Abort. All four
  ask first, in a dialog with every command, and each button's tooltip has
  them too. Keeping a side says that hand edits to the file are lost; Abort
  says that resolved conflicts are lost, with what else goes, is red, and its
  dialog starts on Cancel. The words are the phone's
  (`src/shared/conflict-sheets.ts`). When an action takes away the button
  that asked, the keyboard goes to the list, else to Continue, else to the
  panel. Base has none of this. An unsaved edit in an open file tab is kept:
  the tab then says the file changed on disk, as for any outside change.
- **Nested repository (issue 1586):** a folder in the worktree that is a
  Git checkout of its own, such as a clone or another worktree, is listed
  once under Untracked, as Git lists it, with the folder icon and its folder's
  name without the trailing slash; a screen reader hears "Nested repository"
  for it. It has no Stage and no Discard, Space and Delete do nothing on it,
  and the group's and the list's Stage all leave it out and count without
  it, since `git add` would record it as a gitlink rather than its files.
  Its tooltip says so. Opening it shows, in place of a diff, what it is and
  that it has no diff here. The phone's Changes list shows it the same way,
  with "Nested repository" beside its folder, and its Commit screen gives it
  no box. A request that names it anyway is refused with that reason, never
  as a path outside the worktree.
- With Uncommitted, each file of Unstaged, Staged, and Untracked also has
  Discard, beside its Stage or Unstage, and each of those groups Discard
  all, after its Stage all or Unstage all, the order of a file's own
  buttons; Delete on a file does the same as its Discard. Merge conflicts has
  none, nor a staged file before the first commit, nor an untracked folder
  such as a nested repository. Discard turns red only under the pointer.
  Its tooltip is the command, and it always asks first: the dialog lists
  the files and the exact command, says the changes cannot be undone, and
  starts with the keyboard on Cancel, as the app's other destructive
  dialogs do; Escape cancels and changes nothing. Its title and button say
  Delete for untracked files ("Delete notes/todo.md?"), since that is what
  happens, and Discard for the others ("Discard staged changes to 2
  files?"). It says when a staged file's unstaged changes are lost too, and
  names a file open in the editor with unsaved edits, which the editor then
  drops to show the file as it is on disk. Afterwards the list reads again
  and the keyboard goes to the file that took the discarded one's place. A
  failure, such as a held `index.lock`, stays in the dialog with Git's
  message.
- **Several files (issue 1606):** with Uncommitted, files are selected as in
  VS Code's lists, with no boxes and no bar. Ctrl+click (Cmd on a Mac) adds a
  file or takes it out, and Shift+click takes the files from the last one
  clicked to it, across groups; neither opens a diff. Each selected row keeps
  the fill the open file has, and nothing else changes. The open file is the
  first of a selection, as it is the marked one until then. A plain click
  opens its file and ends the selection. By keyboard, Shift with the arrows,
  Home, or End takes files along, Ctrl+Space adds or takes out the one the
  keyboard is on, Ctrl+A takes every file shown, and Escape ends it. A screen
  reader hears "selected" on the row and how many are.
  - On a selected row, Stage, Unstage, Mark resolved, and Discard take every
    selected file they can, and say how many: "Stage 3". On another row they
    take that row's file alone. Space and Delete take the selected files
    wherever the keyboard is; with none selected they are as above.
  - Right-click, Shift+F10, or the menu key opens a menu: on a selected row
    "Stage 2 files", "Unstage 1 file", "Mark 1 file resolved", "Discard 3
    files…", and "Clear selection", each only when it has a file to take; on
    another row that file's own Open diff, Stage or Unstage, and Discard….
    An entry's tooltip is its command. Base has no menu and no selection.
  - Stage, Discard, and the rest never take a conflict (only Mark resolved
    does), a nested repository, or a file the filter hides. A hidden file is
    still selected when the filter goes. A selection stays while the list is
    read again, less the files that left it or changed groups, and goes with
    another worktree or Base.
  - Discard of several groups, also from ⋯ "Discard all…", asks once: what
    happens to the files of each group and what else is lost, then a list
    for each group, and every command, one a line, in the order they run: Unstaged, Untracked, Staged.
    When one fails the later ones do not run; the dialog says what was and
    was not discarded, and then asks about the rest.
- **Inside a stash (issue 1609):** a click on a row of Stashes, or Enter,
  lists its files under it, as an opened commit's are, and a second one folds
  them. One stash is open at a time. Untracked files come last, marked U. A
  file opens its diff in the preview commit's diff tab, and a double click in
  a tab of its own. The tab is read-only, names the stash by its message, and
  shows the file against the commit the stash was made on. A stash that was
  dropped or popped since the list was read says so in place of its files,
  and in place of a diff opened or stepped to. A change staged and then undone
  in the file is not listed, as `git stash show` does not list it. A stash
  with no file to list says "No files differ from the commit it was made on."
- **Pop, Apply, and Drop (issue 1608):** each row of Stashes has Pop, and a
  menu with "Apply…" and "Drop…" (its ⋯ button, a right-click, Shift+F10, or
  the menu key). Under the rows: "All worktrees of this repository share these
  stashes." Each asks first in a dialog that names the worktree it runs in,
  shows the stash's message, branch, and time, and shows the commands. Drop's
  starts on Cancel. The stash is checked by its commit hash just before, and
  nothing runs when the list has moved. When Pop conflicts, when not all
  staged changes come back staged, or when local changes block it, the dialog
  stays open and says so, with Git's message where Git refused, and the stash
  is still in the list. Staged changes come back staged where Git can.
- **Stash (issue 1607):** the files' menu also has "Stash…", or "Stash 3
  files…", before Discard, with no button anywhere yet. During a conflict or
  before the first commit it is off, with the reason under it. Its dialog is
  titled "Stash 2 files": first a line naming files open with unsaved edits,
  which are not stashed and stay in the editor, and a line saying when a
  file's staged and unstaged changes both go; then "Message (optional)",
  which has the keyboard, the files, one line a path, a sentence saying the
  files are saved as a stash before they are put back, and the commands.
  Enter stashes. When the stash was saved but not every file put back, the
  dialog says so under "The stash did not finish", Stash is off, and Cancel
  reads Close.
- Generate, with a spark, sits inside the commit message box at its lower
  right and writes a message from the staged diff, with Stop in its place
  while it runs. Above the box is one more button, "Create pull request",
  which opens the one-click dialog of the Pull request tab. The form itself
  is in that tab only.
- Settings, Agents, "Writing text", has "Generate text with": First
  agent found that can, or one of the saved agents that can, the command it
  runs, what it keeps or can still reach, and the fixed instructions, folded.
- Its "Per repository" group, the default agent by repository, lists every
  repository in one table, a row each, with its name and path on the left
  and its choice on the right: First found, the default, or one of the
  saved agents. First found names in parentheses the saved agent that
  starts now, "First found (Claude Code)", as last saved and looked for, or
  reads "First agent found" while none is known. The pick starts wherever
  nobody picked or named an agent: the New worktree and Start work dialogs, the `timber new` handoff, a review sent
  to a new agent, and a prompt chop that names none. It is saved with the
  section's Save, follows a renamed agent, and is cleared when its agent or
  its repository is removed. One that is not found is never replaced by
  another: nothing starts on its own, and the text names it.
- With Uncommitted, the top of the Changes view, above the files, has a
  commit message box and Commit, which commits only what is staged; it never stages anything
  itself and never amends. Ctrl+Enter, or Cmd+Enter on macOS, commits from
  the box, and Enter is a new line. Commit's tooltip is the command it
  runs, `git commit -F -`, with the message on standard input, and while it
  runs the box is read-only and the note beside Commit says that command
  and that hooks may take a while. Commit is disabled, with the reason
  beside it, while nothing is staged, while the message is empty, while a
  merge, rebase, cherry-pick, or revert is in progress (finish it in the
  terminal), and on a detached HEAD. Hooks and signing run as they would in
  a terminal. When one fails, an alert says "Could not commit" with the
  command and what Git and the hook printed, and the message stays. After
  a commit the message clears, the list reads again, the row's ahead count
  moves, and the box says "Committed a1b2c3d", with Push when the row
  offers it, which opens the same Push dialog showing `timber publish`
  first. The message is kept for each worktree while the window is open,
  until a commit is made. Base has Commit… in place of the box, which
  switches to Uncommitted with the box focused.
- The message box grows as text is typed, pasted, or generated, so the
  whole message shows: 15 lines show in full in a window 700 pixels tall
  or more. It stops at 40% of the window's height, about 40% of the
  panel's, and scrolls inside past that. Its grip stretches it by hand, up
  to the same limit; a size set by hand is kept, through Base and back,
  and the box stops growing by itself until it is emptied. Emptied, by
  hand or by a commit, it goes back to its three lines. A size set by hand
  is forgotten when the panel hides or another worktree is selected.
- Each file's row shows its lines added and removed, `+12 -3`, as Git
  counts them for its diff; an untracked file counts all its lines as
  added. A binary file, and a conflict, show none. A screen reader hears
  them with the row, "12 lines added, 3 removed".
- A changed PNG, JPEG, GIF, WebP, or BMP (told by what the file holds) shows
  as a picture in its diff, with no click to open the file (issue 1528). An
  added or untracked one shows the new picture and a deleted one the old.
  A modified one, and one renamed with changes, shows both, labelled Before
  and After: side by side in Split, one above the other in Unified, or where
  the tab is too narrow for Split, which the title line then says. The
  Unified | Split switch is the one text diffs use. Each picture is drawn as
  a file tab draws it (fit, never enlarged, on the checkerboard), with its
  width, height, and file size under it. The two sides are the diff's own:
  Unstaged compares the index with the file on disk, Staged the last commit
  with the index, so edits made after staging are not in it, Base the branch
  point with the file on disk, and a commit's diff its first parent with the
  commit. A staged picture is never put together with its unstaged edits, as
  a staged text file is. A picture written over on disk shows in the open
  diff by itself, the old one staying until the new one has loaded. A side
  over 20 MB, damaged, or not readable says why in its place, with "Try
  again" after a failed read, and the other side still shows. An SVG keeps
  its text diff, and every other binary file its notice. A commit's diff tab
  has the switch only for a binary file with two sides. Merge conflicts, a
  rename with no change (which has no diff), a landing's review diffs, and
  pictures kept in Git LFS (whose diff is the pointer's text) show as before.
- "Filter files" keeps the files whose path holds the typed text, ignoring
  case, and the groups show only those. A hidden polite status says how
  many match, such as "2 of 12 files match", and "No changed file matches"
  takes the list's place when none does. Down goes from the box into the
  list; Escape empties it. The filter is kept for each worktree while the
  window is open.
- A diff tab's title line starts with Previous file and Next file, which
  go through the files the list shows, in its order and through the filter,
  going round at either end, in that same tab. Alt+Up and Alt+Down do the same from anywhere
  in the window while a diff tab shows, except in a field that edits
  text, where they move the cursor. A hidden polite status says where the
  keyboard went, such as "src/a.ts, file 3 of 12". After the file's area
  come its counts, then a "Viewed" box. Ticking it dims the file's row,
  marks it with a check (", viewed" for a screen reader), and opens the
  next file; the same status says "Viewed" and where the keyboard went. A file stays viewed while the window is open, for that
  comparison, until its diff changes, for example when an agent edits it
  again, even with the same counts; the main process gives each file a
  version from the objects Git compares and the size and time of the file
  on disk, and a new version clears the mark.
- Between the hunks of a diff, before the first, and after the last, up
  to the end of the file, a row says "Show 12 unchanged lines". Choosing
  it shows them, with both line numbers, and gives the keyboard to the
  first; they take notes like any line, and a
  gap that holds a noted line shows by itself. The lines come from the file
  on disk, so they show only where the file is the diff's new side: not for
  a deleted file, a conflict, a type change, or what is staged alone of a file
  edited again on disk, and not when the file changed since the diff
  was read, until it is read again.
- A diff tab's header has a Unified | Split switch, beside its title.
  Unified is one column, each removed line above what it became. Split
  puts the old file on the left, with its old line numbers, and the new
  file on the right, with its new ones: a kept line on both sides, and an
  edited line beside the line it became, so a long edit reads across
  rather than up and down. Where one side has more lines in a run than the
  other, the other side shows an empty, hatched cell. A long line wraps in
  its half. The choice is the same for every worktree and stays after a
  restart. When the tab is too narrow for two readable columns, and for a
  conflict's combined diff, it shows Unified and a line under the title
  says why; Split stays chosen and comes back once the tab is wide enough.
  For a narrow tab that line also offers "Hide side panel", which makes
  room for Split, and "Show Split anyway", which shows Split in that tab
  with its columns at their readable width and the diff scrolling
  sideways.
- A file is edited right in its diff under Uncommitted (issue 1213): an
  unstaged, staged, or untracked text file. A click in the text of a line
  that is in the file now puts the cursor there, unchanged lines too once
  they show; removed lines, and in Split the whole left side, are only read
  and copied. A line's number and its `+` still start a note. Opening a diff
  leaves the keyboard in the file list. In the text Alt+Up and Alt+Down do
  not step through the files; Escape gives the keyboard to the diff, where
  they do. The new line numbers follow the typing at once; the colors of
  added and removed lines, the changed words, and the counts catch up with
  the save. A line typed since the last save takes no note until then. An
  edit that would reach lines behind a "Show 12 unchanged lines" row shows
  them instead.
  - While there is something to save, "Unsaved", Save (Ctrl+S, Cmd+S on
    macOS, from anywhere in the diff), and Discard come first among the title
    line's buttons, and the tab has the unsaved dot. A preview tab stays a
    preview. Saving has the file tab's rules and words, also when the file
    changed on disk. The file's tab and its diff show the same unsaved
    edits, and either can close without asking while the other keeps them.
    Closing the last one, the next or previous file, a switch of "Compare
    with", and Load from disk ask first, as closing a file tab does.
  - A staged file's save goes to the file on disk, and what is staged stays
    as it is, so the edit is listed as unstaged. A staged file that also has
    unstaged edits shows both together, last commit against the file on
    disk, so a save never makes the text just typed go away. A line under
    the title says so, "not staged" marks the start of each run of lines a
    commit would leave out, and "Show staged only" shows what a commit
    takes, read-only. The unstaged row still shows only the unstaged edits.
  - A diff that cannot be edited says "Read-only here." and why: a deleted
    file, a conflict, a type change, mixed line endings, a file over the
    editor's limit, or a file on disk that is not the diff's text. Base and
    commit diffs are read-only and say nothing new.
  - A file that leaves the list while it has unsaved edits keeps its tab,
    which says so, until they are saved or discarded.
  - It is the file tab's small editor without its status line, go to
    definition, or who last changed a line. A selection across a removed line
    leaves that line out.
- Ctrl+F (Cmd+F on macOS) searches the diff (issue 762), with the file
  tab editor's bar: from anywhere in the window while a diff tab shows,
  the text of an edited diff too, but not in another field that edits text,
  such as a note being written, it opens a bar above the diff's lines, inside the diff panel, filled
  from the text selected in the diff when that is on one line, with the
  keyboard in its field; Ctrl+F again goes back to the field. The text is
  searched as typed, with no patterns, and a Match case box matches case.
  Every match is marked, and the one stepped to stands out. Enter or F3
  goes to the next, Shift+Enter or Shift+F3 to the previous, round at
  either end, and scrolls it into view; F3 also works from the diff's
  lines while the bar is open. The bar says "3 of 12", "12 matches" before
  the first step, or "No matches". It searches the lines the diff shows:
  Git's hunks and the unchanged lines opened, not those behind a "Show 12
  unchanged lines" row, as a browser's find skips what is not shown, and
  opening them updates the count. In Split each side is searched, so a
  kept line's match shows on both. Escape closes the bar and gives the
  keyboard back to where it was in the diff, or to its lines; it does not
  cancel a note being written or end a drag.
- Changes has a "Compare with" switch: Uncommitted or Base. Uncommitted is
  what `git status` lists, and is the default: while working, the question is
  what changed since the last commit, and staging, discarding, and committing
  are there. Base is everything the branch changed since it left its saved
  base, committed or not, so the work stays visible after an agent commits;
  commits on the base after the branch point do not show. The list's header
  says what is compared, such as `origin/main @ a1b2c3d`, or "Last commit".
  A commit base shows as `a1b2c3d` when the branch starts there, or as
  `a1b2c3d @ 9f8e7d6` when the branch left its history earlier. Without a
  base Timber and Git can use (no saved base, metadata Timber cannot use, a
  ref or commit that is not there, or no shared history), Base is disabled
  and a quiet line under the switch gives the reason. The choice is remembered for each worktree, and
  saving a base, or opening a review report line or a note made on Base,
  chooses Base there. Comparing with a backup comes later.
- While the Changes view reads again because the person asked (its Refresh,
  the sidebar's Refresh, a switch of "Compare with", its first read, or after
  a stage, unstage, commit, or discard), a small spinner shows beside the
  counts in the bar: the working mark of a session, turning, and standing
  still when the system asks for less motion. The list on screen stays, slightly dimmed, so nothing jumps. The
  first read, and a switch of "Compare with", which reads a different list,
  have no list to keep: the bar says "Reading changes" instead, and nothing
  is dimmed or announced as a refresh. Refresh, in the header, keeps its
  name and is unavailable (`aria-disabled`, so it keeps the keyboard) while
  the spinner shows. A hidden polite status says
  "Refreshing…" once for each refresh: the spinner stays a moment after a
  read ends, so the reload of the repository and the read of its changes
  that follows count as one. Reads that the file watch starts, as an agent
  writes files, draw nothing: no dim, no spinner, no announcement, and
  Refresh stays enabled. A new or changed file still shows within a moment,
  and a read with the same result changes nothing on screen, so the
  keyboard, the scroll position, and an open dialog stay. A background read
  that fails still shows its problem. A reload of every repository that
  Timber starting or a stopped session causes shows the spinner as before.
- At the end of the Compare with row, a quiet "Set base…" (no saved base,
  or one Timber cannot use) or "Change base…" (a saved base) opens the Set
  base dialog. Once Timber saves the base, the view moves to Base, its header
  shows the new base as elsewhere in Changes (`name @ hash`, or a commit
  base by its short hash), and the workspace header and the row's tooltip
  name the new base. A remote base shows there only once it is fetched.
- A diff's code is colored as a file tab's editor colors that file, in
  the same theme, and a theme change recolors it. In a removed line and
  the added line paired with it, the words that changed are marked with a
  stronger tint of the line's color, in the text color so they stay
  readable in every theme; a line rewritten almost entirely is not marked. A kind of file the editor does not color stays plain. A hunk
  that starts inside a multi-line comment or string may be colored
  wrongly, since only the hunk's own lines are parsed.
- A PHP hunk is colored as PHP even without the `<?php` that opens the file,
  such as the inside of a method, and HTML in it after `?>` as HTML. A hunk
  of HTML alone from a PHP file colors as HTML. A hunk of a class's body
  with no method in it may miss some colors, such as a typed property's
  type.
- PHP reads like TypeScript in the editor and the diff: `$this`, `self`,
  `static`, and `parent` in the keyword color, class names after `extends`,
  `implements`, `new`, `use`, and `::` and namespace names in the type
  color, and parameters and `foreach` variables in the definition color,
  with other variables plain, as TypeScript's are.
- File viewer: a file tab of the Workspace panes (see File and diff tabs)
  shows one file of the worktree, or one outside it by its complete path
  (below), with line numbers, in the terminal's font, named after the file,
  with a close button beside it.
  "Copy path" in its title line copies the file's path, relative to the
  worktree, or complete for a file outside it, and a toast says whether it
  was copied.
  Its title line also has "Diff" and, at its start, Previous file and
  Next file, as a diff tab's does (issue 1419). Diff shows while the
  Changes view lists the file, in whichever comparison the worktree has
  chosen there, so a file changed only since the base has no Diff under
  Uncommitted; it opens that file's diff, the first entry in the list's
  order for a file both staged and edited again, and its tooltip names the
  comparison. A deleted file open in a tab has it too. The phone differs:
  its File screen looks in the uncommitted list and then in the list since
  the base, and has no Diff for a deletion. Previous file and Next file
  step through the files of the list the tab was opened from, as that list
  was drawn then: the Files tree, "Filter files", quick open, or search in
  files, which opens each file at its first match. They show only when that
  list held more than one file, the list does not go round, and the tooltip
  says where the file is ("Next file (2 of 7)"). A step moves on in the same
  tab, which stays a preview or kept. A tab with unsaved edits, or one
  saving, stays as it is instead, and the file opens in the preview tab or a
  new one; nothing is asked, and stepping back shows the tab with its edits.
  A file that is open already shows its own tab. After a step the keyboard
  is in the file, and a screen reader hears its path and place. A tab opened
  only from elsewhere, such as a terminal link, a Markdown link, or a
  definition, has no such buttons, and the list is not kept across a restart.
  A file opens from "View file" beside the diff in a diff tab, or by
  a plain click on a file path in a terminal, read from the worktree's
  folder. A path with a line, such as `src/shared/engine.ts:45` or
  `src/a.ts:1770:4`, as agents write them, opens with the caret on that
  line, and at that column when one is given, the line in the middle of
  the view and marked as the caret's line, and the keyboard in the text.
  A Markdown file linked with a line, such as `docs/design.md:120`, opens
  in Source, since Rendered has no lines; without a line it opens rendered
  as before, and one being edited goes to, or stays in, Edit. A link into the file open
  already moves the caret and keeps its unsaved edits, with no question;
  the line is then a line of the edited text. A line past the end goes to
  the start of the last line, and a column past a line's end to its end. A
  file shown as a notice ignores the line. A web link still needs
  Ctrl+click (Cmd+click on macOS), since it leaves the app; a file stays
  in it. A path that wraps onto the next rows, as a terminal wraps a long
  line or as an agent CLI breaks a long path itself, is one link: the
  pointer over any part underlines all of it, and a click on any part
  opens the whole path, with a `:line` that landed on the next row. Two
  short paths on rows next to each other stay apart. An agent CLI's indent
  before the rest of a broken path underlines with it.
  A relative path that is not at the top of the worktree, such as
  `RegisterTest.php:25` from a test runner, is looked for: first in the
  shell's current folder, when the shell reports it through OSC 7, which
  takes a shell or prompt that sends it, and that folder is in the
  worktree, then by the end of its path among the worktree's files, so
  the name alone or `Feature/RegisterTest.php` finds
  `tests/Feature/RegisterTest.php`. One match opens at the line. Several
  open quick open over just those files, its box saying how many end in
  the path; Enter or a click opens the one picked at the link's line, and
  typing narrows them. Files Git ignores are matched only when no other
  file is. When nothing matches, the path opens as before and its file
  tab says it is missing. Complete paths, and paths that step out of the
  worktree, keep their rules.
  Images (PNG, JPEG, GIF, WebP, BMP, and SVG, told by what the file holds,
  not its name) show as a picture, fit into the panel and never drawn
  larger than they are, centered on a checkerboard in the theme's colors
  so a transparent one stays readable, inside the worktree and outside it.
  The title line shows the width and height in pixels and the size. An
  image is view-only: no Edit, no Save, and a line in its link is ignored.
  An SVG shows only as a picture, so a script in it never runs and nothing
  it links to loads; it no longer opens as text in a file tab, though a
  diff still shows its text. An image rewritten on disk, such as a
  screenshot an agent takes again, shows the new picture by itself. One
  over 20 MB, other binary files, files over 1 MB or 20,000 lines,
  missing files, and folders get a plain notice in place of the text.
  The open file keeps up with the disk by itself, as other editors do, so
  there is no button to read it again. While its file tab shows in a pane, its
  folder is watched, so a change shows at once (checked every 2 seconds
  where it cannot be watched; a file written all the time, such as a log,
  is read at most every 2 seconds), and an edit an agent makes, a second one to a
  file that is modified already too, shows in place: the caret line and
  column, the scroll, an open search bar, and the Markdown view (Rendered,
  Source, Edit) stay as they were, kept inside the text when it got
  shorter. Undo starts again from the new text, so it never brings the old
  one back. A deleted file shows the missing-file notice, and its text
  shows again once it is back. A file whose text did not change is not
  loaded into the editor again.
- Files outside the worktree: a complete path to a file anywhere, such as
  an agent's scratch notes, a plan, or a log, opens in a file tab too,
  and so does the target of a link in the worktree that leads out. Such a
  file is read-only: no Edit, no Save, and no Open in editor, with the note
  "Read-only here. It is outside this worktree. Open it in your own editor
  to change it." The title line shows its complete path; the tab shows its
  name. Copy path gives that complete path. The same notices and limits
  apply as inside. A Markdown file
  outside opens rendered, with a Rendered / Source switch, and its links to
  files lead beside it. A relative path is still read from the worktree's
  folder, and one that steps out, such as `../x`, is still refused with a
  notice; only a complete path reaches outside. Saving takes only files
  inside the worktree. Any text file
  but Markdown opens straight in the editor, ready to type, with no switch:
  the editor is the view. Markdown has a Rendered / Source / Edit switch
  (see Markdown reader).
- Editor: the text with line numbers, in the terminal's font, colored by
  its language, the caret's line marked, and a status line with the
  caret's line and column, the line count, the language, and who last
  changed the caret's line (see Who last changed a line). With the
  keyboard in it, clicked or tabbed into, the caret and its marked line
  show where typing goes; no outline is drawn around the editor, in Edit
  or in Markdown's Source. It is for
  small fixes, and does only these things: typing, undo and redo (Ctrl+Z,
  Ctrl+Shift+Z or Ctrl+Y; Cmd on macOS), search (Ctrl+F), Save (Ctrl+S),
  matching and closing brackets and quotes, and Ctrl+/ (Cmd+/) to toggle
  a line comment. The language comes from the file's name and extension,
  and its parser loads only when a file of that kind opens. Code is
  colored from the theme's terminal palette (keywords, functions,
  variables, strings, numbers, comments, types, brackets and
  punctuation), so built-in and custom themes match their terminals and
  a theme change recolors open files. A kind of file it does not know,
  and a file over 15,000 lines or 768 KB, stay plain, and the status line
  says why. The undo history stays while
  other tabs show and goes with the draft. Tab indents the line, or every
  selected line, as the file does (a tab, or the spaces of its first
  indented line), and Shift+Tab takes an indent away; Escape then Tab
  moves the keyboard on. Enter keeps the line's indent. Search opens a bar
  above the text, filled from the selection: Enter and Shift+Enter (or F3
  and Shift+F3) go to the next and previous match, around the ends, with
  "3 of 12" or "No matches", a Match case box, and Escape to close and go
  back to the text. Ctrl+F with the bar open goes back to its field, and
  Ctrl+S saves from it too. A bar left open is still open when the file
  tab shows again, with the keyboard in the text. Every match is marked,
  and the selected one stands out even while the bar has the keyboard.
  Lines do not wrap. Typing stays smooth in a colored file of 10,000
  lines. A name can be followed by text and syntax, never by types
  (issue 754): F12, or Ctrl+click (Cmd+click on macOS), goes to its
  definition, first in the file, by its syntax tree (a function, class,
  variable, parameter, or import seen where the cursor is), then in the
  other files, by one whole-word search read with patterns for the
  file's language (`function foo`, `def foo`, `fn foo`, and the like).
  One place opens there, several show in search in files, and none
  leaves the caret and says "No definition found for foo" in the status
  line. F12 on an import goes on to the other files. Shift+F12 opens
  search in files on the name, whole words only, which its Whole word
  box or Alt+W switches off. Alt+Left (Ctrl+- on macOS, where
  Option+Left moves by word) goes back to where the caret was before the
  last jump, a picked reference included, across files, and pressed
  again walks further back through the last 20; the list is not kept
  after a restart. Unsaved edits in the file left ask first, as any
  other file opening does. These keys are not shortcuts and cannot be
  set in Settings, Shortcuts, which takes only Ctrl and a letter or
  digit. The desktop window has not been checked yet, nor macOS. It has
  no completion, language servers, linting, plugins, replace while Find
  and replace is off, multiple cursors, go to line (no Ctrl+G or dialog for it; only
  a terminal link's line is followed, see File viewer), block comments,
  moving or copying lines, or search across files; "Open in editor" is
  there for those. A
  file whose lines end in both CR LF and LF, or that has a lone CR, opens
  in the same editor read-only, with that reason, since saving here would
  change lines nobody touched. A file outside the worktree shows read-only
  the same way. Save shows beside the file once it can be
  edited, and Discard once it has unsaved edits.
- Who last changed a line (issue 856): the editor's status line shows the
  last change to the caret's line, such as "Rafal, 3 weeks ago: List
  worktrees from timber ls --json (1cfe712)": the author, the age, the
  commit's subject, and seven characters of its hash. A subject too long
  for the room is cut before the hash. Hovering shows the full hash, the
  author, the date, and the subject; clicking copies the full hash, says
  "Copied 1cfe712" in the status line, and leaves the keyboard in the text.
  It follows the text as it is in the editor, so unsaved lines above do not
  shift it, and a new or edited line says "Not committed yet". It shows
  after a short pause (200 ms) and goes at once when the caret leaves the
  line or the text changes; its place in the status line stays, so nothing
  moves. It shows in Markdown's Source and Edit too, not in Rendered. For an
  untracked or ignored file, a file outside the worktree, the empty line
  after the last new line, and when Git fails or takes over ten seconds,
  nothing shows, with no error. "Show who last changed the cursor's line"
  in Settings, Editor turns it off; it is on by default. There are no names
  beside every line, no blame view, no stepping back to earlier versions,
  and none of it in diff tabs.
- Markdown reader: a `.md` or `.markdown` file opens rendered, in the
  interface's font, with a Rendered / Source / Edit switch in a file tab's
  title line. Source is the editor above, read-only, and Edit the editor
  itself, both colored as Markdown, so switching does not change how the
  text looks. Rendered has no caret, so it shows a focus outline when
  reached with Tab, and none when clicked. Saving, unsaved edits, and changes
  on disk work the same for every file: Save (Ctrl+S, Cmd+S on macOS) and
  Discard; once saved, Discard reads "Done". "Unsaved" shows while the text
  differs from the file. The edits are kept when another tab or worktree
  shows, and Rendered shows them before they are saved. Saving writes only
  that file, with its own line endings, and the worktree's change counts
  follow at once. While the text holds unsaved edits, a change on disk
  leaves it untouched: a note above it says the file changed on disk since
  editing started, with "Load from disk" and "Save over it" (or, when the
  file was deleted, that the edits cannot be saved while it is gone, with
  "Load from disk" only). Undoing every edit, or Discard, then shows the
  text on disk. A save that finds the file changed on disk writes nothing:
  the reason shows above the text with "Save over it", "or Load from disk
  to see the new text", and the edits stay. Closing the
  file, Load from disk, or opening another file in its place asks first while
  edits are unsaved (Save, Discard, or Keep editing, focus on Save), and so
  do quitting, closing the window, Restart now in Settings, restarting into
  an update, and uninstalling, even with no session running. An open file
  whose worktree leaves the list is dropped with its edits. Rendered
  Markdown runs nothing: HTML written in the file shows as text, images show
  their description and are never loaded, a web link opens in the browser,
  a relative link opens that file of the worktree in a file tab, a `#`
  link goes to the heading, and any other link is plain text with its
  address in the tooltip. A task's box in Rendered can be clicked, as on
  GitHub: it flips that task's `[ ]` or `[x]` in the text and saves the file
  at once, through Save's checks, so a file changed on disk shows the save
  problem with "Save over it" and is not written over. The box shows a
  pointer, and its label says what a click does ("Mark done", "Mark not
  done"). Boxes stay disabled in a file outside the worktree, in an issue's
  text, in a file whose line endings could not be saved as they were, while
  a save runs, and while the text holds unsaved edits; a disabled box's
  tooltip says which ("Not done. This file has unsaved edits. Save or
  discard them to tick a task.").
- Review comments: in Base, for a worktree with an open pull request on
  GitHub or Bitbucket Cloud, the reviewers' comments show in its diff tab,
  read by Timber with its own login (see docs/architecture.md, "Review
  comments from the pull request"). Under the compared base one line says
  how many there are ("7 review comments on #42"), that there is no open
  pull request, that Timber is not signed in, or why the read failed, with
  Timber's words in its tooltip, and "Refresh comments", whose tooltip is
  the Timber command it runs. Each file row shows its count with a small
  speech mark, and a screen reader hears it with the row. A thread shows
  under its line in Unified and Split, styled as a note with a bar in the
  focus color: "Pull request comment", then each comment with its author
  and time, replies under it. Its "Add to review notes" makes a note on
  that line quoting the thread, attributed, which then goes with the
  person's own notes. A comment on an unchanged line opens its gap by
  itself. Outdated comments, comments whose line is no longer in the diff,
  and comments on the whole file show at the top of the file's diff under
  "Not on a current line", each with where it was written. Comments are
  read-only and drawn as plain text. Uncommitted shows none.
- Review notes: in a diff tab, in either comparison, hovering a line
  that takes notes lights its row and shows a small `+` in the focus color
  at the left edge of its numbers. A click on `+` starts a note on that
  line. Pressing `+` and dragging over more lines marks them with a range's
  bar, and a small label beside the pointer says which, such as "Lines
  69-71". The range stops at the hunk's edge and at 30 lines, and the label
  says so ("end of the hunk", "30 lines at most"). The diff does not scroll
  by itself during a drag; the wheel does. Letting go opens the note's
  field under the last line; Escape lets go of the drag and starts
  nothing. For the keyboard, clicking a line's numbers (or Enter on them)
  starts a note on that line, and Shift+click or Shift+Enter on another
  line of the same hunk makes it a range. In Split, notes start from
  either side, the old numbers on the left, and a range stays on one side
  of one hunk: a drag or Shift+click takes that side's lines only, Shift on
  the other side starts a note there instead, and Up and Down keep to the
  side. A note's reference names the same lines in either layout. The `+` is part of the numbers
  button, so it also shows while that button has the keyboard, and a
  screen reader hears the button as before, "Add a note on line 69". A
  note shows under its lines. Lines without numbers, such as Git's own
  notes or a conflict's combined diff, hunk headers, and binary or very
  large files, take no notes, show no `+`, and do not light up. Notes
  collect in the Review section at the foot of the side panel's Changes
  view, with a count on the Changes rail button and in the
  section's heading. Before the first note it says how to leave one. Many
  notes scroll inside the section, at most 168 pixels of them, while its
  heading with "Send review…", its Discard and Copy review, and the commit
  box under it stay where they are. Each note is a box led by its
  reference, a button named "Show `path:line`" (", outdated" when it is):
  `path:line` or the range, the folder dimmed, "outdated" or "removed
  line" beside it, and under that its first line with Git's `+` or `-`
  ("empty line" when it is blank). Then the note, and Edit and Delete;
  Edit opens the note's field in its box. Choosing a reference opens the
  file's diff in a diff tab, scrolls to the lines, and marks them for a
  moment; the
  reference keeps its mark until another is chosen. An outdated note goes
  to its old lines where some are still there as they were, with the same
  numbers; when none are, its box says so. Deleting a note gives the
  keyboard to the next reference. Discard asks first. Nothing is sent
  while writing.
- While the worktree has notes and the Changes view is not on screen (the
  side panel hidden, or on another view), the diff's title line shows a
  "Review" button with the count. It shows the side panel at Changes, with
  the keyboard there, as Ctrl+Shift+G does. Copy review
  puts the whole review on the clipboard, as the Send review dialog's Copy
  review does, and the notes stay.
- Send review opens a preview of the whole review as one message, exactly
  as it will be pasted: each note as `path:line` (removed lines say they
  use the old numbers), the quoted lines with Git's `+` and `-`, and the
  note. Before the preview the noted files are read again, and a note
  whose lines changed or left the diff is marked "outdated" and still sent
  with its old lines. The dialog lists the worktree's running agents,
  each with its state, and warns when the picked one is
  waiting for an answer, which the paste would go into. Send pastes the
  review into the agent's input as one bracketed paste, so line breaks do
  not submit it, and presses no Enter: the toast says to press Enter there,
  and the agent's pane shows. An agent that has not turned on bracketed
  paste gets nothing, with the reason. Text already in the agent's input
  stays in front of the review. The dialog also offers a new agent, the
  repository's default or the first one saved in Settings that was found, with the command that starts
  it (none when none was found or the repository's is missing, and the dialog says so), and picks
  as a prompt chop does: the new agent when none runs, the only one when
  it does not wait on the person and is not still starting, and otherwise
  nothing, so the person
  picks; Cancel sends nothing. Send with the new agent starts it in a new
  session, which shows and says "Waiting to paste the review", and the
  review is pasted once the agent is ready, with no Enter: an agent that
  asks to trust the folder keeps waiting until it is answered. Its notes
  go once it is pasted; one added or changed meanwhile stays. If it is not
  ready in two minutes or ends first, a toast says so and the notes stay.
  While it waits, Send review starts no second agent there. Copy review
  puts the same text on the clipboard, and is the only way when no agent
  runs and none is saved. The notes stay with the worktree, also
  while another one is selected, until sent or discarded, and go when the
  worktree leaves the list. They live in the window only: a reload or a
  quit drops them, since they quote the files. Files are never changed.
- A repository that was never set up for Timber shows a quiet prompt above
  the tabs, on one line: "<repository> is not set up for Timber. Setup is
  optional.", "Set up Timber", and "Not now". Where they do not fit, the
  buttons wrap below and the sentence is cut short with an ellipsis, so the
  prompt never takes more than two lines. The sentence's tooltip gives it
  whole with the longer explanation (Timber's defaults work; setup saves the
  editor, agent, setup scripts, and starting branch). The wizard's first
  step also says that the defaults work and what setup sets. The button opens the setup wizard: the choices of
  `timber setup`, one step at a time (where to save, editor, coding
  assistant, branch and remote and folder, scripts, copy ignored files, issue
  tracking), and a
  last step that lists them and shows the exact save command before Save.
  When Git tracks the `.timber.toml`, that step says Save changes it in
  the working tree, and Save passes `--edit-tracked` with no box to tick.
  It saves once, through Timber, as Settings > Repository does. Cancel
  saves nothing. The prompt goes once settings exist or it is dismissed.
  The wizard stays reachable after that: "Set up Timber" in the palette's
  repository section opens it for the selected worktree's repository, and
  a "Set up Timber" button beside Read again, in the File group of
  Settings, Repository and Settings, Machine, opens it in place of
  Settings. From Machine it starts on the machine defaults, as `timber setup --global`, and is titled "Set
  up Timber for this machine"; it opens from the selected worktree's
  repository, else the first that is there, and the button is off with a
  tooltip saying why when there is none, or when the repository shown in
  Settings, Repository is not there.
- With no repository yet, the workspace makes "Add repository" the first
  step.

## Dialogs

- The Quit dialog, when sessions are kept running (issue 171), says how many
  keep running and how many end, and has the buttons Cancel, "Stop all and
  quit", and Quit. When only kept sessions are running, Quit closes without
  asking. With none kept it is as before.
- Every dialog that runs Timber shows the exact command in its footer.
- A click outside a dialog, on its backdrop, closes it whenever Escape
  would, and does what Escape does there: Quit and the unsaved-file
  question keep things as they are, and Run chop goes back to its list
  from a chop's text being edited. Text typed in the dialog does not keep
  it open. It never closes while a command or a save runs, nor while
  Generate pull request's agent writes; Escape and Cancel decide there as
  before. A press that starts inside and ends outside, as when selecting
  text, or the other way round, is not a click outside. A dialog over
  another, such as a status hook's over Settings, closes alone.
- A dialog moves and resizes (issue 837). Dragging its title area moves it:
  the header, the title, and in Settings the section's head, but not a button,
  link, field, or label in them, so the mode switch of New worktree still
  switches. Dragging any edge or corner resizes it, and the pointer shows the
  matching cursor on hover. The edge takes a press from 6 pixels outside the
  box to 2 inside it, and a corner from 14 pixels along either side, so a
  scroll bar and the buttons at the edge still work. A press at the edge is
  not a click on the backdrop, so it never closes the dialog, nor does a drag
  that ends outside it; Escape, Cancel, and the focus trap are as before. A
  drag in a field selects text and does not move the dialog.
  - It stays in the window. The title area can never leave it: the dialog
    stays inside sideways and its top below the window's, its lower part may
    hang below the window, and the point it is moved by stays 20 pixels or
    more above the window's bottom, so it can always be taken there again.
    While it hangs, its top edge only goes up. A dialog never grows past the window's size.
  - It has a least size: 448 by 272 pixels, 493 high for the wizard, New
    worktree, Start work, Dispatch, and Plan, and 689 wide
    for Settings, each cut to the size the dialog opened at and to the
    window. The smallest app window, 480 by 320, always has room for the
    least size. A dialog is not shrunk to nothing.
  - What is in it reflows. Dialogs that fill the dialog's height give the
    footer the bottom, and what is between the header and the footer uses
    the room. When it is too small for everything, it scrolls, under a
    footer that stays at the bottom, and never cuts content off. Settings
    still scrolls its section alone, and the theme maker's two columns follow
    the section's own width, not the window's,
    so one column shows from a window of about 960 pixels or less at Settings'
    default size.
  - It opens at its default size, centered, every time, and nothing is saved.
    "Remember each dialog's size and place", in Settings, Layout, under
    Dialogs, is on by default. With it on (issue 838):
    - A dialog opens where it was left. Each kind of dialog remembers its own
      size and place, between openings and after a restart, for the whole app
      and not by repository. New worktree's modes are one kind, and so are
      Pull, Push, and Publish; New worktree and Start work are two. A kind
      nobody moved opens at its default. A dialog that was only moved keeps
      its place, and its size still follows its content. The size and place
      are saved as the drag ends, with nothing to press; a save that failed
      says so in a toast.
    - It is whole inside the window when it opens, also once content that is
      read later made it taller: a place remembered from a larger window, or
      with the lower part left hanging below it, is pulled back, and its size
      cut to the window. That is only shown. What is remembered changes when
      a person moves or resizes the dialog, so in a larger window it opens
      where it was left again. Moving it in a small window keeps the size it
      had before the cut.
    - A double-click on the title area puts the dialog back at its default
      size, centered, at once and for the next opening. It does nothing on a
      button, link, field, or label, and a click followed by a drag is a
      drag. With the switch off a double-click does nothing.
    - Turning the switch off keeps what was remembered, for when it is on again.
  - When the window changes size, an open dialog that was moved or resized is
    pulled back whole inside it, with its size cut to the window, and back up
    to the least size once there is room.
  - The command palette, Quick open, Search in files, and Run chop are
    pickers, not windows: they stay where they are, take no drag, and
    remember nothing.
- The submit button of a dialog that runs Timber keeps room for "Running",
  so the buttons beside it do not move while the command runs.
- A dialog fits its content (issues 1202 and 1485): it is as tall as what
  it shows, up to the window's height less a margin, so it shows no scroll
  bar where the window has room. Its buttons move up or down when what it
  shows changes, such as with New worktree's mode or workflow, a list that
  was just read, or a run's progress or failure. This holds for every dialog
  but the two below and the pickers. A size a person dragged it to is kept.
  - Past that height, what is between the header and the footer scrolls, and
    the title and the buttons stay in view. A failure or progress shows under
    the fields, and a long command over the buttons scrolls on its own; where
    all of them are long, they share the height. A long list, such as
    hundreds of files, scrolls with the fields, so what it puts at stake, as
    the branch a Done deletes or the sessions a Clean up ends, is said above
    it. A rebase's conflicted files scroll by themselves, so Resolve and
    "Open a terminal here" stay near them.
  - In a window of 540 pixels or less, the whole dialog scrolls instead,
    under buttons that stay at the bottom. Its title stays at the top too in
    a window over 400 pixels high; in a shorter one the footer can leave no
    room for both, so the title scrolls away.
- The setup wizard and Settings keep one height. People click Next through
  the wizard, so its footer buttons stay in place across steps, a run, and a
  failure, and only its fields scroll when taller. Settings changes what it
  shows with each section.
- The submit button is as wide as the widest label it can show, so the
  buttons beside it never move sideways.
- While the command runs, the dialog shows progress, its controls are
  disabled, and it cannot be submitted again. It cannot be closed either.
  Done and Clean up merged are the exceptions: their removals go on in the
  background, so Remove closes the dialog at once.
- A command that worked closes the dialog, if it is still open, and leaves a
  toast, such as "Worktree created", which disappears on its own.
- A command that failed keeps the dialog open with Timber's diagnostic, so the
  person can correct and retry. What the command printed sits in a details
  area that starts closed.
- Opening a dialog puts the keyboard in its first field, past anything in its
  header. A dialog with no field leaves it on its first button. A dialog
  whose command deletes work puts it on the button that keeps everything
  instead. After a run that failed, the keyboard goes back to the first text
  field, to correct it, or to the submit button when there is none.
- **Arena (Beta), a mode of New worktree:** the palette's New arena opens
  the dialog on it. A name or ticket key, the task, one or more groups of
  attempts (a tool with an optional model and effort, or a saved preset, and
  how many runs), and an optional start point. The tools are the agents the
  Timber found runs natively, by their names in Settings, Agents (Codex,
  Claude Code, Cursor CLI, and, with a Timber that lists them,
  Grok Build, OpenCode, GitHub Copilot CLI, Qwen Code, Amp, Pi, and
  Antigravity CLI), then "Manual (no agent)", then the presets. Amp is "Amp (one turn, no
  replies)", as in Timber's own picker, since Timber lists it as not
  interactive: it runs the task once in execute mode and ends, and its
  session then goes on as a shell with what it printed. A line under a
  group of Amp says so, and that Amp's models are written provider/name,
  such as openai/gpt-6-astra, which Timber refuses otherwise; a group of Pi
  says its model can name its provider, such as deepseek/deepseek-v4-pro.
  Antigravity CLI takes a model and an effort, as
  Codex and Claude Code do, and a line under its group says "Each
  Antigravity CLI attempt runs on your own Antigravity plan, through its own
  sign-in.", as does a group of a saved preset of it. Its plan limits stay where Plan limits shows them. The form has
  no field for other `agy` flags: Timber starts `agy` with only the model,
  the effort, and the task.
  Closing an Amp attempt's chip and choosing Start agent in Compare would
  run the task again, unattended, on the work of the first turn, so Compare
  and the arena's dashboard ask first (see Compare below, and the
  dashboard's tiles). The chosen
  tool's mark sits before its select, and a preset shows its tool's mark when that is one of these agents. Every tool
  takes a model. While the Model field has the keyboard, the models Timber
  knows for the group's tool (`timber __app-arena models <tool>`: Codex's
  cache, Cursor's, Claude's, and Antigravity CLI's own lists, then the repository's saved
  presets for that tool) are listed under the group's fields, the group's
  full width, each by its value and Timber's label, narrowed by fuzzy search
  over both as the person types, at most 50 rows at a time. Arrow keys mark
  a model and Enter takes it; with none marked Enter creates the arena, and
  Escape closes the list without closing the dialog. A click elsewhere, such
  as on Add a group or Create arena below the list, lands where it was aimed:
  the list closes once the press ends. The list is only a
  help: whatever is typed goes to Timber as it is, and the list says when no
  model it knows matches. Its last line says while the models are read,
  that a Timber without the action suggests none, why a read failed, or
  Timber's advice, such as Claude's note that effort levels are unknown. A
  tool's models are read once a dialog, the first time a group shows it
  once the tools are read, so a tool no group picks is never asked; the app
  keeps no list of models of its own. Effort is off, saying "Not for this tool", for one Timber
  cannot ask for an effort, and an effort typed goes when the group changes
  to such a tool. Until the Timber's tools are read, the first time the mode
  shows, only Codex, Claude Code, and Cursor CLI are offered; a group whose
  tool is then not offered takes the first one offered, without its model. When the Timber's tools cannot be read, a line
  under the groups says so, and only Codex, Claude Code, and Cursor CLI are
  offered. The footer shows the exact
  `timber arena new ... --no-editor --no-agent --result-file` command, with
  `<task file>` where the task goes: the task reaches Timber only in a
  private temporary file and never appears in a command. Under it, the
  `timber __app-arena launch` the app asks next, with a line above it that
  says whether the agents start: in the background, or not at all when the
  repository's "Start it by itself when opening a workspace" (Settings,
  Repository, Agent, Timber's `[agent] enabled`) is off, and both ways
  until Timber's settings are read (issue 781). While `timber arena new`
  runs, under the moving bar and "Creating every attempt's worktree", the
  time taken so far counts up ("0:07 elapsed"), as Timber reports nothing
  per attempt until it ends. Once every attempt is ready the dialog closes
  at once, without waiting for any agent, and the first attempt is
  selected. Then, in the background, each attempt with an agent gets its
  own session, one after another, started with exactly the command Timber
  gives. Those that do not start are named in one toast ("The agents of
  codex-1, codex-2 did not start in arena demo. Start each again with Start
  agent to see why."), and an attempt whose agent was started meanwhile
  with Start agent gets no second one; a shell opened there meanwhile does
  not count as its agent. The toast says "Their agents start in the background." With
  the setting off, no agent starts, the toast says so and why, and each
  attempt offers Start agent on its dashboard row and in Compare. Settings
  that cannot be read start the agents as before. A create that stopped part of the way starts no agent, says what Timber
  kept, and does not offer the same name again. The mode has no Agent
  field: each attempt starts its own agent as Timber says. The Name or
  ticket field suggests issues as New branch's Name does (issue 529): the
  same opening list, matches, keys, and quiet lines, from Timber's default
  tracker, else the only one set up, as the mode has no Tracker field. A
  pick fills the name with the key Timber reads as a ticket, `GH-42` for
  GitHub and `ENG-42` for Jira and Linear, as `timber arena new` takes no
  `github:42`, and fills Task with the issue's title, a blank line, and its
  link, which stays editable. A task the person wrote is kept; one an
  earlier pick filled is replaced. The list shows only while the field has
  the keyboard, so reaching the mode with the arrow keys on the switch
  leaves Task uncovered. A ticket key makes Timber start every attempt from
  the ticket's branch, such as `GH-42-show-header`, when one exists, as for
  a key typed by hand: an issue marked "Has a worktree" has one. With two
  or more such branches Timber refuses, names them, and asks for Start
  from, and the dialog shows that as the failure.
- **Compare (Beta):** opened by "Compare…" on the arena's dashboard. One row per attempt, from `timber arena pick <arena>
  --inspect --json`, shown in the footer: the agent's state in this app and
  Timber's, commits, committed and uncommitted changes against the arena's
  base, and untracked files as their own count. "Open in Changes" selects the
  attempt and shows its changes in the side panel; "Start agent" starts its agent when none
  runs. An attempt whose agent's chip sleeps, as after a restart, reads
  "Agent asleep" and counts as running, so Start agent is not offered and
  the task does not run again beside it (issue 791). For an attempt whose
  tool Timber lists as ending after its task (`interactive: false`, such as
  Amp), Start agent asks first (issue 774): the dialog becomes "Start Amp
  again in amp-1?", with the exact `timber __app-arena launch <arena>
  --attempt <label>` in the footer, "Amp runs the task again, for one turn,
  on this attempt's current work. Start it?", "Back to the comparison", and
  "Start Amp", which only its own button runs, as Keep's question. Back
  starts nothing. Compare reads Timber's tools once as it opens; until
  they are read Start agent cannot be clicked, and when they could not be
  read it starts at once, as for any other tool. The question goes
  away by itself when a session opens in the attempt meanwhile. The
  dashboard's Start agent asks the same on the tile (issue 940).
  "Keep this one" compares again, then shows the exact `timber arena
  pick <arena> --winner <label>`, which attempts it removes, which of the
  app's sessions it ends first (every one in the other attempts, agents and
  shells), and which it keeps open (the chosen attempt's), behind a button
  marked as deleting. Running agents never block the choice. After the
  pick each row says what happened to it (kept as the winner, removed,
  removed with its work saved under a ref, or kept by Timber with its
  reason), and the comparison and the list are read again.
- **New or open:** a name or sentence becomes a branch; pick the start point.
  One dialog, opened from the "+" of a repository and named after it, with a
  switch between "New branch", "Existing branch", and "Arena (Beta)" (see
  above). The dialog closes as
  soon as the worktree exists: setup scripts run afterwards in a "Setup"
  terminal in the worktree, where they can be watched, and never hold the
  window. When setup ends by itself, the Setup chip does not go dead: the
  same session goes on as the person's shell in the worktree's folder, as
  an ended agent's does, so they can type at once (issue 885). What setup
  printed stays above, followed by a dim line such as "Setup exited with
  code 1. This is now a shell in <path>." The chip becomes a terminal and
  keeps the name "Setup"; its tooltip says "Setup ended. Exited with code 1.
  Now a shell". A setup that succeeded leaves a plain terminal. One that
  failed keeps a crashed mark on its chip and row while the shell runs, and
  raises a "Setup crashed" alert as a crashed agent does, which an exited
  Setup chip did not do before. How setup ended stays on the session, so
  an agent that waits for setup still starts after success and is held back
  after failure. It counts as a terminal for the running counts and the
  quit warning, and after a restart it comes back as a Terminal. Closing
  the chip, removing the worktree, or quitting while setup runs ends it as
  before, with no shell, and if the shell cannot start, the session ends as
  before. `timber new` or `timber open` typed in one of the app's terminals
  does the same with a Timber that leaves setup to the app: the new
  worktree gets a "Setup" session first, with the workflow typed, then the
  agent or a shell, and the terminal it was typed in is free at once.
  Setup runs only in a worktree the dialog creates: "Existing branch" on a
  worktree that is already there, also one made with the CLI, only opens
  it and selects it, with no setup and no checkbox to run it again.
  "Existing branch" has a Base field under the branch, empty for the base
  Timber saves by default, with the placeholder "Timber's configured base"
  and the hint "Optional. Saved only for a worktree this creates: Timber
  refuses a base for one that is already there."; a typed base adds
  `--base <ref>`. Check out PR passes none, so Timber saves its default,
  and neither row is flagged "not from Timber".
  "New branch" and Start work share a Start from field (issue 847), empty
  for Timber's configured base, with the hint "Optional. A branch, remote
  branch, tag, or commit to start from instead." While it has the keyboard,
  and only then (issue 1203), the repository's local and remote branches are
  listed under it, as under Rebase's Onto: each by its name and "local" or
  "remote", narrowed as the person types. Arrow keys mark one and Enter or a
  click takes it, without submitting; Escape closes the dialog; Tab goes past
  the list. A picked local branch shows as `main` with the "local" marker and
  is given by its full ref; any edit drops the marker, and a typed `main`
  still reads as the local branch here. Any other text is taken as typed, and
  the list then says "No listed branch matches." When the branches cannot be
  listed it says so, and the field takes typed text as before. The hint, the
  inline error, and Sync base are under the list, and are scrolled into view
  with it. A click below the open list lands where it was aimed: the list
  closes once the press ends. Arena (Beta)'s Start from lists the branches
  the same way, with its own hint and no read of what was typed; Timber reads
  it, and fetches a picked remote branch itself. Once typing pauses, the
  app reads what the text names, from Git, without changing anything, and
  the hint says it: "Local branch main, checked out in <path>; 2 commits
  behind origin/main as of the last fetch.", "Branch release of origin. It
  is fetched first, ...", "Tag v1.0, as this repository has it, at commit
  a1b2c3d. Timber saves the commit as the base.", or "Commit a1b2c3d. ...".
  Text that names nothing shows an inline error under the field in red
  (`role="alert"`), such as "This repository has no branch, tag, or commit
  named relase.", and Create stays off. Create also waits while the text is
  still being read, so typed text never reaches Timber unread. The footer's command gives Timber
  only an exact name: `--base refs/heads/<branch>`,
  `--base refs/remotes/<remote>/<branch>`, or a commit's full hash, which
  is also what a tag or an abbreviated hash becomes, since Timber takes no
  abbreviated hash and a tag's commit is what it saves
  (Coding-M8s/timber#337). A remote branch, typed with its remote or
  named by only one remote, is fetched first, so it may be one never
  fetched before: the footer shows `git fetch --no-tags <remote>
  +refs/heads/<branch>:refs/remotes/<remote>/<branch>` on the line above
  `timber new`. When the fetch fails, offline too, nothing else runs and
  the dialog shows the failure with that command, since `timber new`
  fetches a remote base itself. One never fetched reads "Branch <name> of <remote>, not
  fetched here yet. ...", and a name Git would refuse as a branch name is an
  inline error. Tags are never fetched: a tag is as
  this repository has it. A tag or commit base is saved by Timber as a commit, shown as
  `Base a1b2c3d` as any commit base is (issues 19 and 192), and the Rebase
  dialog adds "A commit base has no upstream to follow: rebasing onto it
  again brings in nothing new." When Git cannot read the text, it goes to
  Timber as typed, as before, and Timber judges it.
  **Sync base:** when the text names a local branch that is behind its
  upstream on a remote, as of the last fetch, the field adds a line such as
  "Sync base fast-forwards main to origin/main.", the commands it runs, one
  per line, and a "Sync base" text button. The commands are `git fetch
  <remote>`, then, for a branch a worktree has checked out, `git merge
  --ff-only --no-autostash <upstream>` in that worktree, and otherwise
  `git fetch . <upstream>:refs/heads/<branch>`, which only fast-forwards
  and refuses a branch in use. A branch with commits of its own too reads
  "Sync base keeps the 2 commits only main has on
  backup/main-20261220-093005, then moves main to origin/main. Undo puts it
  back.": its commands add `git branch --no-track <backup> refs/heads/<branch>`
  first, then move it with `git reset --keep <upstream>` in its worktree or
  `git branch --force <branch> <upstream>`. The backup branch is named
  `backup/<branch>-<YYYYMMDD-HHMMSS>`, in local time. When the worktree that
  has the branch checked out has uncommitted changes, the button is off and
  a red line says "Sync base does not run while <path>, which has main
  checked out, has uncommitted changes. Commit or stash them first." Sync
  base asks first, "Run these commands?" with Sync base and Cancel, exactly
  when Pull asks in this repository (Settings, Pull and push); it adds
  no setting of its own, and Pull's hint in Settings says so. A toast says how it ended, "Synced main to
  origin/main.", and, when a backup was kept, "Its own commits
  are on backup/...", with an Undo text button whose tooltip names its
  commands. A toast with an action stays 15 seconds instead of 5. Undo moves
  the branch back to the backup's commit and deletes the backup, only
  while neither moved. When the move fails after the backup was made, the
  backup is deleted again, and the failure says so. It is offered only in this field: Base choice for an
  existing branch (issue 725) and Pull on the primary checkout (issue 340)
  are unchanged.
  When Timber created the worktree but stopped before setup, the
  dialog says so and offers "Run setup" instead of creating again. A
  Workflow field, None by default, lists the repository's workflows with
  their descriptions; a pick adds `--workflow <name>`, and the Setup
  terminal and "Run setup" repeat it. With no workflows there is no field,
  and a list that cannot be read leaves a short note. An Agent field, the
  repository's default agent, or the first saved agent whose executable was
  found, or None, starts
  that agent, by default beside setup without waiting for it, once the
  dialog has created the worktree. When Timber's agent settings that apply to the run
  say `wait_for_setup = true` (the workflow's agent table, else `[agent]`,
  also for an agent picked in place of the workflow's), the agent starts only once setup ended with exit code 0; after a failed or
  closed setup it does not start, and a toast says why and to use Run setup
  and then the "+" menu. Setup that does not start holds no agent back
  (issue 1406): the agent starts, and the pane says setup did not. The footer says which: "without waiting for
  setup", "once setup succeeds, as wait_for_setup asks", or, before the
  settings are read, both ways (issue 527). An agent that was not found is marked "(not
  found)", or "(cannot start)" for a relative path or a batch file on
  Windows that is not npm's launcher, and can still be picked; the hint then says it will not start.
  One that was found but says it is signed out is marked "(signed out)", and
  the hint of a picked one says "Codex says it is signed out."; it is
  picked and started as before. When its login is known, a quiet Sign in…
  under the hint opens the Sign in dialog (issue 348), which runs the login
  in the repository's primary checkout. Run puts the New worktree dialog
  aside, with everything typed in it, and chooses the login's session; the
  dialog shows again, as it was, once that session ends or is closed, with
  the mark asked again. Signed in and not known are not marked.
  The hint says when the picked agent is the repository's default. With none
  that can start, the repository's default missing, or before the app has
  looked, None is picked and the hint says why, naming the missing one. A
  workflow that sets an agent, or turns it off, sets the default instead:
  the Agent field starts on "The <name> workflow's agent (<command>)",
  naming the command it runs and none of its arguments, such as "The
  implement workflow's agent (claude-personal)", or on "None (set
  by the workflow)", and says so. Any saved agent, a multiplexer, or None
  can still be picked in its place (issue 769); the hint then says which
  starts and that the workflow's setup scripts still run, and the footer
  and the session's name follow the agent that starts. The workflow is
  the prompt, the agent the command. A Prompt field under Agent shows the
  workflow's prompt, read from its agent's arguments (the last one, unless
  it is an option or an option's value, such as `plan` in
  `--permission-mode plan`), and it can be edited (issues 769 and 1202).
  - With the workflow's own agent selected, the field shows only when the
    command has a prompt. An edit takes that argument's place for this run
    only, and `.timber.toml` is not changed; left empty, the agent starts
    without it. The footer shows the command as it will run. A prompt that
    starts with "-", which the agent would read as an option, says so under
    the field and keeps the submit button off while that agent would start.
    Unedited, the agent starts as Timber reports it then. An edit whose
    command has no prompt any more by then starts nothing, and says so.
  - With a saved agent picked in place of a workflow that sets a command,
    the footer shows the prompt, and it is sent to that agent with Enter
    once it is ready, as a prompt chop is. Left empty, nothing is sent. A
    multiplexer or None gets no prompt.

  Each workflow keeps
  its own pick and its own edited prompt while the dialog is open, and a
  workflow the list cannot
  look up yet leaves the field to the shared pick, as before, and a pick
  made then is kept as that workflow's own once the list says it decides.
  The dialog is
  600px wide and as tall as what it shows, up to the window's height less a
  margin, so a workflow's fields show without a scroll bar where the window
  has room; past that its fields scroll. The footer shows each command
  that follows under Timber's. The Name hint names
  the issue forms Timber links, `github:123`, `jira:ENG-1`, and
  `linear:ENG-1`; the app passes a typed name as it is, only trimming spaces
  around it, and Timber alone decides whether it is an issue (a picked issue
  is passed as its selector, below). In "New
  branch", a Tracker field under Name shows when two or more trackers are set
  up for the repository (GitHub with a GitHub remote, Jira with a site and a
  login, Linear with a login) and lists only those. It starts on "Default
  (GitHub)", named after Timber's default tracker, which passes the name
  unchanged. Picking a tracker turns a Name with the shape of its issue
  (`42`, `ENG-42`, or `eng-42` in any case) into `github:42`, `jira:ENG-42`,
  or `jira:eng-42` for this one creation, shown in the footer before it
  runs; Timber uppercases the key. A sentence, a branch name, or a name with
  a prefix already passes unchanged, and Timber's default tracker never
  changes. With Jira or Linear picked, a branch name shaped like a key, such
  as `fix-2`, reads as a key too; Default or `feature/fix-2` keeps it a
  branch. Linear is listed when its login is saved, but has not been tested
  with a real Linear workspace. While "New branch" shows, the open issues of the
  tracker picked there (or Timber's default, or the only one set up) that
  are yours or unassigned are ready when it opens: the app reads them
  ahead for the selected repository, a second after it is selected and
  again when they are five minutes old, and New branch shows those at once
  while it reads them again behind the list. Another tracker picked in the
  dialog is read when picked. Issues Timber says are someone else's are
  never suggested, since the list is of issues that are yours or
  unassigned, and issues whose assignee nobody can tell are.
  While Name is empty, as when the dialog opens, they list under it, your
  issues in the current sprint first, then your other issues, then
  unassigned ones, under a line such as "Open issues in GitHub, yours or
  unassigned, 23 issues" (with a "+", as "23+ issues", when Timber listed
  only the first 50 open issues). The list shows as soon as the first read answers and fills in as the
  others do, without moving the highlight off the issue it is on, with
  "Reading open issues" before. Typing filters the same issues at once on
  key prefixes such as `ENG-4` and title words such as `login`, case
  ignored: each with its key, title, and status, and "Has a worktree" when
  one already exists for it. Only when nothing listed matches, or the open
  issues were cut off or could not be read, Timber's search is asked too,
  once typing pauses, and its issues go under the ones already shown
  without moving them. Nothing is
  highlighted until an arrow key moves there, so Enter on typed text still
  creates. Enter or a click on a suggestion fills Name with the branch name
  Timber would generate, such as `ENG-42-fix-login`, and keeps the keyboard
  there to edit it (issue 1469). Under Name, "Linked to ENG-42" (`#42` for
  GitHub) in 12px `text2` has a "Remove link" button beside it, and the hint
  says what the name must start with. The footer shows `--branch` with the
  name and the issue after `--`. A name that lost the issue's ID says so in
  `error` under the link, and Create worktree is off. Editing a linked name
  lists and searches nothing; emptying it lists the open issues again, and
  picking another replaces the name and the link. Remove link leaves the text
  as a plain branch name and the keyboard in Name. When Timber gives no name,
  a pick fills in `jira:ENG-42` or `github:42`, with no link line. Escape closes the list
  and leaves the dialog open. Typing never waits for the list. Clearing
  Name brings the first list back without a second read. Picking and the
  arrow keys work there as for matches, but Escape with nothing highlighted
  closes the dialog, as it would without the list. The list covers the
  fields below Name while Name has the keyboard, and only GitHub issues of
  this repository are listed, since a project's sprint can hold others that
  `github:<n>` would not name. Nothing open that is yours or unassigned, or
  a failed read, shows a quiet line instead; with no tracker nothing shows. Offline,
  sign-in needed, or a Timber without issue search shows no list, only a
  quiet line under Name. Sign-in needed names Settings, Repository, Issue
  tracking for Jira and Linear, and `gh auth login` for GitHub. The dialog opens with the keyboard in Name, so
  typing at once fills it. Clicking another mode on the switch puts the keyboard
  in that mode's first field (Name, the branch field, or the arena's Name),
  unless New branch is offering "Run setup", which has none. Shift+Tab goes
  back to the switch, whose arrow keys change the mode and keep the keyboard
  on the switch, so the arrows go on through the modes. "Back to the form"
  puts the keyboard back in Name. A run that failed
  puts the keyboard back in Name, or on "Run setup" once the worktree
  exists.
- **Rebase:** the dialog leads with what decides the answer. First, when
  the list knows of modified or untracked files, a warning with how many:
  Timber refuses to rebase with them, and the dialog leaves that to Timber.
  Then a small picture, the branch, an arrow, and the base, over a sentence
  that says what moves, such as "Moves this branch's 4 commits on top of
  origin/main, which has 1 commit this branch does not." The numbers show
  only while Onto is the saved base, the only one they were counted against.
  Onto starts as the base Timber saved for the worktree. Its list shows every
  branch but the worktree's own until the person types, the saved base first
  and named "saved base", the one in the field checked. Each branch is listed
  by its name and marked "local" or "remote". A local branch picked from the
  list, or filled in as the saved base, shows as `main` with a quiet "local"
  marker at the field's right end, and Timber gets `refs/heads/main`, as the
  command shows. Any edit to the text drops the marker: a typed `main` means
  the remote branch, as Timber reads it, and a typed `refs/heads/main` is the
  local one. Set base and Set up with Timber have the same Base field. A line under it says
  what the field does when that is not plain: Timber chooses (empty), or
  saves the base given for next time. The warning about rewritten commits
  names the upstream, and the Force push it then takes, when those numbers
  say commits will move and some of them are there. Everything else is under "More about
  rebasing", closed. The command stays in full above the buttons.
- **Rebase, how it ended:** the dialog says how the rebase ended. One that
  stops on conflicts lists and counts the files, then offers two ways on,
  each in a box with its own button: "Resolve it yourself", with the two Git
  commands and a terminal in the worktree, and "Let an agent resolve it".
  The rebase is left paused for the person to finish or abort. What Timber
  printed is under "What Timber said", closed. The keyboard starts on the
  title, so a second Enter starts nothing. In the agent's box, "Resolve with
  <agent>" hands the conflicts to Timber: it opens a terminal in the worktree
  that runs `timber rebase --resolve -- <worktree>`, shown above the button,
  and closes the dialog. Timber makes a recovery backup of the worktree (listed
  in Settings, Backups), starts its configured `[agent]` there with its own
  instructions, and asks before it continues the rebase. An optional "Note
  for the agent" field above the button adds `--resolve-note=<note>` with the
  text as typed; left blank, the option is left out. The button names
  Timber's `[agent]` for the repository, and reads "Resolve with AI" and is
  off, with the reason as its tooltip and under the buttons (but while the
  settings are only being read), while Timber is not ready, and while its
  settings are read or when they cannot be. A note longer than Timber takes
  (4000 characters) turns it off too, with that reason. While Timber still resolves there, a second click shows
  that session instead of starting another.
- **Send to agent (issues 779 and 1181):** "Send to agent…" is always there,
  next to "Resolve with <agent>", so the conflicts can go to an agent that is
  already running. The line at the top of the box says how the two differ,
  each button's command is shown above them, and the one note serves both.
  Send is off only while Timber is not ready or its settings are being read,
  with its own reason; settings that cannot be read turn off only Resolve.
  When the repository's `[agent]` has no
  `resolve_handoff`, or there is no `[agent]` at all, Timber cannot
  resolve, so Send is the only button. A line above the note
  says why, with a link to where it is set, at the scope whose `[agent]` is
  in effect: Settings, Agents, Rebase conflicts for the handoff (the
  repository's own group when it has its own `[agent]`), or Coding
  assistant with no `[agent]` (the repository's, when it turns it off or
  has its own). Cancel in the Send dialog, or closing that Settings, opens
  the paused Rebase dialog again with its files and note. The command shown for Send is Timber's backup, `timber backup create --paused-rebase
  --result-file <temporary file> -- <worktree>`, and the note has no
  length limit of its own there: it goes into the prompt as typed, and the
  field never cuts it. The button
  opens the Send dialog that reviews use, titled "Send rebase conflicts":
  the agents running in the worktree or a new one, the prompt exactly as it
  will be pasted, and the backup command again, with no Copy. The prompt
  lists each conflicted file, quoted, says to resolve and stage them, and
  says not to run `git rebase --continue`, `--abort`, or `--skip`, or
  commit, then the note. Send runs the backup first; if Timber refuses it
  or fails, nothing is sent and the dialog says
  why with what Timber printed. Once the backup is made, the prompt is
  pasted with no Enter, or the new agent starts and gets it once ready, and
  the toast names the backup. Sending again from the same dialog after a
  failed paste uses the backup already made.
- **Settings, Agents, Rebase conflicts (issue 779):** "Resolve rebase
  conflicts as" (Not set, Claude, Codex, Cursor, Wrapper) for the machine,
  and under it for one repository (the one Settings was opened for, else
  the selected worktree's), each read and saved through Timber with its own
  Save and the exact `timber __app-config apply` command, as Timber's
  groups are. Only `[agent].resolve_handoff` changes; Not set leaves it
  out. A value the app does not know shows as saved. The machine's choice
  is off with no coding assistant on the machine, and a repository's is off
  when it has no `[agent]` of its own, saying it takes the machine's and
  which handoff that is. A `.timber.toml` that Git tracks needs the
  say-so before Save, and the group says older Timber releases refuse the
  key there. While Timber reads, when it cannot (with Read again), and with
  no repository, the group keeps its heading and says so in its panel. The
  Rebase dialog's link opens Settings at this group, with the focus on the
  scope in effect, also when its read failed.
- **Merge in** (issue 1629): the dialog is Rebase's, smaller. First the
  warning about modified or untracked files, then the picture with the arrow
  from the base to the branch over its sentence, the "Merge in" field, and
  that it adds a merge commit, that existing commits keep their IDs, and that
  no force push is needed. A branch with no commit of its own is told it
  moves forward to the base. A branch that has already diverged from its
  upstream is not told that it needs no force push. A merge, a move forward,
  and an up to date branch close it with a toast; a refusal or a failure
  stays with Timber's reason. A failure says a merge can still be in
  progress and offers "Open Changes". Conflicts list the files, say to
  resolve them in Changes and press Continue or Abort there, and offer "Open
  Changes" and "Open a terminal here".
- **Rebase's hint** (issue 1629): while another worktree is built on the
  branch, the Rebase dialog says "Other worktrees are built on this branch."
  with a link, "Merge in <what Onto holds> instead?", that opens Merge in
  with it. Rebase stays.
- **Set base:** a Base field filled with the saved base, with the
  repository's branches as suggestions, and the exact `timber base --set`
  command under it. It says that only Timber's record of the base changes,
  never the branch or files, that a remote branch is checked over the
  network and compared with only once fetched, and that a commit is given
  by its full hash. Saved metadata Timber cannot use shows as a warning. A refusal
  stays in the dialog with Timber's reason and what was typed.
- **Restore backup:** the backup's branch, age, source folder, and ID, and
  the folder for the new worktree, by default beside the primary checkout.
  Says that the branch is `recovery/<id>`, that changes come back unstaged
  or untracked, that ignored files come back too except from a backup of a
  paused rebase, and that nothing runs. A partial restore
  says what is left, not to use it, and shows Timber's cleanup commands as
  text.
- **Delete backup:** "Delete backup of <branch>?" with Keep as the default.
  When the backup changed since it was chosen, only Close. A partial
  deletion shows what is left and "Delete again".
- **Remove leftover:** "Remove the leftover of an interrupted backup?" with
  Keep as the default: the entry's name, Timber's reason, that it cannot be
  restored and can hold copies of ignored files, and the exact command. When
  Timber no longer offers to remove it, only Close. A partial removal shows
  what is left and "Remove again", or only Close when nothing is.
- **Done:** one name for the action. "Done" is the entry that opens the
  dialog, in the command palette and both menus ("Done…" in the More menu,
  whose entries that open a dialog all end so), and "Remove" is its verb
  everywhere after: the title, the button, progress ("Removing <name>"),
  toasts ("Removed <name>"), and tooltips. "Delete" is only said of what
  stops existing with the folder, its files and its branch. The dialog
  leads with a plain sentence, "Removes this worktree's folder from this
  computer.", then the folder, and its exact Timber commands stay in full,
  smaller and dimmed under a "Timber command" label, the preview's above
  Preview again and the removal's above the buttons. The title says what is
  at risk: "Delete anyway?" with Keep as the default only when modified or
  untracked files would be lost; for commits that may be only on the
  deleted branch, "<branch> was never published", "The upstream of
  <branch> was deleted", or "<branch> has 1 commit not on <upstream>", with
  Cancel; otherwise "Remove <name>?", which it also is until the preview
  arrives. When the preview expires is said only once it has. The ignored
  files option reads "Stop if there are ignored files (don't delete them)".
  Remove closes the dialog: the removal goes on, the
  worktree's row says "removing" and its actions are off, and a toast says
  how it ended. A failure stays on the row, or in the repository's group
  once the worktree left the list, with Details to read it.
  The branch's review (issue 688): only the pull request's author
  (`viewerIsAuthor` from `__app-pr`, read once as the dialog opens) gets a
  "Delete the review for everyone" switch under the branch line, with
  "Removes the branch's review from the review remote, with every
  reviewer's decisions, for everyone." under it. It starts as Settings,
  Repository, Reviews, "Delete my review on Done" says: with "When the PR
  merged" it is on only when the pull request merged, with "Always" on
  whatever its state. On with the pull request merged is plain `timber
  done`, Timber's own rule; on otherwise is `--delete-review`; off is
  `--keep-review`. "Keep the local branch" turns it off and disables it
  ("Keeping the local branch keeps its review too."), since Timber deletes
  a review only with its branch. Anyone else, an author that is not known
  (an older Timber, a Bitbucket token that cannot read the signed-in
  account, a lookup that failed or has not answered),
  or no pull request gets no switch, always `--keep-review`, and one quiet
  line: "The review stays on the remote for its author." A detached
  worktree has no branch, so no review: it gets neither, and still passes
  `--keep-review`. With "Always" and a pull request not merged, the first
  preview asks `--delete-review`, which Timber refuses when the repository
  has no review remote; the dialog then shows Timber's reason, and turning
  the switch off previews again with `--keep-review`. The preview's
  remote line says what becomes of the review: nothing on a remote is
  touched; it is deleted for everyone; or it is, if your pull request
  merged the branch's last commit; or Timber's setting keeps it. The toast
  after Remove adds the done record's outcome: "Review deleted for
  everyone", "Review kept: <reason>", or, as the failure's first words,
  "Couldn't delete the review: <ref>". A review kept on request or not on
  the remote adds nothing. A reason never names GitHub alone where
  Bitbucket also applies (issue 727). Offline, sign-in needed, and a failed
  pull request lookup add "Timber says:" and Timber's words, which name the
  host and the fix.
- **Clean up merged:** every linked worktree of one repository whose pull
  request merged, previewed with Timber's defaults, as Ready or Skipped with
  the reason. Reviews (issue 1183) follow "Delete my review on Done" for each
  repository, as Done does: above the Ready title, one "Delete my reviews
  for everyone" switch, with "Permanently removes the review of each
  worktree below that says so, with every reviewer's decisions, for
  everyone. Off keeps every review." under it. It starts on, and is not
  shown when no row has a review it could delete, such as when the person
  opened none of the pull requests. On, a row whose pull request the person
  opened is plain `timber done`; every other row, and every row once it is
  off, is `--keep-review`. Flipping it previews every row again, and the
  preview commands show each row's flag. A Ready row that may delete its
  review says so in the error color, in the Done dialog's words: "If your
  pull request merged this branch's last commit, the review <ref> on
  <remote>, with every reviewer's decisions, is deleted for everyone after
  the branch is. Otherwise it stays." While a ticked row does, the foot says
  "Nothing else on a remote is touched. Only the reviews of ticked
  worktrees that say so above are deleted."; otherwise "Each branch's review stays on the remote. Its
  pull request's author can delete it from Done, or from Settings,
  Repository, Reviews." The toast at the end adds "Review not deleted:
  <worktree> (<reason>)." for each review that was to go and did not. Files or commits that would be lost, except under a deleted
  upstream, make a row Skipped, with Open Done for its own dialog. Running
  sessions do not: a Ready row with sessions says "A session is running in
  it. Removing it ends the session and everything running in it first." (or "2
  sessions are running in it. ..."), and above the rows the dialog says
  "Remove ends 3 running sessions in the ticked worktrees, and everything
  running in them, before each worktree is removed. They stay ended if a
  removal fails." The sessions end, and their processes exit, before Timber
  runs (issue 1367). A Ready row with
  a deleted upstream says that commits only on its branch go with it.
  Each Ready row has a box, ticked by default, with Select all and Select
  none beside the Ready title. Only ticked rows are removed: Remove reads
  "Remove 2 worktrees" for the ticked count and is off at none, the total
  of sessions counts only ticked rows, and one `apply` per ticked row shows
  before Remove.
  Remove closes the dialog and the removals run one at a time; queued rows
  say "waiting to be removed", each ends as for Done, and one toast sums
  the run up.
  For a group (issue 690), one dialog, "Clean up merged worktrees in Shop",
  holds a section per repository with candidates, named and in sidebar
  order, each with its own Ready and Skipped rows as above; repositories
  without candidates, or whose folder is missing, are not listed. Select all
  and Select none, the one review switch, the Ready count, "Remove N worktrees", the sessions total,
  and the `apply` commands cover every section. Removals run one at a time
  across all repositories, with one toast per repository. A repository that
  leaves the list or loses its folder while the dialog is open drops its
  section, and the dialog closes once no section is left.
- **Settings, Repository, Reviews** (issue 688), under Timber's groups:
  "Delete my review on Done", "When the PR merged" (the default) or
  "Always", for this repository, kept in the app's settings and saved as it
  is chosen. It sets where the Done dialog's author switch starts, and what
  the one switch of Clean up merged and picked worktrees deletes, and its
  hint names all three. It never applies to anyone but the pull request's author. Below it, "List my
  reviews" (then "Read again") runs `timber review list --json`, which
  fetches every review to count its rounds, so nothing is read until asked.
  Only reviews whose pull request the signed-in login opened are listed,
  each with its branch, "PR #12 merged", its rounds, and "Delete for
  everyone…". That asks first in the card: the branch, the review remote,
  that it deletes every reviewer's decisions for everyone and cannot be
  undone, and `timber review delete --branch <branch> --yes --json`, with
  Cancel and "Delete for everyone". The list is read again after every
  outcome, and a refusal or failure shows Timber's words.
  Each review also has a box, none ticked at first, with Select all and
  Select none above the list, and "Delete 3 reviews…" for the ticked count,
  off at none (issue 1184). That asks once for all of them: every branch
  with its command, and the same warning. They are deleted one after
  another, "Deleting review 2 of 3" says how far it is, and the ticks and
  delete buttons are off meanwhile. One that fails does not stop the rest:
  at the end a line counts them, with each problem's branch and reason
  below it, and the list is read again once. Closing Settings does not stop
  the run. A toast says how it ended, and opening Settings again shows where
  it stands or how it ended, until "Read again" or the next deletion. One
  that was refused or failed, or whose answer the app did not get, is
  called "not confirmed deleted", since the review may be gone. With no authored
  reviews, or authors that could not be read, the list says why, in words
  that name GitHub or Bitbucket, never GitHub alone (issue 727), followed by
  Timber's own, and offers nothing to delete. "Only a review's PR author
  can delete it." stands under the list.
- **Settings:** sections for editor, agents, chops, notifications, fetching, pull, Jira, setup scripts,
  pre-done scripts, starting branch, remote, worktree folder, and layout.
  Presets where they help, but every value is editable free-form, and every
  section has Save.
  Settings, Agents has a "Show plan limits" switch on each row whose agent's
  limits can be read (Claude Code, Codex, Cursor, Antigravity CLI, and
  OpenCode),
  under its Sign-in and Status lines, on by default and saved with the
  section. Off, that
  agent's client is never asked and its reading leaves the readout at once.
  Turned on again within 5 minutes of its last question, it is left out of
  the readout until those 5 minutes have passed, since its client is asked
  at most once in 5 minutes. Rows that run the same executable with the
  same config folder are one account: it is asked while any of them has
  its switch on.
  A wrapper, such as a `claude-personal` script with Claude Code picked, is
  never run: with a Config folder set it has the switch, and Claude Code's
  own `claude` is asked with that folder, the account the wrapper signs in
  to; without one it has no switch.
  A Cursor row's switch says it asks Cursor with the API key below. In the
  card of the first row that runs Cursor, under that switch, "Cursor API key
  for plan limits"; while a key is saved but no row runs Cursor, it shows in
  a last group, "Plan limits" ("Keys saved for agents that no row runs
  now."), so it can still be removed: a password field and "Save key", which saves at once, apart from
  the section's Save, and empties the field; once saved, "Key saved." and
  "Remove key", which clears Cursor's reading from the readout at once. A
  key with spaces or line breaks is refused with a message, and the saved
  one stays. Its hint says where to make a key (Cursor's dashboard, under
  Integrations, User API Keys), that it is kept in your system keyring, or
  in a file only you can read when there is no usable one (Settings, About
  says which), and sent only to Cursor, and
  that the app never reads Cursor CLI's own sign-in. Cursor has one key,
  so all its rows share one reading, under the first row's name.
  OpenCode's row and key field are the same, as "OpenCode API key for plan
  limits". Its hint says OpenCode has no command that prints its plan limits, that the
  key is a personal key made in the OpenCode Console (opencode.ai/console)
  of an account with OpenCode Go, and that turning off Show plan limits on
  its row shows none, for people who run OpenCode with another provider's
  key. Each key field's hint starts "<agent> has no command that prints
  its plan limits, so the app asks <vendor> for them with an API key you
  make in" where to make it.
  Settings, Agents gives each row's card a second line under Name and
  Command:
  Agent, a picker 280px wide whose first choice, "Detect from command",
  names what it detected in parentheses, says "not recognized", or, for a
  name other programs install too such as `agent`, "known once it
  starts", then every agent the app knows; and Config folder, with the agent's folder
  variable named beside the label (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`,
  `GROK_HOME`, `CURSOR_CONFIG_DIR`) and
  its default as the placeholder ("Default: ~/.claude"), shown only for an
  agent that keeps its conversations in a folder. A row with a folder says
  "Starts with CLAUDE_CONFIG_DIR set to this folder, and goes back to its
  conversation from there after a restart.", or only the first half when
  its arguments start it as typed. A row whose command is not
  recognized says "Not recognized from its command, so it starts fresh
  after a restart. Pick its agent to go back to its conversation." A
  folder that is not a full path or `~/` is refused under the row: "The
  config folder must be a full path or start with ~/." "How the command is
  read"
  adds: "Agent says which agent the command runs, for its mark and for
  going back to its conversation after a restart; Detect goes by the
  executable's name. Config folder is where that agent keeps its
  conversations."
  A command that starts with `env` and its variables, such as
  `env CLAUDE_CONFIG_DIR=/home/me/.claude-personal claude`, is read as the
  agent it runs (issue 659): Detect names that agent, the hint says it goes
  back to its conversation, and its chip's executable is `claude`, not
  `env`. The command shown before it runs is what runs, with the app's
  words right after the agent's executable:
  `/usr/bin/env CLAUDE_CONFIG_DIR=/home/me/.claude-personal claude
  --session-id <uuid>`. Its conversation is looked for in the folder its
  variable names, which wins over the row's Config folder, as `env` sets it
  last; a row whose Config folder differs says "Its command sets
  CLAUDE_CONFIG_DIR with env, which wins over this folder." No shell runs,
  so a value such as `~/.claude-personal`, or a relative one, is passed as
  typed; the app looks in the default folder and the agent starts fresh.
  Such a row with Detect gets no plan limits, sign-in, or text, which ask
  the executable, `env`, without its variables. An
  `env` option before the program, such as `env -i claude`, or a program
  that is not an agent, runs exactly as typed and starts fresh after a
  restart, as before.
  Under the line that says where it was found, a saved row whose agent is
  known and found gets a Sign-in line (issue 347), in the status line's look:
  "Sign-in  Signed in, says claude auth status --json.", with the command
  that was run; "Sign-in: Signed out, says codex login status." in the error
  color; or "Sign-in  Not known." and why, such as "The app knows no command
  of Grok Build that says.", "codex login status took longer than 5
  seconds.", "codex login status gave an answer the app does not know.", or,
  for a wrapper, "The app does not ask claude-work, as it is not named
  claude." A row being edited, not found, or not asked yet has none.
  A row whose agent's login is known (issue 348) gets a quiet Sign in… on
  its Sign-in line while it is signed out, or not known because the app
  knows no status command, it took too long, or its answer was not known:
  beside a quiet line, and under the error line when signed out. Not for a
  wrapper, a key that is set, or a command that could not start. It opens
  the Sign in dialog over Settings, titled "Sign in to Codex", with the
  exact login in a command box ("codex login"), "Runs Codex's own login in
  a new session in <worktree>. Answer its questions there, and finish in
  the browser if it opens one.", and a quiet note that the app keeps no
  token, key, or anything the login prints and asks again once the session
  ends; Run and Cancel. Run closes Settings and chooses a session named
  "Sign in to Codex" in the selected worktree, or the first repository's
  primary checkout. With no repository, Sign in… is off, and a hint says
  "Add a repository to sign in from here: the login runs in a session in
  one of its worktrees." The session shows how the login ended and stays
  ended, as a Timber command's does; whether each agent is signed in is
  asked again at once.
  A saved row whose agent is known gets a status line under its other
  lines (issue 350); a row being edited shows none until it is saved. An
  agent that reports through OSC 7501 says "Status  Reports working, needs
  you, and done itself." (the states it reports). An agent with a status
  hook (Cursor CLI, and OpenCode 1's plugin) says, after the label "Status hook" in
  `--text-2`: "Off. Its sessions show only running or exited." with a
  quiet Turn on…; "On, in ~/.cursor/hooks.json. Reports working and done;
  not needs you." with Remove…; or, in the error color, "Status hook changed: <why>
  Checked against <version>. The app does not rewrite it." with Show what
  differs… and Remove…, or "Status hook broken: <why> Fix it by hand, then
  open Settings, Agents again." with no button. When the app does not write
  the file (a link, not writable, comments), the line says why and offers
  Show the entries to add… or Show the entries to remove…. An agent that
  cannot report, or one not known, shows no line, and on Windows, where
  hooks are not built yet, a hooked agent shows none either. A Broken hook
  whose entries are there, as when only the script is missing, offers
  Remove…; a Changed one whose entries are as written but whose script is
  not offers only Remove….
  Each button opens a dialog over Settings, 760px wide at most, that shows
  the exact text in full, each block under a small `--text-3` label and
  scrolling sideways inside its own box: "Turn on the Cursor CLI status
  hook?" (what it does, the file and whether it is new, the entries added,
  and the whole script; Cancel and Turn on), "Remove the Cursor CLI status
  hook?" (the entries removed; Cancel and Remove, in the danger style),
  "Add the Cursor CLI status hook by hand" (the entries and the script;
  Cancel, Copy, and Done, which puts the script in place), "Remove the
  Cursor CLI status hook by hand" (Close and Copy), and "The Cursor CLI
  status hook changed" (the entries as they are and as the app writes
  them; Close and Remove…). Cancel has the keyboard first; Escape closes
  only the dialog, never Settings; a problem shows in the dialog, which
  stays open; focus goes back to the row's button when it closes.
  OpenCode's hook is a plugin file of the app's own (issue 353), so its
  line and dialogs say "plugin" and "file" where Cursor's say "entries":
  "On, in ~/.config/opencode/plugins/timber-app-status.js. Reports
  working, needs you, and done.", by
  hand Show the plugin to add… and Show
  the file to delete…, and "Remove deletes the app's plugin, or fix it by
  hand" for a Broken one. Turn on shows the file and the whole plugin, one
  block. Its note, and the Off line after "Off.", say "Only OpenCode 1
  needs the plugin, and without it those sessions show only running or
  exited. OpenCode 2 reports its status itself and does not load it." A hook
  the registry marks as never run would end its note and its On line "Not
  yet checked by running <agent>."; none is now. Remove shows the file it deletes and says
  "Your other plugins stay as they are."; by hand, the plugin to save
  (Close and Copy, no Done, as there is no script) or the file to delete
  (Close); what differs shows the file now and as the app writes it.
  Settings, Notifications says: "Agents that do not report their status
  themselves need a status hook, turned on in Agents.", with an Agents
  button under it.
  The dialog keeps one size. The list down its side, each section with an
  icon, groups them under Appearance, Workflow, Activity, and Timber, with
  About on its own at the foot. The groups read as headings (issue 660):
  12px, semibold, in the main text color, in capitals, with 16px above
  each. A group's sections are set in 10px beside a thin rule in the line
  color, and the chosen section thickens its stretch of the rule. In a
  narrow window the list is a row of sections, with no headings, indent, or
  rule.
  A search field sits at the top of the list, under "Settings": "Search
  settings", with a magnifier and a key hint at its end, Ctrl F (⌘F on
  macOS), which reads Esc once something is typed. It finds section names,
  the list's group names, the headings of the groups in a section (such as
  "Background fetching" or "Issue tracking"), and setting labels, in every
  section, Timber's Machine and Repository included. Case is ignored and
  every typed word must be found, as in the app's other filters; a setting
  needs one of the words in its own label, and the others may be in its
  group, section, or the list's group, so "timber" finds Timber's sections
  without every setting in them. While something is typed, the results
  take the list's place: a count ("4 results"), then a row each, sections
  first, with the section's icon, the label with the typed words in bold
  and underlined, and its place under it, such as "Activity › Fetching" or
  "Timber › Repository › Issue tracking". The first is active; Down and Up
  move, keeping the active one in sight, and Enter or a click picks one. A
  screen reader hears the count as it changes. Picking clears the search, shows
  the full list with that section chosen and in sight, and scrolls the
  setting to the middle of the section with the keyboard on it; a section
  gives its entry in the list the keyboard. A setting shown only in some
  states, such as Jira's fields with another tracker chosen, shows its
  group instead. A disabled setting, such as the interval while
  background fetching is off, is scrolled to, and the keyboard goes to the
  next control in its field, or else to its section's entry.
  While a section saves, a result in another section is dimmed, says
  "Another section is saving" in its tooltip, and does nothing, as the
  list's other entries are disabled. A section's link to another section,
  followed while results show, clears the search too. No
  match says "No settings match", with nothing to pick. Ctrl+F (Cmd+F on
  macOS) anywhere in Settings focuses the search and selects what is in
  it, except in a shortcut field, which is setting a key, and in a dialog
  over Settings. Escape in the search clears it and gives back the full
  list; Escape with it empty, or with the keyboard elsewhere in Settings,
  closes Settings, as before. Focus still starts
  on the chosen section's entry.
  A section opens with its title and what it
  is for, sets its settings in one panel a row each, shows a choice of a
  few as chips and an on or off setting as a switch, and keeps its Save in
  a bar along the bottom while the rest scrolls.
  Settings layout rules (issue 588), for a section with more than one kind
  of setting; About, Agents, Chops, Editor, Executable, Fetching, Layout,
  Machine, Notifications, Phone, Pull and push, Rendering, Repository, Shortcuts, Tags,
  Terminal, and Theme follow them, and each other section adopts them in
  its own issue:
  - Settings that belong together are a group (`SettingsGroup` in
    `SettingsSection.tsx`): a heading in sentence case, then a short
    description in the hint color, a line or two at most. A screen reader
    hears it as a group named by the heading and described by that line.
  - A group's settings sit in a panel of their own (`SettingsRows`), a row
    each with a hairline between, as a section without groups sets its
    settings. A section with groups stacks them 28px apart, with no panel
    around them all.
  - A list of things, such as agents, themes, or chops, is a card each
    (`SettingsCard` in a `ul.settings-cards`): the item's fields on top, and
    how it stands below a hairline on a faint fill. What is wrong with a
    field stays with the fields. The list's Add buttons sit above the
    first card.
  - Hints stay short and sit under what they explain. Longer text that
    explains how something is read goes behind a disclosure.
  - The order on screen is the keyboard order: no group or field is moved
    by CSS.
  - In a section where some groups save on their own (issue 1182), the
    groups its Save covers come first. The Save bar stays in view while they
    scroll and rests under the last of them, with what it saves in words.
    The groups that save on their own follow it, outside its form
    (`SettingsSection`'s `after`).
  Settings, Agents has nine groups, in this order: "Your agents" ("The
  executable first, then its words, as you would type them. Nothing is
  added to it.", then "How the command is read" folded, the Add buttons,
  and a card per agent, with Name, Command, and Remove, then Agent and
  Config folder, and below them the command it runs, where it was found,
  Sign-in, its status hook, Show plan limits, and, in the first card of an
  agent read with a key, such as Cursor or OpenCode, that agent's API key); "Sessions" (Put idle agents to sleep); "Writing text"
  (Generate text with); "Per repository"; "Plan limits" (only a key
  saved for an agent no row runs); "Agent skill" (issue 687); "Agent
  reviews" (issue 775: "Agents write reviews as Timber reviews" and
  "Publish agent reviews without asking", switches saved as they are
  clicked); "Rebase conflicts"; and "Rebase conflicts in this repository"
  (issue 779, each with its own Save). "Too many agents" shows under the
  cards. A group with nothing to show is left out. The section's Save
  covers the first four and says so: "Saves the settings above, from Your
  agents to Per repository." The others save on their own, under it.
  "Agent skill" says "A short skill that tells coding agents to make and
  open worktrees with Timber, so the app sees them. Timber writes it to
  each agent's skills folder in your home folder, and to the Config folder
  of each Claude Code agent in the list." It lists each folder from
  `timber skills status --global --json`, run once more per Claude Code
  Config folder (issue 776): the label ("Shared folder", or the agents
  that read it, such as "Claude Code", and "Claude Code (<folder>)" for a
  row's Config folder) in `--text-2`, then "Installed.", "Not installed.",
  "Not installed. <agent> was not found, so Install skips it.", "Not
  installed. The folder <folder> does not exist, so Install skips it.", or, in the error color, "From an older Timber. Update
  replaces it." or "Changed by hand, or not written by Timber, so Timber
  leaves it alone."; the shared folder adds "Read by <agents>."; the path
  is under it, in code. Then each button with the commands it runs above it
  (`timber skills install --global` or `timber skills remove --global`, and
  one more line, `CLAUDE_CONFIG_DIR=<folder> timber skills ...`, or on
  Windows `$env:CLAUDE_CONFIG_DIR = '<folder>'; timber skills ...`, per
  Config folder; named "Commands <label> runs" when there is more than one):
  Update when a stub is from an older Timber, else Install when a found
  agent's is missing, and Remove when a stub Timber wrote is there (an
  edited one Timber leaves alone). While one runs its
  label says Installing…, Updating…, or Removing…, and every button waits.
  What Timber said shows under the buttons, and a failure shows as every
  Timber failure does, with its command. After an app update that bumps
  the bundled Timber, an outdated stub adds one line above the list,
  "Timber was updated to <version>, and the agent skill is from an older
  one. Update it to match.", never a dialog. A Timber without `skills`, or
  none ready, hides the group and says nothing; the Timber section says
  what is wrong. A status that cannot be read shows "Could not read the
  agent skill" with the command, and no buttons. The group is read again
  each time the section shows, and when the saved agent rows change.
  Settings, Layout has eight groups, in this order: "Window" (Sidebar side,
  then Side panel side, then Side panel order, then Agent status, then Zoom, then Review text size), "Worktree
  rows" (Group worktrees by tag, then Sort worktrees by, issue 1635, both
  saved as they are clicked), "Plan limits" ("Where the limits
  show": in the title bar or at the foot of the sidebar, and "Usage colors", with one picker for each
  range and "Restore default colors"), "Files" (Show ignored files),
  "Changes" (Show commit details on hover, issue 1214, on by default and
  saved as it is clicked),
  "Issues board" (Show the new worktree after Start work, issue 701),
  "Workspace" (Copy text when it is selected, issue 415, on by default,
  then Copy text when it is selected in file tabs, issue 997, off by
  default and disabled while the first is off), and "Dialogs" (Remember
  each dialog's size and place, issue 838, on by default). The
  colors take effect and save as they are picked. Restoring the defaults
  makes the ranges follow the active theme again. A custom color with too
  little contrast stays on the meter fill, and the percentage uses the
  theme's text color. Layout's
  description is one sentence. Each choice follows what is saved until the
  person changes it, and again once it is put back to what is saved, so a
  zoom the zoom keys save while Settings is open is kept by a later Save
  of another choice.
  Settings, Tags (issue 590) has three groups: "Tags" (Add tag, then a card
  per tag in a list named "Tags", then the note on removed tags),
  "Worktree colors" (issue 1414: Full color, the default, or Left edge only,
  with a note that the phone has its own choice), and
  "Merged worktrees" (Merged worktree name, in a panel of its own). A tag
  just added takes the keyboard in its name, so its card, under the others,
  comes into view. One exception to the keyboard order: a tag's color
  picker comes after Custom for the keyboard but shows on a line of its own
  under the tag's name, as it did before (issue 531).
  Settings, Theme (issue 591) has two groups: "Appearance" (Use, then the
  theme cards, in a panel of their own) and "Your themes" (Start from, New
  theme, and Import a theme file, with what the last action came to under
  them, then a card per theme of the person's own, each with Edit,
  Export, and Delete). The theme maker has three:
  "Details" (Name, then whether the theme is dark or light), "Contrast"
  (the level, then the check), and "Colors" (one row per color group).
  The maker's groups sit in its fields column beside the previews, so a
  section counts as grouped when a group is anywhere in its fields.
  Settings, Terminal (issue 592) starts with five groups: "Appearance" (Font, Text
  size, then Cursor; open terminals change their look as soon as you save),
  "Copy and paste" (issue 901: a checkbox "Copy and paste with Ctrl+C and
  Ctrl+V", on at first, whose hint says when the program still gets the keys;
  disabled on macOS, with the reason; and issue 1125: a checkbox "Let programs
  copy to the clipboard", off at first, whose hint names the programs it is for
  and says that anything printing to a terminal can then replace the clipboard,
  and that none can read it), "Find" (issue 1126: a checkbox "Find text in a
  terminal", on at first, whose hint names the key as set), "Emoji" (issue
  1124: a checkbox "Count emoji as agents do", on at first, whose hint names
  the agents that count so and says that a command line in zsh, which counts
  the old way, can then be drawn wrong while it is edited), and "New sessions" (Name new sessions after; open sessions keep their
  names), and, after them, "When Timber quits" (issue 171): a checkbox "Keep
  sessions running when Timber quits", on at first, with the hint "Applies to sessions
  started after it is turned on. Notifications and sounds still come while
  Timber is closed. A phone cannot see sessions while Timber is closed.";
  where sessions cannot be kept (not Linux x64, or a socket path too long)
  the reason shows in its place; and "N sessions running in the background"
  with a Stop all button whenever sessions are kept or a host of another
  version holds some. Last is "Recordings" (issue 900): a checkbox "Record
  what terminals print", off at first, whose hint says that a saved file
  holds everything the terminal showed. Its description is one sentence. A font or a size that cannot be
  saved is told under its own field, in place of the field's hint, each at
  once when both are wrong, and holds Save. Text size stays a field to type
  in, as before.
  Settings, Editor (issue 339) says it sets the editor this app's Open in
  editor starts, and, in its Editor group under the choice, that Timber's
  own editor, which `timber new` and `timber open` start when run by hand,
  is set apart, with Machine and Repository buttons that show those
  sections. Timber's Editor
  group, there and in the setup wizard, says it is what `timber new` and
  `timber open` start and that the app never starts it; in Settings it has
  an Editor button back. The executable's field is called Command in all
  three places; in Timber's groups its hint says it holds the executable
  only, with the arguments below.
  Settings, Editor (issue 594) has six groups, in this order: "Editor"
  (the choice, with "With no editor, Open in editor brings you here to
  choose one." under it while None is chosen, then Timber's editor note
  and its buttons), "Command" (Command, then Runs in a terminal), and
  "Preview" ("For a worktree at ... this runs", then the exact command,
  with the note on other names the executable is looked for under, such as
  zeditor for zed, under it; on Windows the example folder is a Windows
  path, and for code or cursor the note says that the editor's own
  Code.exe or Cursor.exe runs in place of its .cmd, issue 1368), "Opening a file" (a choice of "Replace the
  preview tab" or "Always open a new tab", issue 910, saved at once),
  "File tabs" ("Show who last changed the
  cursor's line", issue 856, saved at once, so a command that cannot be
  saved does not hold it), and "Find and replace" (one box, off at first,
  issue 1661, saved at once). With None chosen Command and Preview are
  left out, and Preview is too while the command cannot be read or is
  empty. Under Command is one line: its hint (two sentences), or in its
  place why the command cannot be read, as an alert, what to type when it
  is empty, or the terminal editor warning, as a status; the field is described by that
  line. The notes are each a field's hint: the error and warning boxes and
  their titles ("This command cannot be read", "This looks like a terminal
  editor") are gone, and Command has no placeholder.
  Settings, Executable (issue 602) has two groups, in this order: "In
  use" (the Timber the app runs now and where it came from, or why none
  is usable, as status, in a panel of its own) and "Which Timber" ("The
  timber on PATH and a Timber of your own must be the newest Timber
  release.", then the three choices, each with a one-sentence hint, and,
  for a Timber of your own, Path in the same panel). The group's heading
  names the choice, so it has no legend. A path that cannot be used is
  told under its field, in place of its hint (`FieldNote`), and holds
  Save; the "This path cannot be used" box is gone. Saving is unchanged.
  Settings, Machine and Repository (issue 603) open with the shared
  header, with no Save of their own; Repository's picker sits in the
  header, under the description. The first group is "File" ("Timber checks
  and saves every change. Each group below saves on its own.", said once,
  not in either description): where the file is, the tracked-file box with
  "Change the tracked file with the next save", and Set up Timber and Read
  again. While Timber reads, File holds "Reading"; when it cannot, File
  holds why and one Read again, and no other group shows. Then Timber's
  groups, each its own form drawn as every other group (heading, line,
  fields in a panel), followed by "Save runs", the exact command, and its
  own Save: Editor (its line and the Editor link), Coding assistant (no
  line), "Branch, remote, and folder" ("Leave a field blank to use what is
  shown in it."; the folder's hint is only its own), Scripts (what its
  commands are, said once as its line), "Copy ignored files" (issue 1628;
  see below), Issue tracking (Default issue
  tracker in a panel, then a card each for GitHub, Jira, and Linear, with
  what names the sprint on top and the login, its line, and Test connection
  below; while the Jira site is not set here, why the sprint and project
  are missing is the site choice's hint), in Machine only "Bitbucket
  login" (issue 661), and Workflows. The setup wizard draws the same fields
  as before, with no groups or cards, and no Bitbucket login.
  "Copy ignored files" (issue 1628) chooses the ignored files, such as
  `.env`, that Timber copies into a new worktree. Its line says that only
  file names are saved, that each worktree gets its own copy of any secrets,
  which agents working there can read, and that a setup script may already
  copy the same file, so use one or the other; the wizard says this above
  its fields, whatever is chosen. A choice of "Use the machine default" (on
  Machine "Not set (off)"), "Off", or "Copy these files" is the switch, off
  by default, and a repository's inherit choice says whether the machine
  copies. While off or on, a list "File or pattern" adds, edits, and removes
  entries, and Off keeps it. Turning copying on in a repository with nothing
  listed starts from the machine's list, which the repository's replaces
  whole. Timber's message about an entry shows at its row, and follows the
  row when one above it is removed. A Timber without the setting refuses the
  save: the app says that it cannot copy ignored files, to update Timber or
  put the choice back, and nothing is saved.
  Settings, Rendering (issue 593) has one group, "Renderer" ("Try another
  choice when scrolling or typing feels choppy."): the DMA-BUF renderer's
  Auto, On, and Off as radio chips, as other single choices in Settings,
  with what this run uses and why under them, which the choice is described
  by. The label shows once, as the choice's legend. Its description is one
  sentence. A second group, "Compositing" (issue 902), has one switch,
  "Composite with the graphics card", on by default, with what turning it
  off costs beside it and what this run uses and why under it.
  Settings, Chops (issue 595) has three groups: "Behaviour" (Use chops,
  then Play each chop's sound, in a panel of their own), "Your chops" (Add
  a chop, then "You have no chops of your own." when there are none, then
  a card per chop in a list named "Your chops", then "Too many chops"),
  and "From the repository" (Read again, the repository's name and the
  file's path, what the read came to, then a card per chop the file
  shares, read-only, in a list named "Chops from the repository"). Add a
  chop sits above the cards, as the rules ask. Its description, each
  group's line, and each hint are one or two sentences.
  Settings, Shortcuts (issue 596) has these groups, in this order:
  "General" (open the command palette, quick open, search in files, Settings, the next
  session that needs you, the next working agent, and the session chips),
  "Panels" (the files and the changes), "Terminal" (find in a terminal), "Sidebar"
  (the snoozed worktrees), "New" (New worktree, a new
  terminal session, a new agent session), "Chops" (the chops panel and
  the chop search), and "Fixed keys" ("These follow the ways of terminals
  and browsers.", then the keys that stay as they are, a row each). Each
  shortcut is a row of its group's panel. That a shortcut works in a
  terminal too, so the program there does not get it, is said once, as
  General's line, not under each field. While "Use chops" is off the
  Chops group stays, with no panel, and its line says the chop shortcuts
  are listed there while Use chops is on; this is the one group shown
  with nothing in it. A field keeps its width, and Reset takes the
  field's height, so a row does not move when Reset shows beside it. Its
  description is two sentences.
  Settings, Fetching (issue 599) has one group, "Background fetching" ("A
  fetch only updates remote-tracking branches: it never pulls, merges,
  rebases, or changes a local branch or a working tree."): the switch
  "Fetch in the background" with its hint, then "Minutes between
  fetches" in the same row, set in under it with a line on its left, so it
  reads as the switch's own setting. While the switch is off the interval
  is disabled and dimmed. An interval that cannot be saved is told under
  its field, in place of its hint (`FieldNote`, as in Terminal and Editor), and holds Save as before, also while
  the switch is off; turning the switch on again lets it be corrected.
  Its description is one sentence.
  Settings, Notifications (issue 598) has three groups: "Desktop
  notifications" (Show desktop notifications, a switch, with a two-sentence
  hint), "Orchestration" (issue 1514: Mute workers' notifications, a switch,
  on by default, whose hint says what it mutes and what still notifies; it is
  not disabled with desktop notifications, since phones go by it too), and
  "Per state", whose line holds the sound rules ("Each state has
  its own sound, none until you choose one. One sound plays at a time, for
  at most 4 seconds. Your own file can be WAV, Ogg, FLAC, MP3, or AIFF."),
  then the grid of states, each with its Notify box and its sound, and
  what went wrong with the last Play or file choice under it. Its
  description is two sentences, with no list of agents, and an Agents
  button for status hooks under it. While desktop notifications are off,
  the Notify boxes are disabled and a line after the last state says that
  sounds do not need them, so they still play; it comes after the rows,
  so none of them moves, and the switch is described by it too. When the
  grid's panel is 560px wide or less, each state's Play and Choose file go
  on a line under its sound, so the grid fits.
  Settings, Pull and push (issues 600 and 1457) has two groups:
  "Confirmation" ("Publishing a branch for the first time always shows its
  dialog."), with "Ask before pulling" and "Ask before pushing", each with its
  hint under it, then "Skip for these repositories", whose line is the hint
  for the list ("Pull or Push runs at once in each repository where it is
  turned on here.", or, while an Ask is off, that it asks in no repository and
  its switches take effect when it is on again), then a card per repository,
  in a list named "Repositories": the repository's name and, under it, its
  path, then a Pull switch and a Push switch. The name and path are part of
  each switch's name, so two repositories with the same name are told apart.
  While an Ask is off its switches are disabled, their words dimmed, and each
  keeps what it is set to. Save writes only the setting that changed, so a
  Push choice never changes a Pull choice. With no repositories the group has no
  line and says "No repositories are in the app yet." in place of the list. The section's
  description is one sentence, what it changes and where it is kept, with
  nothing of a hint repeated.
  Settings, About (issue 601) has nothing to save, so it opens with the
  same title and description as the others (`SettingsPage`) and no Save
  bar. It has five groups, in this order: "Version" (the logo and the
  versions of the app and the Timber in use, in a panel), "Updates" (where
  updating stands, Check for updates, and Restart to update, in a panel),
  "Saved keys" (issue 1154: "The app keeps these in your system keyring, or in
  files beside its settings when it cannot use one. A program running as you
  can still ask the keyring for them.", then a row each for "Phone", "Agent
  keys", and "Slack", saying whether they are in the system keyring, in which
  file, not given by the keyring, in a file that cannot be read, or none saved,
  or "Where the keys are could not be read."; read each time the section
  shows; while the keyring does not give some, "Unlock keys" under the rows,
  a quiet button that reads "Asking the keyring" while it asks, with "The
  keyring still did not give the keys. Unlock it in your system's own
  password app, then try again." in the error color when it changed nothing),
  "Licenses" ("The full texts are in the licenses folder inside the
  installed app, and Timber's beside it in the timber folder.", then a
  card each for the fonts, the themes, the logo, the recorded sounds, and
  the bundled Timber),
  and "Uninstall", a danger zone whose panel is edged in the error color,
  described by what uninstalling removes. Version and Updates have no
  line: Updates' status already says when the app looks. The buttons in
  Updates, Uninstall, and the update banner share one row style
  (`.button-row`, `.button-row.end` for a question's answers), with no top
  margin on its buttons.
  Timber's own settings are edited in a Machine and a Repository section,
  in groups (editor, coding assistant, branch and remote and folder,
  scripts, issue tracking) that each have their own Save and show the exact
  Timber command it runs. Timber validates and writes; its messages show at
  the field they name. The app itself refuses one value: a Jira API token that
  is the site address, told at the hidden field as it is typed, with Test
  connection and Save held until it is corrected, here and in the setup
  wizard. A tracked `.timber.toml` is changed only when the
  person ticks the box for that save. Issue tracking has "Test connection"
  for GitHub, Jira, and Linear, and sets where each one's current sprint
  comes from: a Jira Scrum board or JQL (one or the other) and project, a
  GitHub project or milestone, a Linear team. The Issues board's "not set
  up", no tracker, and sign-in needed lines offer "Open Issue tracking
  settings", which opens that group for the board's repository.
  Machine has a "Bitbucket login" group after Issue tracking (issue 661),
  for the one login `timber pr` uses on bitbucket.org: "A login is saved."
  or "No login is saved." (never a value), and, when BITBUCKET_EMAIL or
  BITBUCKET_API_TOKEN is set for the app, that it replaces the saved one,
  as for Jira; Bitbucket email and a hidden Bitbucket API token, never
  filled in; "Remove the saved Bitbucket login" when one is saved; Test
  connection with its command; and its own Save, held while both fields
  are empty. One field typed sends both, and Timber says which login it
  refuses at the token. Its line says a save writes the machine file as
  `timber setup` does, and creates it when there is none. A Timber that
  does not say whether a Bitbucket login is saved shows a note in place of
  the group, to update Timber or use `timber setup`.
  A Workflows group, in both sections and not in the setup wizard, lists
  the named workflows the scope sets, one row each with its description and
  what it does (setup commands, editor, agent), and in a repository the
  machine's too, tagged "From the machine", a card each (issue 603). New
  workflow, above the cards, opens a form in its place, whose Name takes
  the keyboard: Name, told as it is typed when Timber would refuse it or the
  scope has one by that name, with "Add workflow" held until it is
  corrected; Description; Setup commands; and Editor and Agent, each "Use
  Timber's Editor setting" (or its Coding assistant setting), Off, or set,
  with the presets. Its own workflows have Edit and Remove; in a repository a
  machine workflow has Hide, which tags it "Hidden here" with Show again.
  Changes collect in the group and go with its Save, held while the form is
  open. A card Timber refused a field of is edged in the error color, and
  the field shows Timber's words once the workflow is opened. Arena
  presets are the one part of Timber's settings not edited here, said in
  the group's line. New worktree offers a saved workflow the next time it
  opens.
- **Chops:** a Settings section for saved commands and prompts to run in a
  worktree, in three groups. In "Behaviour", a "Use chops" switch, on by
  default, saved with the section's Save (on its own while the cards are
  as saved), removes the chops panel, its rail button, the chop
  shortcuts, and every other place chops are offered when off, and keeps
  the saved chops. A chop has a name, a kind (Command or Prompt), its
  text, and an optional description; a prompt can name the agent that
  gets it, or leave it to the default agent ("Default agent"): the
  repository's, or the first saved agent that was found. In "Your chops",
  the person's own chops are cards with Remove, under "Add a chop", each
  for every repository or for one, saved with the section's Save. The
  chops panel makes, changes, and deletes the same chops. "From the
  repository" lists the chops the selected worktree's repository shares
  in `.timber/chops.json` in its main checkout, read-only, as cards, with
  the file's path. Chops belong to a repository, not to a worktree: every
  worktree of it shows the same list, and a branch's change to the file
  shows once it reaches the main checkout. A personal chop with the same
  name, ignoring case, wins: the file's chop is listed as "Overridden by
  your chop". A main checkout with no file gets a quiet hint naming where
  one would go; a damaged file gets its reason, quietly, and personal
  chops still work. A change to the file shows on its own; "Read again"
  reads it now.
- **Running a chop:** a command chop runs in the active worktree only; to
  run it elsewhere, switch worktree first. The Workspace "+" menu has a
  Chops part listing the repository's command chops by name, with the
  description read to assistive technology, and a worktree with no session
  yet has a "Run", "Send", or "Copy" button for at most three, favorites first, and
  "All chops" when there are more. The chops panel runs or sends each with one
  click. The command palette lists "Run chop: <name>",
  found by name and description, and shows one that cannot run now with
  the reason. Running one opens a new session named after it, types the
  text into the shell, and runs it; the shell stays when the command ends,
  so its output can be read and the command run again. A chop from the
  repository's file is code from the repository: the first time it runs,
  and again whenever its text changes, a dialog shows the exact text and
  the file it comes from, with Cancel first, and runs it only on Run.
  Personal chops run straight away. A prompt chop is listed beside the
  commands, marked "Prompt", and the palette says "Send prompt: <name>". It
  always goes to an agent in the active worktree, as typed input: one
  paste, so its line breaks do not submit it early, then Enter. With no
  agent running there, it starts the chop's agent, found or not, or the
  default agent (the repository's, or the first saved agent that was found),
  in a new session, with nothing added to its command line, and
  sends the prompt once the agent is ready: when it reports it is idle, or,
  for an agent that reports nothing, once it has drawn its input and gone
  quiet. A toast says when it was sent, or why not. With one agent running,
  the prompt goes there, also while it is busy. With several, or one that
  waits for an answer or is still starting for a prompt of its own, a
  dialog lists them with their state and "A new
  <agent>", with nothing picked, and warns when the picked agent waits for
  an answer. With no agent saved in Settings, the chop shows "Copy prompt",
  which puts exactly its text on the clipboard. A chop that names no agent,
  sent where a new agent would start while none of the saved agents was
  found, or the repository's default agent missing, is copied the same way, and the toast says why. A prompt from the
  repository's file asks first, as a command does, with Send, and says
  where it goes, naming the agent a new session starts; a change to its
  text or its agent asks again. Right-clicking a session's chip, or
  Shift+F10 or the context menu key on it, offers "Insert chop: <name>",
  which types the chop's text into that session without Enter, so it can be
  edited first.
- **Terminal:** a Settings section for the terminal's font, as a name to
  type with Geist Mono as the default, its text size, and the cursor, a
  block or a thin bar, in the Appearance group. A font that is not
  installed gets a note under the field that terminals use Geist Mono, and
  a font or size that cannot be saved is told there too. "Name new
  sessions after", in the New sessions group, chooses
  how new terminal and agent sessions are named: "Terminal or the agent"
  (the default), "Branch" (`feature-login`, `Codex: feature-login`), or
  "Issue key" (`GH-122`, `Codex: GH-122`, `#122` for a branch that starts
  with a number, or the branch when it has no key). It is saved with the section's Save and names only sessions opened
  after it; open sessions keep their names, and any session can still be
  renamed.
- **Tags:** a Settings section listing the tags, Work first, a card each
  with its five tag colors to pick from, then Custom, its name, and Remove.
  Custom
  (issue 531) chooses a color of one's own and shows the color picker on a
  line of its own under the tag: a square of saturation, growing to the
  right, and brightness, growing to the top, which takes the pointer and the
  arrows (1%, 10% with Shift; Home and End for the ends of saturation); a
  strip of hues, a native range; and the color in hex, which takes three or
  six digits with or without the #. Custom is pressed while a custom color
  is chosen, with its swatch; before that its swatch shows every hue.
  Pressing it again, or Escape in the picker, puts the picker away and
  leaves Settings open. Under the picker, notes name the built-in themes
  where the color's stripe is faint on the sidebar (under 3:1), which is
  allowed, and where its tint is lighter than the theme's so the words on
  it stay clear. "Add tag", above the cards, adds one
  with no name yet and the color fewest tags have, up to 20; at 20 it is
  off and says so beside it. Work is marked Default and has no Remove,
  since it is the default; under its row, in its card, it says so and that
  it can be renamed and recolored. A name is one line of at most 40 characters, and two tags
  cannot share one, ignoring case; a name that cannot be saved is said under
  it. Removing a tag says its worktrees go back to Work, which happens when
  the section is saved.
- **Theme:** a Settings section with a card for each theme, a small
  picture of the app drawn in it. Choosing one shows it at once; Close
  without Save goes back to the saved one. Below, "Your themes" has a
  theme to start a new one from, New theme, and Import a theme file, what
  the last of these actions came to, then a card for each of the person's
  own with Edit, Export, and Delete. Delete asks first, in place, and says
  when the theme is in use. Import a theme file adds it and shows it; a
  file that is not a whole theme is refused with the reason and changes
  nothing.
- **Theme maker:** the Theme section's place while a theme is made or
  changed, in a wider dialog, in three groups: Details (name, dark or
  light), Contrast, and Colors, every color with a picker and its text,
  which also takes `rgba()`. Previews of the
  sidebar, a diff, buttons, a toast, and a real terminal showing the mock
  shell's `sample` follow every change. The contrast check, at WCAG AA or
  AAA, lists the colors too close to their surfaces and marks their rows;
  it warns and never blocks. Save adds a new theme and uses it; Cancel
  leaves everything as it was.
- **Restart:** a setting the app reads only when it starts, such as the
  DMA-BUF renderer or GPU compositing, offers "Restart now" and "Later"
  under its section once saved. Later changes nothing. While terminals
  run, Restart now asks first and says how many end, with focus on Cancel.
  A copy that cannot restart itself says why.
- **App updates:** once a newer release of the app is downloaded, a banner
  across the top says "Timber app 0.2.0 is downloaded. Restart the app to
  install it." with "Later" and "Restart to update". Later hides it until
  another version is ready. While sessions run, Restart to update asks
  first, says how many end and that they open again, with focus on Cancel.
  The app never restarts by itself. Settings, About has an Updates group:
  where updating stands and "Check for updates". A look that failed, such
  as offline, is said there in plain text and nowhere else: no banner, no
  alert, no dialog.
- **Old Gemini CLI entries (issue 1061):** Gemini CLI is deprecated, and the
  app no longer offers its status hook. While entries an earlier version
  added are still in `~/.gemini/settings.json`, a banner across the top, beside
  the update banners, says "Gemini CLI is deprecated, and the app no longer
  offers its status hook. The entries an earlier version added are still in
  ~/.gemini/settings.json." with "Later" and "Remove…". Later hides it for
  this run only, so it comes back at the next start until the entries are
  gone. Remove… opens a dialog, "Remove the old Gemini CLI entries": "Takes
  these entries out of ~/.gemini/settings.json. Everything else in the file
  stays as it is, and a file left with nothing in it is deleted.", the block
  "Entries to take out", and Cancel and Remove, in the danger style. Nothing
  is written before Remove. For a file the app does not write (a link,
  comments, or a value it could not write back), the dialog is "Take out the
  old Gemini CLI entries" and says "Take these entries out of
  ~/.gemini/settings.json yourself; everything else in it can stay.", with
  only Close. Not shown on Windows. Antigravity CLI's files are not read or
  changed.
- **Uninstall:** the last group of Settings, About. The first button only shows
  what would be removed and the command; "Uninstall and quit" is the
  dangerous one, and Cancel has the focus. The saved repository list stays
  unless a box is ticked. On Windows there is no box: a line says where the
  settings stay. Repositories and worktrees are never touched.

## Connect a phone (issue 1224)

Opened by the button in Settings, Phone, and by "Connect a phone" in the
command palette. A dialog 600px wide, titled "Connect a phone", that scrolls
inside itself with its foot kept in view. Opening it turns "Let phones
connect" on. From the top:

- What is wrong, in the danger color, when the bridge has a problem or an
  action failed, with "Unlock keys" when locked keys are the reason.
- **"Allow this phone?"**, only while a phone asks: an outlined box with a row
  per phone, its name, its six digits in 28px mono, "Allow only if your phone
  shows 482 915.", and "Don't allow" (quiet) and "Allow" (filled). Allow
  cannot be pressed for a second after its row appears or moves, and never has
  the focus by itself. With more than one row it says more than one device is
  asking.
- "iPhone is connected." for each phone that paired since it opened.
- The QR code of the Wi-Fi address (168px white tile), beside "Put the phone
  on the same Wi-Fi as this computer, and scan this code with its camera.",
  the computer's key, how to connect without a camera, and the quiet buttons
  "Copy link" and "New code". In a window 560px wide or less the tile sits
  above the rest.
- "iPhone or Android?", two radio buttons, neither chosen at first, then that
  phone's four steps, each beside a small line drawing of a phone, and "These
  are drawings, not screenshots: your phone may look a little different."
- What plain Wi-Fi cannot do: notifications and Timber's microphone button.
- "Not working?", closed: another Wi-Fi, a firewall (with its commands and
  Copy), an expired code, Tailscale off, and Allow not showing.
- "Use it away from home (optional)", closed: what Tailscale adds; each step
  with a check mark or an empty circle and what to do; "Check again"; and,
  once Timber has its HTTPS address, that address's QR code.
- At the foot, "Keep this open until the phone is connected. "Let phones
  connect" stays on after you close it." and Close.

## Connect a computer (issue 1647)

The same dialog, opened by the button in Settings, Phone, and by "Connect a
computer" in the command palette, titled "Connect a computer". In place of the
code, the steps, the ask, and "Use it away from home": to copy the link and
open it in a browser on the other computer, and to send it only to a computer
of one's own; the computer's key; "A paired computer can use your terminals,
and may do whatever phones may do (What phones may do, in Settings, Phone). If
you lose it, revoke it in Settings, Phone."; a filled "Copy link", "Copy
Tailscale link" when there is an HTTPS address beside the Wi-Fi one, with a
hint that it needs Tailscale, and a quiet "New link"; "Link copied." or why not; and "Not working?" for a computer.
At the foot, "Keep this open until the computer is connected."

On the other computer, the phone page's Confirm screen has one more field,
"Name of this computer", and says "computer" and "Connect a computer".

## Phone

The phone page (issues 449, 450, 451, 453, 454, 456, 457, 816, 818, 822, 912,
914, 919, 1093, 1094, and 1243, see [docs/phone.md](phone.md)) has nineteen screens, in Timber Light or Timber Dark
(issue 457) through the desktop's theme variables: `bgApp` behind the
screens, the header, tabs, and rows on `--surface` (`bgApp` in dark,
white `bgRaised` in light), `bgRaised` for fields and the Confirm card, 1px
`line` dividers. The page follows the phone's light or dark setting unless
the sun button fixes one.
Geist
for text and Geist Mono for branches, paths, and commands, and the Timber
logo. The page fills the screen (`viewport-fit=cover`) and keeps clear of
the status bar and home indicator with the safe-area insets. An iPhone's
home-screen app reaches the bottom of the phone too: its root is `100vh`
high, so that iOS does not leave the clock's height empty under every screen
(issue 1187, not yet tried on an iPhone; see
[docs/phone.md](phone.md#issue-1187-an-empty-band-under-every-screen)). Tap targets are
at least 44px, except the 36px Disconnect button in Settings the design asks
for (issue 808), the 36px Fetch and + in a repository's header, and the gear of
a header other than Workspace's.
With "Settings on every screen" on (issue 1192, on until turned off), every header
after pairing has that gear, 36px wide, before the connection, or last in the
Terminal's header; Workspace keeps its own. It opens Settings over the screen,
which stays as it was. At 320px each such header keeps at least 48px for its
title: at 360px or less the gaps and padding shrink and "Not connected" takes two
lines. The key row can have a Settings key, drawn as the gear; it is not in the
default row.
With "Plan limits on every screen" on (issue 1193, on until turned off), every header
after pairing, Workspace's and Settings' too, has a 36px button with the fullest
5-hour limit of any account, such as "79%", in that limit's color, bold at 80% or
more, and "-" while no account has numbers. It sits beside the gear, and the
header still fits at 320px with both. While any account has a 5-hour window, no
other window shows there, however full (issue 1339). While none has one, each
account counts by its first window that is not one model's, such as a monthly or
a weekly one. A model's window never shows there. Its accessible name says which
account and window it is. It is hidden
where the desktop's readout is hidden, and the switch then says why. A tap opens
"Plan limits", a bottom sheet over the screen, which stays as it was. It is the
desktop's popover as a sheet, with its Refresh and, with two or more accounts, one
per account, each at least 44px: one section
per account with its mark, name, and "Read 2 min ago", then each window's label,
percent, bar, and reset time in the phone's local time, a model's windows under
"<model> only", the line about older numbers where the desktop has it, and an
account without numbers with what to do on the desktop. A Codex account's free
resets are counted, with "Use a reset" beside the count (issue 1357), at least
44px high; an account with none, and an agent without resets, has no button. A
tap asks in place of the count and its button, in the desktop's words and then "Account: <name>.",
with Cancel first and focused, then "Use reset". Nothing is used before that.
The question goes if what it says changes meanwhile. While the desktop works the
button reads "Resetting..." and is off, and closing the sheet loses nothing.
Then a status line under the account says what it came to, in the words of the
desktop's readout, and stays also when no reset is left. After a reset the button
stays off until the numbers from after it arrive. Refresh has the desktop read
the limits now: the read times say "Reading...", and every Refresh and reset
button waits. Every Refresh also waits while a reset runs. Refresh never uses a
reset. With the connection lost the last numbers stay, those buttons are off, and
the sheet says "Not connected. These are the last numbers the desktop sent.
Connect to refresh or use a reset." An X of at least 44 by 44px at the top right, beside the title,
read as "Close", stays in view while the accounts scroll (issue 1339). It, a
tap on the dimmed area outside the sheet, or the back gesture closes it.
Every text field on the phone is 16px (the page's one rule for `input`,
`textarea`, and `select`, including xterm's own hidden textarea), because
iPhone zooms the page when a field with smaller text takes focus (issue 859);
pinch zoom stays on.

Turned sideways (issue 862; at most 500px high), every screen keeps its parts
and its order, laid out for little height:

- Headers are 52 to 53px, with 4px above and below 44px controls. Their
  surfaces, and those of the tabs, rows, diff lines, and panes, run to both
  edges of the screen; only what they hold keeps clear of the notch and the
  home bar.
- Welcome and Confirm have two columns: the logo, title, and words (on
  Confirm the card) on the left, what to fill in and press on the right, so
  every button shows without scrolling. Where the screen is at most 350px
  high, why Welcome shows (issue 860) takes the place of its lead text, the
  pasted link's field shares a row with Open link, and the demo's note is left
  out (issue 1224).
- Settings keeps its rows one under another, as upright, and scrolls.
- The Terminal's one key row (44px high) runs the whole width, with the dictation
  line and then the attached files above it. The files show one row (58px) and one line of
  note (17px), and the rest scrolls inside each. While the keyboard is open the
  header hides.
- Sheets are centered, with at most 560px of content, clear of the notch, and
  up to 12px from the top of the screen.
- Commit and New worktree stay one scrolling column, and the message box
  keeps its 106px.

Typing into the Terminal (issues 949 and 1157; see [docs/phone.md](phone.md)):

- There is no text box. A tap on the terminal opens the
  keyboard, and the cursor is a filled block in the terminal.
- What was printed last stands 8px over the key row (issue 1191), with the history
  filling the pane above it. With less to show than the pane holds, the space is
  at the top, and a tap there opens the keyboard too.
- One key row: attach, Enter, the microphone, Ctrl, Clear, the other keys, and Paste
  scroll sideways, and the keyboard button stays at the right. While the microphone
  is busy it stays at the edge of the row, over the keys.
- Over the row, in this order and only while there is something to say: the
  dictation line, the words heard, what became of a Return, and the attached files.
- The screen is always exactly the part of the page that shows: nothing under the
  clock, and at most 8px between the keys and the keyboard, or the home bar's
  padding when it is closed.

What was typed while not connected (issue 1165; see [docs/phone.md](phone.md)), unless "Keep
what you type while not connected" is off:

- First over the key row, a part of its own: "Not sent yet" in 12px `text2`, under it the words in 14px `text`, up to
  three lines (one sideways) that scroll to their end, and on the right "Send" and "Discard", drawn as keys and
  44px high. While not connected there is only "Discard". Sideways with the keyboard up, the answer buttons
  (issue 1163) are one line high while words wait.
- The keyboard button stays on while the words can be typed, and the other keys are off.

Arranging the key row (issue 1158; see [docs/phone.md](phone.md)), only with "Rearrange
the key row" on in the phone's Settings:

- After a hold on a key the row keeps its place and height, and its keys turn 1.6
  degrees to either side, four times a second, neighbors the other way. With Reduce Motion they stand still.
- Each key has a 20px minus in the surface color on a `text` circle, 6px over its top left
  corner (inside the corner sideways), with 28px to tap. The list in Settings has the
  44px buttons.
- A key under the finger is a tenth larger, with a `text` border, over the others.
- At the right end, in place of the keyboard button, "+" and "Done", as keys are drawn.
- "+" opens a sheet, "Add a key": a 44px chip for each key that is not in the row, its
  sign in 12px mono `text2` where the name does not say it, then "Reset to the default
  row" and "Close" as second buttons.

The answers of an agent's question (issue 1163; see [docs/phone.md](phone.md)), only with
"Answer buttons" on in the phone's Settings: one button under the other between the
terminal and the key row, on `surface` under a 1px line. Each is at least 44px high, on
`bgRaised` with a 1px `line` border and 8px corners: the digit in mono `text2`, then the
whole choice in 14px `text`, wrapped, and what the agent says about it in 12px `text2`. The
list takes at most 40% of the height, or 112px with the keyboard up, and scrolls. Sideways
there are two beside each other. Why an answer was not sent is a line of 13px `text2` over them.

A tap on a choice of the question, drawn in the terminal, answers it too (issue 1209; see
[docs/phone.md](phone.md)), with the switch on or off. The terminal draws nothing of its own
for it. Why a tap did not all go is the same line of 13px `text2`, over the key row.

Changing the Terminal's text size with a pinch (issues 954 and 1160; see
[docs/phone.md](phone.md)): the text follows the two fingers and settles on a whole
size when one lifts. The "Aa" row, when open, shows the size as it changes.

Two buttons lie over the terminal (issue 1160), 44px high, 12px from the right edge
and clear of the notch, on `bgRaised` with a 1px `line` border and fully round ends.
They move nothing under them, and both go while text is selected:

- "Fit to width" in 13px, 8px under the terminal's top, from a pinch until it is
  tapped or a size is chosen with "Aa".
- A 44px circle with a 20px arrow down in `text`, "Go to the newest line", 8px over the
  terminal's bottom, while the newest line is out of view. While something typed is out
  of view too (issue 1491), the circle widens to a bar, 12px from both sides: the text
  before the cursor in 13px mono, its end showing, a 2px caret in `text`, then the arrow.
  A tap anywhere on it goes to the newest line, and the keyboard stays.

Selecting text in the Terminal (issue 810; see [docs/phone.md](phone.md)):

- The selection is xterm's own, in the theme's selection color. Its two
  handles are a 14px knob (the text color, ringed in the pane's color) under
  each end of the text, each in a 44px square hit area; the first is under
  the left edge of the first cell and the second under the right edge of the
  last cell. A handle whose row is out of view is hidden. While text is
  selected the terminal keeps 52px under its last row, so the handle under
  the last row can be reached.
- A bar lies over the key row, opaque on `--surface` with a 1px
  `line` above, the same height as what it covers, so the terminal above never
  changes size: "Output waits while you select" in 13px `text2`, then Cancel
  (the outlined button) and Copy (the filled one), both 44px high and at
  least 80px wide. It keeps clear of the home bar and, sideways, of the notch.
  After a copy it says "Copied" alone, for a second.
- When the browser does not let the page copy, a bottom sheet, "Copy by
  hand", the same markup as the other sheets: one sentence, a read-only box
  of the text (16px mono, six rows), and Close.

- **Welcome**, while no desktop is saved on this page (as the "8 · Demo
  mode" mock): 24px side padding, 44px below the safe area at the top, 20px
  between items. The 64px logo with radius 16; "Your worktrees and agents,
  on your phone" in 26px semibold, line height 1.2; "Pair with Timber on your
  desktop to watch sessions, answer agents, and ship from anywhere."
  in 15px `text2`. Then, pushed to the foot: "On your computer, press
  Connect a phone. Then scan its code with this phone's camera, or press
  Connect here." in 13px `text2`; why the last try did not pair, if it did
  not; the 48px filled button "Connect"; the field "Or paste a link from the
  computer" (placeholder "http://…") with a small outlined "Open link"; the
  48px second button "Try the demo" (the same size as Connect, in regular
  weight, transparent, with a 1px `line` border and its label in `text`);
  and "The demo runs on sample repositories. Nothing leaves the phone." in
  12px `text3`, centered. It has no connection label. A pasted link that is
  not one Timber made says why above Connect. Connect asks the computer
  (issue 1224); when the computer is not connecting a phone it says "The
  computer is not connecting a phone now. On the computer, press Connect a
  phone and keep it open, then press Connect again."
- **Check** (issue 1224), after Connect, laid out as Confirm: the 56px logo,
  "Press Allow on your computer" in 22px semibold, "Asking your computer…"
  until the digits are known, then the six digits as "482 915" in 40px mono,
  centered, and "Continue only if your computer shows the same digits. If it
  shows others, press Don't allow there." in 13px `text2`. At the foot,
  Cancel. After a no, or no answer, it says why in the danger color and
  offers the filled "Connect again".
- **Confirm**, for a scanned or pasted code, before anything goes over the
  network: the 56px logo, "Pair with this desktop?" in 22px semibold, and a
  card of three rows divided by the line color: Desktop (the desktop's
  name), Address (its `host:port` in mono), and Key (the fingerprint in
  mono). Under the card, an 18px lock in the untracked color and "Everything
  between this phone and the desktop is encrypted with the key from the QR
  code. Check the key matches the one under Connect a phone on the computer." Pair is the
  filled button and Cancel the outlined one; Cancel saves nothing and goes
  back to Welcome, or to Workspace on a phone already paired. A refused pairing says why above the buttons.
- When Welcome opens because nothing is saved (issue 860), a 13px `text2` line
  under the lead text says so and what can clear it; something known to be wrong
  is said under the field instead, as a pairing message.
- **The Home Screen hint** (issue 860), in a paired tab on an iPhone or iPad:
  a 1px `line` outline with 12px corners above the repositories, 13px
  `text2`, "To open Timber like an app, tap Share, then Add to Home Screen. It
  opens already paired." and Close, which hides it for good. Once the app's
  code runs out it asks to load the page again, with Reload.
- Pairing messages, in plain words under the field or the Confirm card:
  "This device was not allowed, or the code or link was used or is too old.
  On the desktop, press Connect a phone, then scan the code or
  press Connect here. For a computer, press Connect a
  computer and open its link." for a refused code, "This device was removed on the desktop." for a removed one, which also sends the page back to
  Welcome, and "Could not reach Timber at <host>. Check that Let phones
  connect is on in Settings, Phone and that this device is on the same
  Wi-Fi." when the desktop does not answer ("that this device has Tailscale
  on" for an https address). A bare close never shows the
  first two.
- **Workspace**: the 28px logo, "Workspace", the sun button (an 18px sun in
  a 44px button, in `text2`, that steps through System, Light, and Dark and
  is labelled with the current choice, such as "Theme: System"), the gear
  button beside it (issue 808: an 18px gear in a 44px button, in `text2`,
  labelled "Settings", which opens the Settings screen; like the sun it does
  not grow the 28px header), and the
  connection on the right, "Live" with a green dot while connected, since changes come in as
  they happen (issue 452; it read "Encrypted" after secure pairing, #451,
  and Confirm still says the connection is encrypted). The connection label
  is a 44px button, without growing the header, that opens the connection
  log (issue 824) on every screen that shows it. Under the header, while a
  listed worktree has a session, a search field (issue 1493): "Search sessions
  by name", the Files tab's field (16px, 44px high), on the surface with a 1px
  `line` underline. It stays in place while the list scrolls. While it holds
  text, the sessions whose names match lie over the list, best first, matched
  as the command palette matches: each a row with the session's icon, its whole
  name, its status words, and "repository / worktree"; a tap opens its
  Terminal screen. "No session has that name." when none does. Its x clears
  the text, and the list is where it was. Sessions that sleep are not searched.
  First in the list, while an
  agent runs and there is something to count (issue 815), a line sums up the agents in
  every listed worktree, folded repositories included, in 14px with 16px sides as the
  banner has: "1 needs you, 2 working, 1 done", the desktop's words, each count in its
  state's color (`status-<kind>`), separated by commas in `text2`. While the banner
  has a session to open, the counts are one button at least 44px tall that opens that
  session's Terminal screen, with a label that says the counts and that a tap opens it;
  otherwise they are plain text. At the line's end, while any of those sessions is
  unread (a Done, Error, or crash nobody has seen), "Mark all read" in `text2`,
  underlined, a 44px target, reads them all; off, with the reason as its title, while
  the phone is not connected. A read Done drops out of the counts as on the desktop;
  the line is hidden when nothing is left to count or no agent runs, and at 320px it
  wraps. It updates as sessions change. While a session needs you, a banner sits below it, above
  the repositories: a 1px `behind` outline with 12px corners, a 10px amber
  dot, "**name** in worktree needs you", "+n more" when others wait too, and
  "Open" on the right in 13px `behind`. It names the session that has waited
  longest (sessions already waiting when the page connects or reloads are
  taken in the order they started, as on the desktop after a reload),
  tapping it opens that session's worktree, and it goes away once
  nothing needs you. Repositories sit under their groups, as in the sidebar,
  each with a header (issue 861): the desktop's 10px chevron, pointing right
  when folded and down when open, and its name, one 44px button in `text3`
  that folds or opens the repository's worktrees (nothing animates; while the
  finger is down it has a `line` fill and the name, chevron, and summary are in
  `text`); folded, the header has no rows under it and sums up its agents after
  the name in 11px, such as "1 needs you, 1 working", in the color of the most
  urgent state, shrinking before the name does down to the room "1 needs you"
  takes; then a quiet word for a failed fetch or
  unreadable pull requests (its sentence written in full under the header,
  for touch has no tooltip), the worktree count, Clean up merged (issue 1346:
  a 14px trash can and the number of merged worktrees no removal has, at least
  44px each way in `text2`, hidden at none, with the spoken name "Clean up n
  merged worktrees"; while not connected or not allowed at 40% opacity, and a
  tap writes why under the header), Fetch, whose arrow is
  in the working color with the word "fetching" while it runs, and still
  for reduced motion, and + for New worktree after it (issue 806): the same
  36px icon button in `text2` with the desktop's 11px plus, and while the
  finger is down a `line` fill behind it, over the header's `bgApp`, with
  the icon in `text`. A group's header starts with the same chevron in a 44px
  button of its own, then its name (issue 913); folded it sums up its agents, and
  says "check" in `behind` when a repository inside needs a look. Every header
  and row has a ⋯ button (issue 1496): three dots in `text2`, 44px each way,
  transparent, with a `line` fill and the dots in `text` while the finger is
  down. It is the last thing in a header and the top right of a row, in a column
  that both of the row's lines and the Push box keep clear of. It opens the sheet
  that a press and hold opens (below), so no action needs a hold. A repository
  header's buttons stand with no gap between them, so that its name keeps room at
  320px; below 441px a folded header's summary goes under the name, the header
  still 44px; and below 390px "fetching" is read out and not drawn, the arrow's
  color saying it. Then a row per worktree as the desktop draws it
  (`describeWorktreeRow`): a 3px stripe in its tag's color and, in Full color
  (issue 912, the default), the row tinted in it as on the desktop (the tag's
  name and the branch line are gone from the row, and the tag's name is read
  out as "Tag: Review" after the row's name), its folder name, under it the pull request
  or issue leading it, the progress mark, and the markers (base counts,
  checks, review, "local only", "upstream gone"); on the right the
  uncommitted counts, one mark per agent session (opening its Terminal
  screen), and the Push box in place of the ahead count when a branch can be
  pushed or published. The Push box opens the Push sheet over the list; a
  failed or finished Push leaves a line with Dismiss. Issue 1190: the tag's
  stripe runs the whole height of the row, and the name starts in line with
  the second line. A merged worktree's name has the
  color chosen on the desktop (Settings, Tags), as in the sidebar, and changes
  at once with it; "upstream gone" beside it, never cut short (a long name is),
  tells a deleted remote branch. The second line is one flow of parts, 14px
  apart, that wraps: a marker has the desktop's dot in the middle of the gap
  before it, and a line never starts with one. The progress mark stays 6px
  before the words it stands for. The agents and the counts stand at the far
  end, on a line of their own too. Every line is 18px high, so rows with the
  same number of lines are equally high with an agent's mark or without; a
  mark is still 32px to touch. The Push box is 32px high and ends above the
  second line. "Loading your
  workspace…", "No repositories", and a repository's failure in its place.
  Under the last row, and under "No repositories", sits "Add repository"
  (issue 914): a full-width `button-second` at least 44px tall with 16px
  sides (beyond the notch sideways), off with its reason as its title
  (`aria-disabled`, at 40% opacity) while the phone is not connected, which
  opens the Add repository screen. The last row of a repository's sheet (the
  one its ⋯ or a press and hold opens, below) is "Remove repository", in the `error`
  color (a 56px row, as Move up and Move down). While the phone is not connected
  or the desktop does not allow it, the row is off and says why under its name.
  Above it is "Clean up merged" (issue 1263), a row of the same height, off
  with its reason under its name while the phone is not connected, the desktop
  does not allow Done, the folder is missing, pull requests are not read, or
  nothing merged. It replaces the sheet in place with "Clean up merged
  worktrees in <name>": where a row has a review it could delete (issue 1531),
  the 44px switch "Delete my reviews for everyone" with its line, starting on,
  then "Ready (n)" with Select all and Select none; each
  Ready worktree with a 44px checkbox row, its path in mono, what goes, and
  in the `behind` color what else to know (commits only on the branch, running
  sessions, this phone's unsaved edits, which turn its box off), and what
  becomes of its review, in `behind` when it may be deleted; "Skipped
  (n)" with each reason; what stays on the remote, or that only the reviews the
  rows name go, and how long previews hold;
  the preview commands, "Preview again", the `apply` commands, the total of
  sessions that end, "Remove n worktrees" outlined in `error`, and Cancel.
  The whole sheet scrolls, not a list inside it. Remove closes it at once
  (issue 1346). The desktop removes one worktree at a time: a row that waits or
  goes says "Waiting to be removed" or "Removing…" on its second line in the
  `ahead` color, and Done in that worktree's Branch sheet is off with the
  reason. When the run ends, a notice above the list says "Removed 2 of 3 merged
  worktrees from name.", each worktree that was not removed with its reason in
  `error`, then each review that was to go and did not, by worktree, in
  `behind`, and Dismiss. A Remove that started nothing says so there too.
  "Remove repository" replaces the sheet in place with the confirm
  sheet, which is the Close session sheet's shape: the title "Remove name?",
  the repository's path in mono (wrapping anywhere, so it never widens the
  sheet), "Only Timber's list changes. No file is deleted.", then, while sessions run in
  the repository, a line in the `behind` color announced as an alert ("1
  session runs here. Removing the repository ends it." or "N sessions run here.
  Removing the repository ends them."), then a "Remove repository" button
  outlined in `error` (it says "Removing…" while it runs) and Cancel. A refusal
  or an error stays in the sheet in `error`; a removal closes it, and so does
  the repository leaving the list. The
  back gesture closes the open one unless a removal runs, and a tap on the
  backdrop cancels unless one runs.
  Pull down to read the list again. There is no footer and no notification
  row (issue 808): the list scrolls to the bottom of the screen and ends
  8px plus `--safe-bottom` clear of the home indicator, so the last row is not under
  it. In the demo the connection is an amber `behind` dot with "Demo" (here,
  on Worktree, and on the diff); the page says nothing else about samples.
  Worktree colors (issue 912): in Full color a row and a repository or
  group header that has a color are tinted with it, at the strength the
  theme gives it (`--tag-tint`, or a custom color's own), over `--surface`,
  where every word and status color keeps 4.5:1 in both themes; a colored
  header also has a 3px bar in the color at its left edge, beside the notch
  turned sideways. Left edge only draws the stripe of a row and the bar of a
  header, and no tint. A header with no color is as before. A group's name is
  a button at least 44px high (the header is 44px at least). A press and
  hold (500 ms, a finger that stays within 10px, then let go; also the context menu: the
  keyboard's menu key, a screen reader, a mouse's right button) on a row, a
  repository's header, or a group's header opens a bottom sheet (`sheet`,
  dimmed backdrop; a tap on the backdrop, Close, or the phone's back gesture
  closes it): "Tag of <worktree>" with a 44px chip for each saved tag, a
  color mark and its name, the current one pressed; or "Color of <name>"
  with Color 1 to 5, Custom..., and No color, where Custom... shows the
  desktop's color picker with Save (the hue strip and the square are 44px
  and 180px high and take touch) and the notes on how it shows in the themes.
  A choice saves at once and closes the sheet; a refusal or a failure stays in
  the sheet in the desktop's words. A press and hold on a button in a row opens the
  sheet and the release does not press the button. The ⋯ of a row or header
  opens the same sheet with a tap (issue 1496). Not connected, the choices
  are off and the sheet says so. Which repositories are folded, and this
  choice of colors, are kept on the phone only (never on the
  desktop), and Disconnect forgets the folds; the choice of colors stays, as
  the theme does. On a phone narrower than 441px a
  folded header with a summary hides the words "fetch failed" and "PRs
  unknown", whose sentences stay under the header; narrower than 390px every
  header does.
- **Moving in Workspace** (issue 913): a header or row held for 500 ms is
  lifted, drawn at half opacity where it is, and follows no finger. Let go
  without moving, its sheet opens (issue 912). A 2px `focus` line shows where a
  dragged one lands, a 2px `focus` frame the group it goes into, and a 2px
  `error` frame a place the desktop refuses, as in the sidebar; sideways they
  keep clear of the notch. Nothing animates. In the sheet, after the tags or
  colors: where the thing is in 13px `text2` ("Place: 2 of 3 in Work"), then Move up and
  Move down as action rows with where each would put it, or why it cannot, in the
  second line. It stays open between moves. Why a move did not happen is a line
  in `error` with Dismiss, in the open sheet or under the list. More, three
  16px-wide dots in `text` on `bgRaised`, 44px, shows over the end of a header or
  row only while the keyboard's focus is on it.
- **Connection log** (issue 824), from a tap on the connection label, or
  from the "Connection log" text button (44px high, in `text`, centered)
  under the last button of Welcome and Confirm (beside it, sharing the row,
  when turned sideways) once the log has a line. It lies over the whole
  screen it was opened from (fixed, above any sheet there): a header like
  the diff's with Back, "Connection log", and a 44px "Copy" button that
  reads "Copied" for 2 seconds and is dimmed while the log is empty; then a
  scrolling list. Its note, in the list's note style, says how the page
  reaches the desktop and that the log is kept on this phone only. Each line
  sits on the surface with a 1px `line` above it: the event in 14px bold
  `text` with its time in 12px `text2` on the right, then the reason in
  13px `text2`, and "n times, last <time>" under it when it repeated. With
  no line, "Nothing has happened yet." Copy by hand opens over it where the
  browser does not let the page copy.
- **Report a problem** (issue 1188), over the whole screen it was opened from,
  also over a sheet and the connection log: a header like the diff's with Back and
  "Report a problem", then a scrolling column 16px apart from the edges: "What
  went wrong (optional)" over a field of three lines; "Add a screenshot", or the
  picture small with "Remove screenshot"; "What will be sent" with who gets it in
  12px `text2`; the whole text in 11px mono `text2` on `surface` with a 1px `line`
  around it; and Send in the `text` fill. After Send, one line of what came of it
  and Close. Reports that wait follow under "Waiting to be sent", each a row with
  its line, time and reason, and Discard. With the switch on, a 44px round button
  with a flag in `text2` on `bgRaised` sits at the right edge, halfway down, above
  sheets.
- **Add repository** (issue 914), from the button at the end of the Workspace
  list: a header like Settings' with Back, "Add repository", and the
  connection, then a scroller that never moves the page. First the folder's path
  in 13px mono `text2`, wrapping anywhere. "Up" (a 48px row with a back chevron
  in `text2`) when the folder has one above it inside the home folder. One row per
  folder, at least 56px, whose button opens it, with a chevron; a Git repository
  has "Git repository" under its name in 12px `text2`, and beside the row's button
  (never inside it) an "Add" button, a 44px square at least, outlined in `line`,
  or "Added" in `text3` when its path is already in the list. While an add runs
  its button says "Adding…" and every Add is off; an add that did not add says
  why in 13px `error` above the rows. Under the rows, "N more folders are not
  shown." when the list was cut, or "No folders here." when it is empty;
  "Loading…" while a folder is read. A folder that could not be read shows why in
  `error` with "Try again" and, when it is not the home folder, "Home folder"
  (48px buttons); while the desktop does not allow it (Settings, Phone), only the line that
  says where to allow it, and the list comes by itself once it is allowed. Opening a folder starts it at the top, and only the newest folder asked
  for shows. Added goes to Workspace with the repository open and its row in view.
  Sideways, the path, rows, and buttons keep clear of the notch as the Workspace
  rows do.
- **Settings** (issue 808), from the gear in Workspace's header, in the demo
  too: a header like New worktree's with Back, "Settings", and the
  connection, then a scrolling list of rows on the surface, in this order.
  "Orchestration" (issue 1093), in the demo too: a switch right of the title,
  off at first, and under it in 12px `text2` "Shows an Orchestration row in each
  repository on this phone. It must be on at the desktop too." While the desktop
  has it off, one more line says to turn it on there.
  "Notify this phone", always shown except in the demo: a switch right of the title, off until the person
  turns it on, which asks for notification permission only then; or, where
  notifications cannot work, no switch, but under the title the reason in
  12px `text2` (the HTTPS address is needed, an iPhone not opened from the
  home screen, a browser without push, notifications blocked in the phone's
  settings, or the desktop's switch off) and the steps that make it work as a
  numbered list in the same type (on an iPhone: Share, Add to Home Screen,
  open Timber from the icon and pair with a new code; the https link comes
  first only when the page is not on it). Notifications are turned on only
  here.
  Then "Worktree colors" (issue 912): the title in 14px `text`, a two option
  switch (the New worktree screen's, options of 44px: "Full color", the
  default, and "Left edge only"), and under it in 12px `text2` "Tap More (⋯) on
  a worktree or a header in the list to pick its tag or color, or press and hold
  it. This choice stays on this phone." It changes the list at once and nothing on the
  desktop or on another phone, and is shown in the demo too.
  Then "Rearrange the key row" (issue 1158): a switch right of the title, on at first,
  with "Hold a key under the terminal to move, remove, and add keys, or change them
  here. The row stays on this phone." under it. While it is on, a second button "Change
  the keys" opens a list of the row in 14px `text`: a 44px row for each key with Up,
  Down, and Remove, 44px each, then "Add a key" with the sheet's chips, and "Reset to
  the default row".
  Then a switch, on at first and always shown (issue 1161), in the style of
  "Notify this phone": "Tap to move the cursor", with its note under it, kept
  on the phone.
  Then "Answer buttons" (issue 1163): a switch right of the title, on at first, with
  "When Claude Code or Codex asks a question, show its choices as buttons under the
  terminal. The phone reads them from the terminal, and one tap types that answer." under it.
  And in the same style "Keep what you type while not connected" (issue 1165), on at first.
  Only where dictation is available (a secure context, and a speech
  recognizer in the browser or a microphone it can record), the dictation rows (issue 461), in the same
  style, kept on the phone: "Pause before listening stops" with a
  slider from 0.5 to 10 seconds and an 88px box in 16px type with "seconds" beside it, each
  at least 44px high. Under them, where the page can record, a switch "Dictate
  through the desktop" (issue 829), off at first, with "The microphone button
  records, and the desktop turns it into words. Turn on Speech to text there
  first, in Settings, Speech." under it; a browser with no recognizer shows
  only this switch until it is on. On an iPhone or iPad only, a row of help with
  no switch (issue 1159): "If the screen does not turn" in 14px `text`, and under
  it in 12px `text2` to turn off Portrait Orientation Lock, with two more
  sentences in the home-screen app (see [docs/phone.md](phone.md)). Then "Report a
  problem" (issue 1188), with a 36px "Report" button and in its note how many
  reports wait, and a switch "Report button on every screen", off at first. Last, a row "Disconnect this phone from the desktop" ("Leave
  the demo" in the demo) with a 36px "Disconnect" button in `text2`, which
  forgets the desktop and goes to Welcome, or leaves the demo. In the
  Workspace header the gear sits against the sun with no gap.
- **Actions** (issues 455 and 807): rows of at least 44px on the surface, each a label
  and a `text3` chevron. Terminal, each saved agent, each saved multiplexer, and
  Run setup are in the start sheet (see Start a session, issue 950); when the agents were
  read and none was found, a quiet 13px `text2` note under the rows says why; "Rebase…",
  "New branch from this one…", and "Open pull request…" are in the Branch sheet (see
  Branch). A row whose folder is missing is off, with the desktop's reason
  under it, which wraps. A pressed row is filled with `bgApp`. Rebase, Run
  setup, and Open pull request open a bottom sheet (radius 16 on `bgRaised`):
  its title in 18px semibold, notes in `text2`, the command in mono on
  `bgPane` under "Runs on the desktop", then how it ended, Run in the `text`
  fill, and Cancel (Close once it worked). Rebase has the
  Onto field with its branches in a 186px box of 44px rows (issue 820). A conflict
  takes the place of the fields, the command, and Run: it lists its files in mono
  and offers "Open a shell" and Close. A pull request's link is underlined `text` and
  opens in a new tab. An agent starts when its row is pressed, with no sheet of its own.
- **Asleep** (issues 1164 and 1221): the Sessions tab ends with an "Asleep"
  heading, as the Sessions heading, and a row for each sleeping session: the
  agent's icon or a shell's, the name, what starts, and the command line in
  mono, whole, never under 44px. One tap starts it and opens it, and the row
  reads "Starting…" meanwhile. A lost conversation says so in the row. One that
  cannot start, or whose start failed, says why under its row with "Start
  fresh". In a snoozed worktree the heading reads "Asleep, snoozed" and has
  "Wake", 44px, which starts every one. A Workspace row says "2 asleep" or
  "snoozed".
- **Start a session** (issue 950): with sessions open, the Sessions tab starts
  with a "Sessions" group heading and, at its end, a plus of 44px by 44px in
  `text2`, no fill, radius 10, a `line` fill while pressed; off at 40% opacity
  while not connected. With none open, the plus is 72px, round, `bgRaised` with
  a 1px `line` border and the icon in `text`, in the middle of the tab over the
  13px `text2` "No sessions are open in this worktree." The plus opens a bottom
  sheet titled "Start a session" (radius 16 on `bgRaised`): "Run a command" in
  the 12px label style, a 48px mono field at 16px on `bgPane` (radius 12, 1px
  `line`, placeholder `npm run dev` in `text3`) with an 80px Run in the `text`
  fill beside it, and a `text2` note that it runs in the person's shell so
  aliases work; then, edge to edge, Terminal (the shell icon), each agent (its
  20px `AgentIcon`, or the generic agent icon), and each multiplexer (two panes
  in `text2`), 56px rows; then a "Set up" heading and Run setup, neither on a
  primary checkout; then Cancel.
  What did not start shows in the error color above the rows, and the typed
  command stays. Sideways the plus keeps clear of the notch, and the sheet is
  560px wide in the middle.
- **Close a session** (issue 813): an x of 44px by 44px in `text2`, with no
  fill and radius 8, beside each session row's chevron on the Sessions tab, inside
  the same 1px `line` rule as its row. On a running session it opens a bottom
  sheet like the other sheets, titled "Close <name>?", with one note in `text2`,
  then "Close session", outlined 1px in `error` with its label in `error`
  (reading "Closing…" and dimmed while it runs), and Cancel. No command is
  shown, since none runs. A failure shows in `error` in the sheet, which
  stays. A tap on the backdrop cancels unless it is running. On an ended session
  the x closes it with no question; a failure shows above the list in `error`.
- **Branch** (issue 807): a 44px square button with a 1px `line` border on
  `bgRaised`, the branch icon (18px, stroke in `text`) with the word "Branch" in
  11px `text` under it (issue 1496), in the Worktree
  header before the connection status and in the Terminal header after Stop;
  while pressed it is filled with `line`. It opens a bottom sheet like the other sheets, titled "Branch", with
  the rows "Rebase…", "Merge in <base>…" (issue 1629), "New branch from this
  one…" (issue 820), and "Open pull request…" running to the sheet's edges between 1px `line` rules, then Cancel. A tap on the dimmed backdrop
  closes this sheet; choosing a row replaces it with that action's sheet. The
  phone's back gesture closes whichever sheet is open.
- **Merge in** (issue 1629): the sheet is titled "Merge into <name>", with
  the desktop's notes, its "Merge in" field, the command, and Run, which is
  off while the desktop's Timber cannot merge. A conflict lists the files and
  offers "Open Changes" and a shell; a failure that may have left a merge in
  progress offers "Open Changes". The Rebase sheet shows Rebase's hint, and
  its link replaces it with this sheet.
- **Done** (issue 458): the Branch sheet's last row, "Done" in `error` with
  "Remove this worktree through Timber" under it in 13px `text2`; not on the
  primary checkout. While phones may not, it is off and says why in that line.
  It opens a sheet like the other sheets, titled "Done with
  <name>": a note in `text2` on what goes and when the preview runs out, then
  the list of what goes (each path in mono with its kind in 12px `text2`,
  separated by 1px `line` rules, scrolling inside the sheet when long), then
  the desktop's cautions in `error` when they apply (commits that exist only on
  the branch that goes, the ignored files that are deleted, and why Timber could
  not list the changed files, each in the desktop's words), then "The review
  stays on the remote for its author." in `text2`, or, when the worktree's pull
  request is yours and merged (issue 1531), what the preview says of the remote,
  in `behind` when the review may be deleted. Next come the checks "Keep the branch" and "Keep
  ignored files" with a 13px `text2` line each, then, for your own merged pull
  request, "Delete the review for everyone" with the desktop's line under it,
  starting on, and off and disabled while the branch is kept ("Keeping the
  local branch keeps its review too."), "Timber command for the
  preview" with the `timber __ide-done preview` command in the mono command
  box (shown while the preview is asked, so before it runs, and with the
  preview), "Runs on the desktop" with the apply command in a second mono box,
  "Remove worktree" outlined 1px in `error` with its label in `error`
  ("Removing…" while it runs), and Cancel. Above it, when they apply, the
  sessions that end in `behind`, and this phone's edits that are not saved, with
  "Discard these edits" outlined in `error`: while there are some, "Remove
  worktree" is off. A refusal or failure of the removal shows in `error` in the
  sheet with "Preview again". A preview Timber refused
  (for example "Keep ignored files" while there are ignored files) shows its
  reason in `error`, the checks (changing one asks again), the preview
  command, "Preview again", and Cancel, with no Remove worktree. A review that
  was not deleted is said after the removal, above the Workspace list: "Removed
  <name>. Review not deleted: <name> (<reason>).", with Dismiss.
- **Discard** (issue 458): in the Changes tab's Uncommitted list, a "Discard"
  button outlined 1px in `error` (radius 8) with its label in `error`, at the
  right of the Staged, Unstaged, and Untracked group headers, never Conflicted.
  It shows once the desktop is known to allow it; while it does not, one line
  in `text2` under the list says where it is turned on.
  It opens a sheet, outside the list's pull-to-refresh area, titled "Discard n
  <group> files" with its notes in `text2`, "These changes will be lost" and
  every file (as Done's list), "Runs on the desktop" with the Git command in
  the mono box, then the button and Cancel. The first tap of "Discard" arms it:
  it then reads "Discard n files", above it "Tap again to discard." in `text2`,
  and the second tap runs it; a tap in the first 400ms after the sheet drew or
  after the button armed is ignored. A refusal shows in `error` in the sheet
  and disarms the button.
- **New worktree** (issues 455 and 821): a back chevron and "New worktree"
  with the repository in mono, which the form does not repeat. The desktop's
  switch (New branch, Existing branch) full width, each option 44px high. A
  Name field (44px, radius 10, with the desktop's issue list floating under it,
  and for a picked issue the desktop's "Linked to #42" line in 14px with a 44px
  "Remove link" at its end)
  or, for Existing branch, a Branch field with its list inline. Tag chips and
  Start chips (44px, radius 10,
  `bgRaised` with a 1px `line`; every Tag chip has a 10px dot in its tag color, and the chosen one a 2px
  border in the same color, the chosen Start chip a 2px `text` border), the
  Tracker field when two or more trackers are set up, the desktop's Workflow
  field when the repository has workflows (issue 918; a workflow that sets its
  agent or turns it off says so in `text2` in place of the Start chips; one
  that is gone, or a list that could not be read, says so in `error`, the latter
  with Retry, and Create worktree is off), a
  "Run setup scripts" switch, and "Runs on the desktop" with the `timber new`
  command and, with setup on, the setup command. Cancel and Create worktree
  (the main button, "Creating…" while it runs) sit side by side in a bar fixed
  at the bottom, 48px high with the safe area below, while the form scrolls
  above. A bad name or a refusal
  shows its reason under the field in `error`. The button says
  "Creating…", "Setting the tag…", "Starting setup…", or "Starting…" while it
  runs, and never waits for setup: an agent that waits for it is started later
  by the page, and Workspace says so in `text2` above the list.
- **Workflows** (issue 918): the repository's workflows in Timber's order, with
  a 1px `line` between them: the name, the description and the agent it starts
  in 13px `text3`, in the desktop panel's words, and two buttons side by side,
  "Start here" and "New worktree" (44px, radius 12, `bgRaised`). Start here
  opens a sheet, "Start <workflow> in <worktree>": the "Run setup scripts"
  switch (on a primary checkout off and disabled, with the desktop's sentence
  under it), then "Runs on the desktop" with each step's sentence and its command,
  and Run. When the agent did not start, the sheet stays with the reason in `error`
  and the steps as they are now. A list that could not be read gives Timber's reason in `error` with
  Retry, and an empty one the desktop's words.
- **Issues** (issue 919), from the Issues row of an open repository on
  Workspace: the first row of its list, before the worktrees, at least 44px high on the surface with the rows'
  `line` divider, the sidebar's 13px board icon in `text2` and "Issues" in 15px.
  The issue asked for a button in the repository's header, but the phone has a
  row, which leaves the header as it is and leaves room for more
  rows of the repository. A folded repository shows no rows, so no Issues row.
  The screen's header has Back, "Issues",
  and the repository's name. Under it a row of the same tabs as Worktree's, one
  per column, the count beside its name in 12px `text2`; the row scrolls
  sideways. The panel below scrolls: the toggles "Current sprint" and "Assigned
  to me" as 44px chips, then a 16px search field and a "Filters" chip that says
  how many are set ("Filters (2)"), all on one line sideways; then the board's
  lines in 13px `text2`, a failed read's in `error`. While the desktop allows
  it (issue 1166), a "New issue" chip is on a line of its own under the search,
  and at the end of the one line sideways. It opens a bottom sheet titled "New
  GitHub issue in timber" with Title, Description, a line for each part it takes
  from the toggles, the command, and "Create issue"; what was made is the first
  line over the list. An issue is a row on the
  surface with a `line` divider: its key in mono at 12px with its status (only
  where the columns do not say it), "Blocked" in `error`, and "Worktree"; its
  title in 15px; up to three labels as dots and names, then "+n"; and its
  assignee, or "Unassigned", in 12px; and a chevron, or the browser arrow for an
  issue of another repository. A column with none says "No issues here." When
  there is nothing to lay out, the title is in 16px weight 600 with the reason
  under it, and a command to sign in is in a commands box under "Run this on the
  desktop". Filters is a bottom sheet with Tracker (when two are set up), Label,
  Blocked, the people as chips, "Clear filters" when any is set, and Done; each choice
  applies at once.
- **Orchestration** (issue 1093), from the Orchestration row under an open
  repository's Issues row: the same row with the sidebar's icon of four tiles,
  and "1 needs you" at its end in 12px `behind`. It shows only while the switch
  is on here and at the desktop. The screen's header has Back, "Orchestration",
  and the repository's name. Under it in 12px `text2`: the desktop's summary, its
  workers-at-once line, and what is still being read. Then the groups, each name
  in 13px weight 600 with its count in `text2`. A worker is a square card on the
  surface with a 1px `line` border and radius 10, at most 440px wide, and a
  `behind` border when it needs you. Its head has the issue in 14px weight 600 on
  two lines at most, its state with the arena screen's mark, and the desktop
  tile's line in 12px `text2`. In the middle are the agent's last lines in 11px
  mono on `bgPane`, cut at the right and at the top. The foot has its changes or
  its pull request in 12px `text2`, then "Pull request" and "Open", 44px high. A
  merged issue is a line without the middle. A queued one (issue 1094) has its
  command in 11px mono on `bgPane` under that line, then "Start now" and
  "Remove", 44px high. "Dispatch…" is the main button across the foot. What went
  wrong with a press is under the lines, in `error`.
  While something waits to be answered (issue 1236), the questions take the
  lines' place in the middle of the card, one under the other in one area that
  scrolls: first the agent's own, when the phone can read it in the lines it
  follows, then each `timber crew ask` question, oldest first, under 1px
  lines. A choice is a button at least 44px high, as on the Terminal screen. A
  crew question also has a box "Your answer" with "Send" beside it, so both are
  in view sideways too. The orchestrator's questions are on its card, the
  first one, in no count.
  The phone's "Answer buttons" switch is the Terminal screen's alone: these
  buttons show without it. Why an answer did not arrive is under the lines at
  the top of the board, with the issue's number. When nobody heard whether it
  did, the line says so.
  A message that waits for the worker (issue 1529) is in the same area, under
  what it asks: its words whole in 13px, why it waits in `text2`, then "Remove"
  and, where a press can do something, "Send now", "Type without Enter", or
  "Send again", 44px high. So the card shows no last lines while a message
  waits, also one that goes by itself once the agent is idle. A press on a card
  that just moved does nothing. Merged and queued lines show none, and neither
  does a race's card.
  Sideways the lines under the header are one line, and the groups stand side by
  side with their names above. Every card is a square as high as the row,
  queued and merged ones too, and one with two buttons hides its foot's text. A
  queued one's command scrolls in the room that is left, and "Dispatch…" is a
  44px button at the right of the header, before the connection's state as other
  header buttons are.
  A race (issue 1324) is one card, under Working or Needs you: the head with the
  issue, its state, and "Arena <name>"; then a row for each agent with its
  attempt and agent in 13px, its state with the mark, and "Open" 44px high,
  with that agent's crew questions under its row, between 1px lines; then what
  the orchestrator recommends in 12px `text2`; and "Open arena" at the foot.
  Upright it is as tall as its agents need, not square. Sideways it is a square
  like the others, and the agents scroll inside it.
- **The orchestrator and its plan** (issue 1243). The first card, under
  "Orchestrator", is there whether or not one runs: its state with the mark,
  its agent and "Main checkout", its last lines or what it asks, "Plan…" and,
  with a conversation, "Open". With none running the middle says why Plan is
  off, or that Plan starts it. Asleep, Open goes to the Sessions tab, where it
  is woken. The next card, under "Plan", is there while there is a plan, a task
  outside it, or Pause: "Pause" or "Resume" and "Review" 44px high, then the
  tasks outside the plan with "Start it" and "Refuse", the proposed plan, and
  the approved one. Each task shows its place in the order, title, agent and
  model, issue choice, commands, and its brief behind "Brief". What the app
  adds under every brief (issue 1242) is behind "What every agent is sent
  after its brief", under the tasks outside the plan and on Review plan. Upright the
  card is as tall as its tasks; sideways it is a square of the row that
  scrolls inside.
  **Review plan** has New worktree's header, one column, and foot, with "Send
  back" and "Approve". Every task can be edited, moved, or removed, with the
  desktop card's fields, commands, and reasons. A plan that changed while the
  screen is open replaces it under "The plan changed. This is the new one.",
  and the next press waits half a second. One decided elsewhere closes the
  screen, and the board says so. Approve is off, with the reason over the
  foot, while a task creates an issue and the phone may not, or while the plan
  is too large for one message.
  **Plan work**, from "Plan…", has the Plan box's words: the goal, the tracker
  and its open issues to tick, "Runs on the desktop" with the command that
  starts the orchestrator (or that the running one takes the plan), the exact
  message, then "Cancel" and "Plan".
- **Dispatch issues** (issue 1094), from the board's "Dispatch…": New
  worktree's header, one column, and foot, with Cancel and "Dispatch 2". The
  desktop dialog's sentence in 13px `text2`, Tracker (when two are set up), and
  "Open issues, 6" over a row per issue with a `line` divider: a tick at least
  44px high, the key in weight 600 with the title in 14px, and the note in 13px
  `text2`. A ticked issue has a Workflow picker and, under "Agent", chips or the
  workflow's own agent; why it cannot start is in `error`. A "Race" box, 44px
  high, puts two or more agents in their place (issue 1324), each a picker with
  its Model and Effort, with "Add agent" and, over two, "Remove", all 44px
  high, then the desktop's hint and a line for each agent that cannot race.
  Then Workers at once
  with its hint, and "Runs on the desktop" with a commands box for each issue,
  or "Tick an issue to see its command."
- **Issue** (issue 919), over the Issues screen: Back and the key, then the
  title in 18px weight 600, "Open worktree" or "Start work" as the main button,
  "Move to", and "Open in GitHub" (or Jira, or Linear) as second buttons, the
  fields in columns at least 140px wide (12px `text2` names over 14px values),
  the labels, "Blocked" and "Pull requests" as rows that open in the browser,
  then "Description" and "Comments" in plain text. Why Start work is off is
  under it in 13px `text2`. "Move to" opens a bottom sheet with a row per status,
  off with its reason in `text2`; a choice shows the command and Run, as the
  other action sheets do. How a move went is under the title. While the desktop
  allows it (issue 1166), "Assign to" is a second button after "Move to" and
  opens the same kind of sheet with the people and "Unassigned", the one who has
  it off. Under the comments are a comment box, its command in 13px `text2`, how
  the last one went (a failure in `error`), and "Comment" as a main button.
- **Worktree**: opens on the tab, session, file, or diff last shown in that
  worktree, where it was scrolled to (issue 911), with no word or mark that
  says so; a worktree new to the phone opens on Sessions. A back chevron, the worktree's name, and "repository · ↑n"
  in mono; under the header, when the worktree has a pull request or its
  pull requests could not be read (issue 819), a line at least 44px high
  with a 1px `line` above it: the progress mark, "PR #42" in 13px weight 500
  `text`, its markers in 12px `text2`, and a `text3` chevron, or the quiet word
  in `error` in place of the number and markers; it is on every tab and
  chooses the Pull request tab; the Sessions, Changes, Files, and
  Pull request tabs (the row scrolls sideways when they do not fit); the selected tab has a 2px `text` underline.
  After them "More" (issue 916) in `text3`, at least 44px square, behind a 1px `line` on its left, which
  stays in view while the tabs scroll. It opens a bottom sheet titled "Views", with a row for each view of the
  desktop's side panel that the phone has, in that panel's order, between 1px `line` rules, then Cancel. While a
  view without a tab of its own shows, the button has its name ("Chops") in weight 500 `text` with the 2px
  underline, and no tab is selected. Sessions has a 60px
  row per session with an agent or shell icon, its name,
  and under it its status in the desktop's words and color, such as
  "Working, 40%" or "Needs you: approval", or "Shell" for a plain shell,
  and a `text3` chevron on the right: tapping the row opens the session on
  the Terminal screen (issue 450). A name too long for its line wraps, and the
  row grows. Beside the chevron each row has a pencil, "Rename <name>", 44 by
  44 (issue 1493), and after it an x that
  closes the session (issue 813). At 360px or less, a row with "Mark read"
  has its buttons on a line under it, so the name has room. The pencil opens a
  sheet "Rename session" with the name in a field, selected, and Save and
  Cancel. No command is shown, since none runs. Save is off, with the reason,
  for an empty name ("A name cannot be empty.") and while not connected. A save
  that was not sent says "The name was not saved", and one that got no answer
  "The name may not have
  been saved". Sleeping sessions have no pencil. A Done, Error, or crash nobody has seen has a
  "Mark read" button between the row and the x (issue 815: not inside the row, a
  44px target, `text2`, underlined, off while not connected); once read, on any
  device, the row says "Done, seen" in `text3`, the desktop's words. The plus
  over the rows starts a session (issue 950; see Start a session). After a
  session open on the phone is
  closed, on the desktop or from another phone, the list says "The session
  was closed." above the rows. An agent's icon is its
  mark, drawn by the desktop's `AgentIcon` at 20px (one-color marks in the
  text color); an agent the registry does not know has a generic agent icon
  in the outgoing color, and a shell the shell icon in `text2`.
- **Chops** (issue 916), a view opened with More: Commands and Prompts with
  their counts, the same control as Uncommitted and Base on Changes; then the
  chops under "Favorites" and "Other chops" group headings, or with no heading
  when none of the kind is a favorite. A row is at least 56px: the name, where
  it comes from beside it in 12px `text3` in the panel's few words, under them
  its description or the first line of its text, and a `text3` chevron. An empty
  kind, chops turned off, and a damaged file each say so in the panel's place.
  A tap opens a bottom sheet like the other sheets: the chop's name, its
  description, for a chop from the repository whose text it is, then the whole
  text in mono on `bgPane`, under "Runs on the desktop" for a command and
  "Prompt" for a prompt. A prompt has "Send to" chips of 44px above its text, the
  running agents and "A new <agent>", the chosen one with a 2px `text` border.
  The main button is Run or Send, "Running…" or "Sending…" while it waits. A
  chop that changed meanwhile shows its new text and why nothing started.
- **Containers** (issue 1621), a view opened with More: the desktop's
  Containers list, the same groups, words, and dots, under the Worktree
  screen's tabs. Groups are in the Workspace list's order. A line is at
  least 56px, and its buttons are always there, 44px each way: Stop or Start,
  and ⋯. A worktree's heading has ⋯ too, since a phone has no right-click.
  A tap on a line or ⋯ opens a bottom sheet with the name, what the desktop
  says on hover (image, state, since when, where each port leads), and a row
  for each action, off with why. Every action, Stop and Start too, opens a
  sheet with the containers' names and the exact Docker command under "Runs
  on the desktop", then the button, such as "Stop 1 container". Remove's
  button is in `error` and the sheet says volumes are kept. The sheet closes
  at once, and the lines say "Stopping…" until the containers were read again.
  What failed shows in red under its group, with Dismiss. A host port is plain
  text: its default address is the desktop's own, so there is no Open in
  browser or Copy link. "Expected" marks are made on the desktop only; those
  marked show under "Expected", and Stop all and Remove stopped leave them
  out. With "Allow Done, Discard, and removing containers from phones and
  computers" off, Remove is off and says so. The view reads at once, about
  every 5 seconds while it shows and the page is in front, and with the
  desktop's window hidden too.
- **Pull request** (issue 819), the Worktree screen's fourth tab, read-only,
  on a scrolling panel with 8px plus `--safe-bottom` below it: a block on the
  surface with the title in 18px weight 600, the state (weight 500, `text`),
  number, and base in 13px `text2`, and a "Open in browser" second button; then
  each section under a heading that is a button of at least 44px (12px, weight
  600, uppercase, `text3`, with its count, "Checks · 4", and a `text3` chevron
  that turns down while it is open, with no motion for reduced motion). Checks,
  Review, Comments, and Description are in that order, then the issue's own
  "Issue" and "Issue comments · n" in the same style. A section's lines are on
  the surface with 12px 20px padding and 13px `text2` (the first words of a
  review in `text`, and in `error` when changes were requested or checks fail); a check or
  reviewer is a row of at least 48px with its name in 14px, its result in
  12px `text2` (`error` when failing), and a 10px `text3` arrow where it
  opens in the browser. A comment thread has its place in mono, a line with
  "Written on line 12 · outdated · resolved" that wraps in 12px `text2` ("outdated" in `modified`), then
  each comment with its author in weight 600, its time in 12px `text2`, and its
  text in 14px on `pre-wrap`, a reply set in with a 2px `line` rule. The issue's
  title is 16px weight 600.
- **Changes** (issue 453): "Changed · n" as a 12px, weight 600, uppercase
  label in `text3` with 0.04em letter spacing and padding 16px 20px 8px
  ("Changed · 5,000+" when the list is cut off, with "Only the first 5,000
  changed files are listed." at the end), then a smaller label of the same
  style for each group the desktop has, in its order: "Merge conflicts · n",
  "Staged · n", "Unstaged · n", "Untracked · n". One row per file, 52px
  tall at least, padding 6px 20px, a 1px `line` divider, in mono: the status
  letter (18px wide, 12px, weight 600) in `modified` for edits and renames,
  `untracked` for new and copied files, `error` for deleted and conflicted
  ones; the file name at 13px with its folder at 11px in `text3` under it
  (a renamed file adds "from old/path" there); then `+n` in `untracked` and
  `−n` in `error`, 12px, each only when more than zero. "Reading changes…"
  while it loads, "No changes" for a clean worktree, and the message in
  `error` when the read fails. Pull down to read the list again. Under the
  list, a "Commit…" main button opens the Commit screen. Above the list
  (issue 816), "Compare with" is a 12px uppercase `text3` label over a
  two-button group, Uncommitted and Base, 44px high, on `bgRaised` with a
  1px `line` border and 10px radius, the chosen one on the surface in `text`;
  under it, in `text3` mono 12px, what is compared (`origin/main @ a1b2c3d`,
  or "Last commit"), and, when Base cannot be used, the reason in 13px `text2`
  (`role="status"`). "Commit…" is not drawn for Base. Under that control,
  for both comparisons (issue 818), a "Commit history" row, at least 44px
  high, in the list's row style with a chevron, opens the commit history; it
  is not a tab.
- **Commit history** (issue 818, `data-screen="commits"`): a header like the
  Diff's with a 44px back chevron ("Back to Changes"), "Commit history" at 18px,
  and the worktree's name under it in 12px `text2`, and the connection on the
  right. One row per commit, newest first, at least 56px: the subject at 15px,
  weight 500, cut with an ellipsis ("(no message)" when empty); under it the
  author and the age ("Ada, 3 days ago") at 12px `text2` and, at the right, the
  short hash in mono 11px `text3`; the full date is the row's title. No lanes
  and no badges, which the desktop's graph has. "Reading commits…" while it
  loads, "No commits yet" for an empty history, and the message in `error`
  when the read fails, as on the Changes tab. Pull down to read the newest
  page again. The next page is asked for as the end comes near; "Reading older
  commits…" shows at the end while it runs. A page that fails leaves the list
  as it is and shows its reason in `error` with a "Try again" button (a 48px
  second button), and is not asked for again until it is pressed. At 1,000
  commits a note says that older history is in a terminal.
- **Commit** files (issue 818, `data-screen="commit-files"`, since "commit" is
  the Commit form): a header with a 44px back chevron ("Back to Commit
  history"), the whole subject wrapped at 15px, weight 600, and under it, wrapped
  too, the author, the full date, and the short hash in 12px `text2`. Under it
  the files as the Changes list draws them, one row each, with "Changed · 3"
  above and no group title, "No files changed" for an empty commit, and the
  note that only the first 5,000 are listed when it is cut. A file opens the
  Diff screen with "Back to files" and Previous file and Next file through the
  commit's files. A commit's diff has no row for unchanged lines.
- **Merge conflicts** (issue 817): under the group's label, what Ours and
  Theirs are in 13px `text2`, and under each conflicted row two 44px buttons,
  Ours and Theirs, side by side. While a merge or rebase is in progress, a box
  over the list with a 1px `line` border, 12px radius, and 12px padding says
  where it stands in 13px `text2`, and once no file is in conflict has
  Continue and Abort, Abort in `error`. Each opens the bottom sheet the other
  actions use; its button says "Keep ours", "Keep theirs", "Continue", or
  "Abort rebase", the last filled in `error`. When the desktop does not allow
  it, the reason takes the place of the buttons.
- **Commit** (issue 454): the title "Commit to <worktree>" at 18px, weight
  600. Its rows are in a `bgRaised` box with 12px radius and padding 4px 14px,
  one per entry of the Changes list, each at least 44px tall with a 1px `line`
  divider. A row has an 18px box in the `ahead` accent, then the path in mono
  at 13px, with its group ("Staged", "Unstaged", and so on) in 11px `text3`
  under it. Then "Message" in 13px `text2` and a 106px field in Geist 16px, on
  `bgRaised` with a 1px `line` border and 10px radius. "Runs on the desktop" is
  in 13px `text2`, and the commands sit in a box of Geist Mono 12px at line
  height 1.6 on `bgPane`, with 10px radius, one line per command. A failure
  shows in mono in `error` above the button. The 48px Commit main button comes
  next, and when it is off the reason is under it in 13px `text2`. Pull and
  Push are 44px `bgRaised` buttons with 12px radius, side by side, with their
  labels in 14px `text`. A bottom sheet over a dimmed `bgApp` backdrop lists the
  steps and Run. After a commit, Changes shows `Committed “<subject>”.` in 13px
  `untracked` above the list.
- **Diff**: a header like the worktree's with a 44px back chevron ("Back to
  Changes"), the file's path in mono at 14px, weight 500, and under it
  "Read-only · +n −n" at 12px in `text2` with the counts in `untracked` and
  `error`, and the connection on the right. The pane is `bgPane`, Geist Mono 11.5px at line height 1.7, and
  scrolls both ways, so a long line scrolls sideways. A hunk header or a
  header line such as "rename from a.txt" has padding 4px 12px, `text3` on
  `bgMain`. A line has padding 0 12px and a marker column: "+ " on the
  `diffAdded` tint, "− " on `diffRemoved`, both in `text`, and the changed
  words in a pair of lines on `diffAddedWord` and `diffRemovedWord`;
  context lines are in `text2`, and Git's notes such as
  "No newline at end of file" in `text3`. Code is colored as the editor
  colors it, by the theme's terminal colors (issue 816), after the plain text
  has drawn. Between hunks, and after the last, a gap is a button the full
  width of the pane, at least 44px high, on `bgMain` with 1px `line` borders,
  "Show 12 unchanged lines" in Geist 13px `text2`, its label staying at the
  left edge while the pane scrolls sideways; at the limit of 5,000 lines it
  says "Too many lines to show here" in `text3` and is off. When the list has
  more than one file, the header has Previous file and Next file, 44px
  buttons, with "2 of 7" between them in 13px `text2`, on a second line
  upright and in the one 53px line sideways. In place of the diff one line says
  "Binary file, not shown", "Too large to show", "Empty file", "No line
  changes", "No longer changed" (then back to Changes after 1.5 seconds), or
  the error text. A changed picture shows in place of "Binary file, not
  shown" (issue 1528), as the desktop's Unified layout shows it: Before over
  After, each as wide as the pane at most, scrolling with the pane. The phone
  shows pictures up to 5 MB, and says so for a larger one.

- **Files** (issues 822 and 915): the tab between Changes and Pull request. A search field
  at the top, 44px tall at least, in 16px type so a phone does not zoom in,
  with autocapitalize, autocorrect, and spellcheck off, on `bgRaised` with a 1px
  `line` border and 10px radius. Under it, one bar that does not scroll away:
  Up (44px, "Up to <parent>"), the path of the folder in sight in mono at 12px in
  `text2` (the worktree's name at the top; a long path is cut at its start so its
  end stays), and Fold all (44px, "Fold all folders"). Under the bar, the
  worktree's folder as a tree (only the rows near the screen are drawn, a
  placeholder of the same height standing for the rest, so the scroll bar is the
  whole tree's): a full-width row per entry, 44px, in mono at 13px,
  indented 16px a level, with a `text3` chevron before a folder that turns a
  quarter turn when it is open and the desktop's 20px icon (Material Icon Theme,
  open or closed for a folder, the file's icon for a link; a blank box of the same
  size until the icons have loaded). A folder is read when it opens; a 44px line
  under it says "Reading", why a read failed (in `error`), "Empty", or "n more not
  shown". An entry Git ignores is in `text3` and said as "ignored" to a screen
  reader, and a link has the word "link" at the right, when Settings, Layout, Show
  ignored files is on. Focusing the field opens the search: its "×" (44px,
  "Close the search", or "Clear the search" with text, one tap clears and leaves)
  and, in the bar's place, a choice Names | Text styled as Compare with, and for
  Text a "Whole word" toggle. By name, with nothing typed, "Recently opened" over
  the files opened lately that are still listed, or "Files you open show here.";
  with text, at most 50 rows with the icon, the name in mono at 13px and the
  folder at 11px in `text3`, "ignored" at the right for an ignored file, the
  recent matches first; "No files match "<text>"." for none, "Listing the
  files…" while the list is read, and under the rows "Some files are not listed,
  so a file may be missing from these matches." when the list was cut. By text,
  300 ms after the typing pauses: a line "3 matches in 2 files" (or "Searching…"
  while a newer search runs and the old rows stay), then per file a header (icon,
  name, folder, count) and a 44px row per line in mono at 12px with its number and
  the line, the match marked, cut with an ellipsis (a match more than 24
  characters in has the front of the line cut, and the row starts with "…" and 12
  characters before the match); "No file holds "<text>"." (and
  " as a whole word") for none, and the desktop's note when a limit cut the
  answer. A failure shows in `error`; "The search was interrupted. Pull down to
  search again." when another phone's search stopped it twice. Pull down to read
  it again, and the text again. The open folders, the text, the choice, and each
  list's scroll stay through a file and another tab.
- **File** (issues 822 and 915): a header like the diff's with a 44px back chevron ("Back
  to Files"), the file's path in mono at 14px, weight 500, "Read-only" under it
  at 12px in `text2` while the phone cannot edit it (since issue 823: not a
  text, or Let phones edit files off), an Edit button before the connection
  when it is a text with no unsaved edit kept, and the connection on the
  right. On the second line (the
  same line sideways, where the header stays 53px): "Path copied" or "The path
  could not be copied." for a moment, a 44px Copy path button, a 44px "Diff"
  button when the file is changed (uncommitted, or since the base), and, when the file was
  opened from a list of more than one file, Previous file, "2 of 7", and Next file
  as the diff's header has them (no going round). The pane is `bgPane`,
  Geist Mono 12px with 20px lines that never wrap, and scrolls both ways; each
  line has its number in `text3` in a gutter that stays at the left edge. A file
  opened from a text result has its line in the middle of the pane, tinted with
  `fillSelected`. The
  text shows plain at once and is colored by language as the editor's is, from
  the theme's terminal colors, as soon as the colors have loaded. A picture
  shows centered, at most the pane's width, on a checkered ground, with
  "PNG · 2 KB" under it in `text2`. One line in the page's own font says why
  there is no text: "Binary file, not shown", "Empty file", "Too large to
  show: this file is 21,000 lines. The phone shows files up to 1 MB and 20,000
  lines.", "This picture is 6 MB. The phone shows pictures up to 5 MB.", and
  the reasons a file is gone, not a file, outside the worktree, or not read.
  Why a re-read failed shows in `error` above what stays. The page never scrolls.
  Diff opens the file's diff over it, labelled "Back to the file", with no
  stepper; Back returns to the file where it was scrolled to (a place of 0 too,
  over the centering on a text result's line, which stays tinted).
- **Editing a file** (issue 823): in place of the whole File screen, so Copy
  path, Diff, and Previous and Next are not there while editing. The File
  screen's header with "Stop
  editing" as its back chevron, the path, and under it the state in 12px
  `text2` ("Editing", "Unsaved edits", "Saving…", "Saved"), and Save on the
  right before the connection. Under the header, a row of 44px buttons on the
  surface with a 1px `line` underline: Undo, Redo, Find, and Go to line, which
  open a bar of one 16px field (Find adds the count of matches and the
  previous and next match; Go to line adds Go and Cancel). The text is
  CodeMirror at 16px, so an iPhone does not zoom, colored as the preview is.
  Under it, the Terminal screen's row of keys: Tab, the arrows, and the
  characters a phone keyboard hides. A button press leaves the keyboard with
  the text. The screen ends where the keyboard begins. Notes sit under the
  header: why saving is off ("Editing files from phones and computers is off. Turn it on in
  Settings, Phone, on the desktop."), a file changed on the desktop with "Load the
  desktop's" and "Save mine over it", a failed save, and "This file changed on
  the desktop and was read again." The File screen offers unsaved edits kept
  on the phone with how long ago they were kept, and Restore and Discard.
- **Bots** (issue 917), a view opened with More: one block per bot on the surface, with a 1px `line` under
  it. Its first line, 44px at least, has the name at 15px, weight 500, the
  state in the desktop's words at 12px ("On" in `ahead`, "Needs approval" in
  `modified`, "Invalid" and "Cannot run" in `error`, "Off" in `text2`), and
  the switch of Settings in a 44 by 44px target. Under it, at 12px in `text2`:
  what the switch does, in the words of the desktop's tooltip, the summary, the
  problem in `error`, "Approve <bot> on the desktop to turn it on." in place of
  a switch the phone cannot offer, the Slack line in the desktop's colors, and "Last, 10:32: " with the newest log line, with the day
  before the time when it was not today. Each session it started is a row in an
  8px rounded 1px `line` border: the agent's mark, the issue's key and title,
  its status, and a chevron. Every switch is at half strength while the desktop
  answers or is not connected, and the pressed one until its new state is read;
  why it did not change shows in `error` above the list. Pull down to read again.
- **Terminal** (issue 450): a header like the worktree's with a 44px back
  chevron ("Back to <worktree>"), the session's name in 16px semibold, a
  button with a pencil after it that opens the Sessions tab's rename sheet
  (issue 1493; 44px to the finger, without making the header taller), and
  under it "worktree · Agent" or "worktree · Shell" in 12px `text2` (a later
  issue puts the live status there), and on the right Stop, 36px high,
  outlined in `error` with its label in `error`, and after it the Branch
  button (issue 807). Before Stop, an "Aa"
  button, 44 by 44, 15px semibold in `text`, opens a row under the header (issue
  811) on the surface with a 1px `line` underline: a smaller button ("A" at 12px
  and a minus), the size now in 13px mono ("12px", a fit size to one decimal),
  a bigger button ("A" at 20px and a plus), and "Fit to width" at the right;
  each at least 44px high and wide, radius 8, on `bgRaised` with a 1px `line`
  border, Fit to width while held drawn filled like Ctrl held. Smaller is off at
  8 and Bigger at 24, from 8 to 24 in steps of 1, 12 by default; Fit to width
  picks the biggest size at which every column shows, and may go under 8. The
  choice is kept on the phone for every terminal. A pinch on the terminal
  changes it too. While the phone's
  keyboard is open, upright, the header is one line under the safe area with no
  other padding (issue 1490): Back, the session's name, and Stop, then 44px
  high. The second line, Aa and its row, Branch, the plan limits' button, and
  the gear are not shown until the keyboard closes. Sideways the header hides.
  With "Tap to move the
  cursor" on, a 2px ring in `focus`, 1px off and with a 2px radius, goes around the cursor's cell. A notice line under the
  header, 13px `text2` on the surface, says "Not connected", how the session
  ended ("The session ended. Exited with code 3."), or the desktop's reason
  where terminals cannot run. The terminal is xterm.js drawn in the page, in
  Geist Mono on `bgPane` (12px unless the text size says otherwise), in the theme's terminal colors with the
  desktop's minimum contrast. The terminal keeps the desktop's size (issue
  1220): the phone wraps prose again at the columns that fit the text size,
  keeps tables, boxes, and diffs as they are, so the pane scrolls sideways to
  them, and with "Fit to width" wraps nothing. A swipe up goes on into the
  scrollback (issue
  1160), and in Claude Code or Codex, which scroll themselves, the text moves
  about as far as the finger (issue 1492, further on a quick drag in Claude
  Code); it opens on the newest line and follows live
  output while scrolled to the end. Under it, on the surface, the key bar: a
  key row that scrolls sideways, and pinned at its right end, outside the
  scroller, the keyboard button, 44 by 44, radius 8, on `bgRaised` with a 1px
  `line` border, a 22px outline of a keyboard in `text` with a chevron above
  it, up while the keyboard is hidden and down while it is open. The row starts
  with the attach button, Enter, and, where dictation is available (issue 461), the
  microphone. Then come Ctrl, Clear, the other keys (Esc, Tab, ^C, the four arrows,
  Shift Tab, Alt, PgUp, PgDn, Home, End, `|`, `~`, `/`, `-`, Space, Backspace, Del,
  and eight control keys), and Paste, each 44px high and at least 44px wide, radius
  8, on `bgRaised` with a 1px `line` border, in 12px mono; Ctrl or Alt while held is
  drawn filled in `text` with its label in the surface color. The microphone is
  44 by 44 with a 20px line microphone in `text`; while recording it is filled with
  `error` and the icon is drawn in the surface color (3:1 or more on it in both
  themes). A 12px line over the row says what listening does (`text2`)
  or what went wrong (`error`). Through the desktop (issue 829) the
  button looks the same and is red from the tap until recording ends; while the
  desktop turns the recording into words it is back to `bgRaised`, and the
  line says so. Where it is not available it is not drawn at
  all. Attached
  files (issue 866) add four parts. The attach button sits at the start of the
  key row: 44 by 44, radius 8, on `bgRaised` with a 1px
  `line` border and a 20px paperclip in `text`. It is at 60% opacity while the
  keys are off or a send is going. Above the row, under the dictation
  line, the tray lists the files in rows 6px apart, inset 12px at the sides.
  Its list is at most 28dvh high and scrolls inside itself. Each row is at
  least 52px high, with 4px padding and 8px at the left, on `bgRaised` with a
  1px `line` border and radius 10. Its 40 by 40 thumbnail has radius 6 and
  shows the picture covering it, or a 20px page icon in `text` when there is
  no picture. The name is 14px `text` on one line, ending in an ellipsis.
  Under it, 12px `text2` gives the state, in `error` when the file failed or
  was refused. At the right, Retry (13px semibold `text`, at least 44 by 44,
  shown only for a failed file) and Remove (an 18px cross in `text`, 44 by 44)
  have no fill and no border, and are at 60% opacity while a send is going.
  Under the rows, a 12px `text2` note says what the last pick or send said,
  with a 6px gap above it. It scrolls inside itself at 20dvh. On an iPhone or
  iPad, choosing the paperclip opens the phone's own menu of photos, camera,
  and files, and Timber draws nothing of its own (issue 1494). On any other
  phone it opens a sheet over the screen: a backdrop of `bgApp` at 70%
  opacity, and at its foot the sheet on `bgRaised`, with 16px radius on its
  top corners, 20px padding above, 16px at the sides, the phone's safe area
  plus 20px below, and 12px between its parts. Its title, "Attach", is 18px
  semibold. Take photo, Photo library, and Files are full-width 48px buttons
  with radius 12, filled in `text` with the label in `surface`. Cancel is a
  48px button with a 1px `line` border and a `text` label at the regular
  weight. A tap on the backdrop cancels.
  The screen ends above the phone's keyboard, so the keys stay in sight;
  while the keyboard is open the input area keeps no padding for the home bar,
  so the keys are within 8px of the keyboard. While not connected, after the session ended, or while it is not
  followed yet, the keys, the keyboard button, and
  Stop are off and drawn at 60% opacity. A tap on
  a web link opens a new tab (issue 812). For an address on the desktop itself,
  such as `http://localhost:5173`, a sheet like the Commit screen's, "This
  address is on the desktop", shows the address and the same one under the
  desktop's host in mono boxes, with Open and Cancel; a name under `localhost`
  has the first box and Close only. A link shown as other text gets the same
  sheet with its address in one box, "Open this address?".

- **Arenas (Beta, issue 920).** On Workspace an arena's attempts sit under a
  header at least 44px tall on `bgApp` with a bottom line: "Arena <name>" in
  14px semibold, the Beta tag, the sidebar's own detail in 12px `text2`
  cut short with an ellipsis, and a chevron. Each attempt's row shows its
  label in place of the branch. The header opens the **Arena** screen: the
  one-line summary of the desktop's dashboard, the command that counts the
  changes, Compare changes, and one card per attempt on `surface`. A card is
  one button, at least 56px tall: the agent's mark, the label in mono, the
  status with its shape and words, the tool, the time worked ("Working, 14m",
  "Worked 14m"; nothing for an agent that never reports), and how it differs
  from the base. It opens the session, or the worktree. Keep is its own 44px
  button under it, shown while an attempt can be kept. **Compare changes**
  has two 44px native lists, A and B, over one list of every file either
  attempt changed: the path in mono, then "A +12 -3" and "B not changed". A
  file opens the diff screen with an "A: <label> | B: <label>" switch on its
  own line in the header; the switch keeps the file, and Previous file and
  Next file step through the joined list. **Keep** opens a sheet like the
  Commit screen's: the desktop dialog's sentences (what is removed, which
  sessions end, what happens to the name), the exact command, Keep, and
  Cancel. Keep is off until the attempts were read again, and while this phone
  has edits that are not saved in an attempt that goes: the line above Keep
  names the files, with "Discard these edits" outlined in `error` under it (issue
  458). What was done to
  each attempt then takes the sentences' place. When no answer came the sheet
  says that what it did is unknown. When the winner took the arena's name
  and the arena is gone, Workspace shows the outcome, with Dismiss.

Statuses take the desktop's words and colors: Working and Running in
`ahead`, Needs you in `behind`, Done in `untracked`, Error and Crashed in
`error`, Idle and Stopped in `text3`, from the one stylesheet both pages
import (`src/mainview/status-colors.css`). A row says the status alone, without
its progress, reason, or exit code, so it keeps its width.

When the socket closes, Workspace and Worktree say "Not connected".

## Look

Dark, neutral surfaces with hairline dividers instead of boxed cards. One
typeface for the interface and a monospace face only for terminals, diffs,
paths, and commands. Color carries meaning only: amber for incoming commits
and for an agent that needs you, blue for outgoing commits and running or
working agents, yellow and green for file changes (green also for an agent
that is done), red for destructive state, for errors, for a closed pull
request, and for a crashed agent, amber for rewritten state, and purple for a
merged pull request. The only color not from a theme is inside an agent's
mark, which is part of it: Claude's own orange in its spark.

Tag colors are the one exception to color as meaning: they tell kinds of
worktrees apart and carry no status. Each theme has five, `--tag-1` to
`--tag-5`, none of them one of its status colors, and like them each
passes 3:1 on every surface. In Timber Dark and Timber Light they are
blue, hot pink, yellow, lime green, and purple, bright in Timber Dark, with
the yellow, green, and pink turned down from neon so the stripes and
borders do not glare, and as saturated as 3:1 allows in Timber Light, since the first set (sky blue,
pink, orange, green, and deep purple, after the Okabe-Ito palette) was too
close and too dull to tell apart in a 3px stripe. The other built-in
themes take the same five: the dark ones with a lighter blue, pink, and
purple, so they keep 3:1 on their lighter grounds (Nord's most of all),
and Solarized Light with Timber Light's, its yellow and green a little
darker. Their own soft palette colors were as hard to tell apart. Yellow
and green are the pair most alike for color blind people, and the tag's
name always says which it is. A worktree's row
has a solid 3px stripe in its tag's color inside its left padding, apart
from the hover tint and the focus ring. The worktree on screen has no
stripe: a 2px border all around in its tag color, over the selected tint,
marks it, and the focus ring stays outside it. A colored repository or
group header has the same stripe on its quiet surface. A theme file saved
before tag colors takes the built-in theme's of its appearance. An A/B
test of real builds (issue 409) first picked a light wash of the color
over the row, but even at the strongest wash that kept faint text at
4.5:1 the rows were hard to tell apart and muddy on a dark ground, so the
stripe replaced it. Issue 480 then tinted tagged rows and headers in place
of the stripe; the maintainer asked for both, with the tag colors made near
neon so the tint and the stripe are easy to tell apart.

A tagged row, and a colored header, is tinted with its tag color as well
as its stripe. The tint is as strong as the theme allows, up to 16%: the
strongest, in steps of 1%, at which every word and mark on every tag's
tint over the sidebar keeps 4.5:1 and 3:1 (`tagTintStrength`, given to
the page as `--tag-tint`). In the built-in themes that is 12% in Timber
Dark, 13% in Gruvbox Dark, 5% in Timber Light, 14% in Nord, 10% in
Solarized Dark, 6% in Solarized Light, and 16% in Catppuccin Mocha; a theme whose
words fail even at 4% gets 4%, and its contrast check names each tint.
Hover and selection draw their fills over the tint, and the worktree on
screen keeps its tint under the selected fill.

Settings, Tags, "Worktree colors" (issue 1414) has two choices, the words
of the phone's setting. Full color, the default, is the above. Left edge
only draws no tint: a tagged row keeps its stripe, a colored header its
bar on the ground every header of its kind has, and the worktree on screen
keeps its border all around in its tag color in place of a stripe, over
the plain selected fill. The phone keeps its own choice.

A custom color (issue 531) has no tint chosen for it by a theme, so it
takes its own in each theme: the strongest, from the theme's strength down
to 4%, at which every word and mark on it keeps 4.5:1 and 3:1, or no tint
at all, only the stripe, where even 4% does not. So every color the picker
gives passes the contrast check for the row's words over its tint, in every
theme; a theme change only changes the tint. Its stripe is the color as
picked and may be faint in some themes, which the picker says.

A row whose pull request is merged draws its name in the merged purple,
like its merged mark and GitHub's. Settings, Tags, "Merged worktrees", has
"Merged worktree name" to pick another: Blue, Pink, Yellow, or Green, which are the theme's
tag colors of that hue, or No color, the row's own text color. Each is a
theme color, so it follows the theme; the preference is `mergedName`
(src/shared/merged-name.ts), and the page's root gives it to the rows as
`--merged-name`. Only the purple is held to 4.5:1 by the contrast check;
the tag colors are held to 3:1, so a name in yellow or green on a light
theme is fainter than one in purple. So the merged color is held to the
text minimum, 4.5:1, on every tag's tint, which is why Timber Light's is
GitHub's own `#6f42c1`, Nord's a lighter `#d0aecb`, and Solarized Light's
a deeper `#4a4fa8`.

A session can be put to sleep, and a worktree snoozed, to free memory
(issue 533). Sleep is the first entry of a chip's menu and a button beside
Rename in the session controls; a slept chip keeps its place with a hollow
dot, and its pane says "Asleep to free memory. Start brings it back in the
same conversation. What it printed is not kept.", or for a shell "Start
opens a new shell in its folder." Sleep is off, with the
reason under it, for an agent whose conversation Timber does not know;
a workflow's own agent's reason names the workflow, such as "It runs the
loop-review workflow's own command, and Timber could not find that
agent's conversation." (issue 640). A workflow's own agent whose
conversation is found sleeps like an agent typed into a Terminal chip:
its sleeping chip keeps the chip's name, such as loop-review, and Start
brings the agent back by its own name in the same conversation, without
the workflow's arguments, so a looping workflow does not go on looping;
the woken chip keeps the name after the agent ends, as a name the person
gave would. A workflow whose command is a wrapper, such as a
claude-personal script that sets the config folder and runs claude, sleeps
the same way, and Start brings the agent back in that config folder. Only an agent found by its own process, such as Claude Code,
or one started with nothing that could pick a conversation, such as a
Codex with no prompt after its name, can be found; on macOS a
workflow's own agent always stays awake with that reason, while Linux and
Windows read its process (issue 1593). A workflow's
own agent that is still running when the app quits comes back after a
restart the same way, as a sleeping chip under its chip's name that Start
brings back in its conversation; one whose conversation is not found does
not come back. An arena attempt's agent still running at quit comes back
the same way (issue 791): as its agent typed into a Terminal chip under
its label, such as codex-1, in the attempt's worktree, never with the task
or Timber's other arguments, so Start resumes its conversation and never
reruns the task. One whose conversation is not found, such as a one-turn
Amp mid-turn, does not come back, as before. Put to sleep for Keep, it
keeps no name, as before, unless it came back from a restart, whose chip
keeps its label as a name. On macOS finding it reads nothing, so nothing
changes there; Linux and Windows read its process (issue 1593). For
a session that is working or waits for the person it says "It is working:
sleeping stops it." and asks nothing more. Snooze sits before Done in a
worktree's menu and reads Wake while the worktree is snoozed. A snoozed row
shows only its name, and a moon with "snoozed" under it, both in the
theme's snoozed color, and, while its branch has a review round not seen
yet, that round's chip after the word (issue 1488), its description then
"Snoozed. New review round 3 by alice.". The color is `--snoozed`, a theme color of its own: Timber Dark
`#6ccfd8`, Timber Light `#0c6a84` (5.60:1 on the sidebar), Solarized Dark
`#33b0a6` (6.05:1), Solarized Light `#14625c` (5.85:1), Nord `#8fbcbb`,
Gruvbox Dark `#8ec07c`, and Catppuccin Mocha `#94e2d5`, each held to 4.5:1
on the sidebar and on every tag's tint, as merged is. A custom theme
without one takes its terminal cyan. Settings, Agents, "Sessions", has "Put
idle
agents to sleep": Never, or after 15 minutes, 30 minutes, 1 hour, or 2
hours idle; a chip the timer put to sleep says "Put to sleep after 30
minutes idle."

Run setup sits before Snooze in a linked worktree's menu, and in the
palette as "Run setup" (issue 527). It opens a small dialog titled "Run
setup in <worktree>": one note that it runs the worktree's setup scripts
again in a terminal of its own and that scripts not safe to run twice may
fail, and the `timber open --setup` command in the footer. It has no
Workflow field: it runs the repository's setup scripts with no workflow. "Run setup" starts the Setup terminal and closes the dialog; no
agent starts. That Setup terminal, too, goes on as a shell once setup ends. It is off with "Timber is removing this worktree." or "The
worktree's folder is missing.", and a primary checkout has none. The
"Wait for setup scripts first" box under Coding assistant in Settings,
Repository and Machine says: "In a new
worktree, the app and Orca terminals start the agent only once setup
succeeds, not beside it." docs/setup.md is the guide for people.

A worktree not created with Timber, such as one from plain `git worktree
add` or another tool, has no saved base (issue 324). Its second line reads
`Worktree · not from Timber`: an ordinary row flag in the quiet flag color,
first among the row's flags, with the tooltip "This worktree was not
created with Timber, so it has no saved base. Rebase and Changes against
base cannot run until it has one. Choose Set up with Timber to add it.",
which is also part of the row's description; the flag itself is hidden from
screen readers. A linked worktree is marked when Timber lists its base as
unassigned. The primary checkout and any worktree with a saved base are
not, and neither is a record from a Timber that does not say. A Timber
worktree whose base was cleared with `timber base --clear` is marked too,
because Timber cannot tell the two apart.

A marked row's menu starts with "Set up with Timber…", then a line, then
the usual entries; the palette lists it for a selected marked worktree. Its
dialog, "Set up <worktree> with Timber", has a required Base field that
starts as the repository's default base and offers its branches as Set
base does, an optional Issue field (`github:42`, `jira:ENG-12`,
`linear:ENG-12`, or a bare key or number for the default or picked
tracker, with a Tracker field when two or more are set up), and an
unticked "Run setup scripts" box with a Workflow field while it is
ticked. The footer shows `timber base --set`, then `timber open --issue
<issue> --no-setup ... -- <path>` and `timber open --setup` under notes
saying they follow, each only when asked for. "Set up" runs them in that
order and stops at the first failure, which stays in the dialog with
Timber's words; a failed link says the base was saved. A worktree already
linked to an issue says so under the field. Every step that worked closes
the dialog with a toast, and the flag is gone at the next listing.

Every color is a theme's. Timber Dark is the look above and the default;
Timber Light and a few well known palettes come with the app. A theme keeps
the meanings: each has its own incoming, outgoing, change, and error colors,
and every built-in theme passes the contrast check (text 4.5:1, meaning
colors 3:1, on every surface). Settings, Theme picks one theme, or one for
the system's light setting and one for its dark setting. A theme shows as
soon as it is chosen, terminals included, and Save keeps it. The colors live
in `src/shared/builtin-themes.ts`; the desktop's stylesheets have none of
their own.

A button's label stays on one line inside its outline at every window
width. What sits beside it, such as a command, a hint, or a field, gives
way, or the row wraps and the button takes a line of its own. In Settings,
a label that changes while it runs, such as "Test connection" to
"Testing", keeps the button as wide as the wider of the two, so the row
does not move.

Three things move without end: the working mark, the bar of a running
command, and the arrow of a repository being fetched. Each stands still when
the system asks for less motion, and also while the window is hidden or does
not have the focus: the mark stays a ring of fading dots and the bar a full
bar, so working still shows. Even one turning mark kept WebKit drawing every
frame, about 3% of a core, and one that pulsed its opacity instead cost the
same (issue 606).

The working mark moves for as long as an agent works, also while the person
types, and on Linux with DMA-BUF on each frame redraws the whole window. So it does not turn
smoothly: it is six dots with a fading tail that step a sixth of a circle at
a time, six times a second, and every mark on screen steps at the same
moments, so ten agents redraw no more often than one (issue 1210). A new
endless animation needs both still rules;
`tests/endless-animations.test.ts` fails without them. One that runs for
long should also change in steps, on the same beat.

## Stylesheets

A component's rules live in a file of their own beside it:
`src/mainview/components/TitleBar.css` for `TitleBar.tsx`. Add a new
component's file to the `@import` list in `src/mainview/styles.css`, with
`layer(components)`, at its place in the order: a later file wins a tie of
equal specificity, as a later rule does. The file itself declares no layer
and imports nothing; it takes its layer from that line. `styles.css` keeps
only the layer order, that list, the tokens (the fonts on `:root`), and the
resets in the `reset` layer, below every component. The shared controls,
which no one component owns (buttons, the filter box, fields and checkboxes,
the progress bar, a path, the error note), live in `src/mainview/controls.css`;
the frame every dialog shares lives in `components/Dialogs.css`, and what
OperationDialog adds to it in `components/OperationDialog.css`. A rule of
another part that changes a shared control stays in that part's file.
Settings' own frame, its list of sections, and what it changes in the
shared controls live in `components/SettingsDialog.css`; the parts every
section is built from (a section, its groups, cards and rows, and
`.settings-choice`, which the setup wizard draws too) live in
`components/settings/SettingsSection.css`. The mode switch lives in
`components/worktree-modes/ModeSwitch.css`, and what Changes, the diff, or
the file viewer change in it stays in their own files; the `done-*` lines and
checkbox that other dialogs borrow live in `components/DoneDialog.css`. The
sessions' "+" menu lives in `components/TerminalPanel.css`; FieldMenu,
AssigneeMenu, WorkingAgents, SidePanelStates, and WorktreeMenu draw their
menus with its `session-menu` classes. The box Generate writes in, which
CommitBox and PullRequestPanel draw around its button, lives in
`components/GenerateText.css`; the kind letter of a changed file, in the
Changes view, a diff's title, and the Files panel, in
`components/KindLetter.css`. A file tab borrows the diff's title line from
`components/DiffView.css`, and the diff's search marks its matches from
`components/DiffFind.css`, though DiffText draws them. The linked issue, in the
workspace's header and atop the Pull request tab, lives in
`components/IssueSummary.css`, and the pull request's marker in the header
in `components/Workspace.css`. The note buttons ReviewComments borrows, and
the Send review dialog's frame, preview, and warning, which Send prompt
borrows, live in `components/ReviewNotes.css`; the rows of agents
AgentChoices draws, which other dialogs draw too, in
`components/AgentChoices.css`; the Review tab's parts its findings share, in
`components/ReviewPanel.css`. Quick open, search in
files, and the chop search draw the palette's box, rows, marked letters,
Enter chip, footer, and empty line from `components/CommandPalette.css`; the place beside
the box and the keys in the footer that quick open and search in files show
share their rules with the chop search's, in `components/RunChopDialog.css`.
The diff's search bar borrows the editor's look from
`components/TextEditor.css`, and a file tab's second button in its title line
sits beside the first by a rule in `components/FileViewer.css`. An issue's
details draw Markdown with `components/MarkdownView.css`, and what they change
in it stays in `components/IssueDetailsPanel.css`. An arena's dashboard lives in
`components/ArenaDashboard.css` and its Compare dialog in
`components/ArenaCompareDialog.css`; the dashboard's header borrows
`.arena-beta` and `.arena-detail` from `components/RepositorySection.css`,
and the New worktree dialog's Arena mode keeps
`components/worktree-modes/arena.css`. The issues board lives in
`components/IssuesBoard.css`, its columns, cards, and List in
`components/IssueViews.css`, and an issue's assignee, milestone, priority,
and labels in `components/IssueParts.css`; what a List row changes in those
parts stays in `IssueViews.css`. The quick filters and the Custom filters
menu draw their buttons with the board's `.board-toggle`, and MilestoneSelect
borrows the quick filters' Label picker from `components/QuickFiltersBar.css`.
A dragged card's ghost borrows `.issue-card-key` from `IssueViews.css`, and
the Move to menu's command shares its rule with the drag's in
`components/BoardDrag.css`. The Assign to menu, Assign to me, and the button
a details field and the List's and the details' assignee share live in
`components/AssigneeMenu.css`, which FieldMenu's menus borrow. The few rules
no one component owns sit in files of their own in `src/mainview/`:
`.visually-hidden` in `visually-hidden.css`, and a panel's empty state
(`.empty` and its title, text, and buttons) in `empty-state.css`. The reset
layer also turns off a button's transition when the system asks for reduced
motion.

A rule outside the layers beats every rule inside them, whatever its
specificity, so every rule in the desktop's stylesheets sits in a layer.
The exceptions restyle what a library puts on the page outside any layer:
CodeMirror's editor (`components/codemirror.css`), and the code colors of
`codeHighlightStyle`, which a changed word in a diff covers with the text
color (`components/diff-words.css`), and the terminal's rules over xterm.js's
own, in a session and in an arena tile's preview of one
(`components/terminal-xterm.css`). Such a rule goes in a file imported
without `layer(...)`; inside a layer it would lose to the library. Outside
the layers it still ties with the library's rule of equal specificity, and
the order the bundle loads the two files in is not ours to rely on, so it
names one class more than the library's rule instead of using `!important`.
A layer also turns `!important` around, so a layered file never uses it.

Two more style sheets stay outside the layers, and so beat every rule in
them: the theme's `:root` colors (`src/mainview/theme-apply.ts`) and the
tiled panes' rules in `src/mainview/tiling/tiling.tsx`. A component rule
that must win over either needs its own unlayered file too.

The two files the phone page shares, `status-colors.css` and
`review-chip.css`, are layered only on the desktop: the phone loads them as
they are, after its own styles. `tests/desktop-stylesheets.test.ts` checks
these rules.

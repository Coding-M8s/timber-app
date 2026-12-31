# Glossary

The words this app uses for its own things, as the code and the docs use
them. Each entry names the main types and files. When a change adds a term,
or gives an old one a new meaning, add or fix its entry here in the same PR.

- **Align.** Move a worktree's branch to its upstream after the upstream was
  rewritten: fetch, keep the commits that were never on the upstream on a
  base backup, then `git reset --keep`. The row offers it only when they
  rewrote the branch (see Rewritten by); the menu and the palette for every
  diverged branch. Not Pull, which only fast-forwards, nor Sync base, which
  is for a Start from base. src/bun/align.ts.
- **Agents view.** The sidebar's other list, chosen with its Worktrees and
  Agents switch (issue 1656): each repository's chats, its orchestrator first,
  its workers' under it, then the rest. `agentRepositories` in
  src/mainview/sidebar-agents-format.ts.
- **Arena.** A beta feature that gives two or more agents the same task from
  the same commit, each in its own worktree, and keeps one. Timber owns its
  rules. `Arena` in src/shared/arenas.ts; `listArenas` on the `Engine`;
  the window's side (reads, create, keep) in
  src/mainview/store/arena-sessions.ts. Its header in the sidebar can take
  a color, as a repository's or a group's (issue 891). See attempt, pick.
- **Attempt.** One agent's worktree in an arena, named by a label such as
  `codex-1`. A sidebar row is matched to it by path, never by branch.
  `ArenaAttempt` and `AttemptState` in src/shared/arenas.ts.
- **Base backup.** The branch `backup/<branch>-<YYYYMMDD-HHMMSS>` Sync base
  makes of a local base's own commits before it moves the base, and Align
  of a worktree's branch, and Undo deletes. Not a Timber backup (`timber
  backup`), which snapshots a worktree. `backupBranchName` in
  src/shared/backup-branch.ts.
- **Bot.** A file in a repository's `.timber/bots/` that watches its tracker
  and takes issues with a label or in a status, or answers in Slack, or runs
  jobs on a schedule (a watch bot). A bot needs approval and has an on and off
  switch, which a phone can press too. src/shared/bots.ts, src/bun/bots.ts,
  the Bots view.
- **Bot overview.** The rows of the Bots view in their finished words, as a
  phone is shown them: no file, instruction, or token of a bot.
  src/shared/bot-overview.ts, src/bun/bot-overviews.ts.
- **By hand.** What only a person does with an agent: start it, picking it
  in Dispatch too unless its rule keeps it out of there, or send it a
  follow-up. An agent by hand only gets neither from the app by itself.
  `AgentAllowance` in src/shared/agent-registry.ts.
- **Chat.** A session an agent runs in, as the person knows it: one started as
  an agent, one typed into a terminal, or one that sleeps and comes back as an
  agent. Its chip is in its worktree, and the Agents view lists it.
- **Chop.** A saved, named thing to run in a worktree: a command (shell text)
  or a prompt (text for an agent). Chops are the person's own or come from
  the repository's `.timber/chops.json`. `Chop` in src/shared/chops.ts.
- **Force push.** Replace a branch's upstream with the branch after a rebase
  or an amend: `timber publish --force-with-lease=<commit>`, over the commit
  the dialog showed. The row offers it only when you rewrote the branch (see
  Rewritten by); the menu and the palette for every diverged branch whose
  upstream has its name, never the remote's default, and not `main` or
  `master` while the default is not known. Not the force-pushed mark, which
  says a fetch found an upstream rewritten. src/bun/force-push.ts.
- **Group by tag.** The choice, on by default and the same for every
  repository, of whether each **tag group** is drawn together (issue 1635).
  The preference `groupByTag`.
- **Held-out case.** A replayed conflict (scripts/replay-landing.ts) left
  out of what those who tune the merge see, chosen by a salt they do not have.
- **Mass-merge.** Turning finished local branches into one tested stack on a
  branch of its own, with one approval that opens one pull request. Also known
  as landing, which is what the code calls it. A repository has one at a time,
  on its Mass-merge screen, which goes through Pick, Run, Review, and Approve.
  `Landing` in src/shared/landing.ts, src/shared/landing-runner.ts,
  src/mainview/components/Landing.tsx, scripts/land.ts.
- **Landing runner.** A mass-merge's phases and rules, one for the app and the
  mock engine alike; each gives it only coarse steps, such as planning,
  combining one branch, and running the check. src/shared/landing-runner.ts.
- **Mass-merge branch.** The branch, `landing/<date>`, and its worktree that
  Timber makes for a mass-merge, holding one commit per merged branch.
- **Merge by structure.** Merging a file both sides changed by its code's parts
  instead of its lines, or refusing with a reason. `mergeFile` in
  src/shared/structural-merge.ts.
- **Merge in.** Merge a worktree's base into its branch with `timber merge`,
  keeping the branch's commit IDs, so a published branch needs a Push and not
  a Force push. A branch with no commit of its own moves forward to the base.
  The base does not change, and the branch is never merged into its base. Not
  Rebase, which rewrites the branch, nor Sync base, which brings a local
  Start from base up to its own upstream. `mergeInBase` on the `Engine`;
  src/shared/timber-merge.ts and src/mainview/merge-format.ts.
- **Picked chop.** While the chops panel is searched, the result Enter runs: the
  first, until Up or Down picks another (issue 1452). The keyboard stays in the
  search box. `picked` in src/mainview/components/ChopsPanel.tsx.
- **Set aside.** A branch a mass-merge leaves out, with the reason: a file the
  merge refused, the check, uncommitted changes, or a branch it is built on.
  Nothing of it is changed. `SetAsideReason` in src/shared/landing.ts.
- **Mass-merge card.** A branch as the Cards view of a mass-merge draws it: a
  tile in its state's color, with its number in the order it is merged in, its
  name, its state in words and a short detail. Each branch has one. Not the
  chops panel's Tile. `LandingCards` and `LandingGrid` in
  src/mainview/components/LandingCards.tsx.
- **Rail.** The row of a mass-merge's steps over its cards while it runs.
- **Sort by.** The order every repository's worktree rows are drawn in, on
  the desktop and the phone (issue 1635): **My order**, the dragged one and the
  only one rows can be moved in; **Issue**, by the linked issue, the highest
  number first; or **Name**. The preference `worktreeSort`;
  src/shared/row-sort.ts.
- **Tile.** A favorite chop as the chops panel draws it: a button that one
  click runs (issue 1453). src/mainview/components/ChopTile.tsx.
- **Running chop.** A chop whose command still runs in a session of the
  selected worktree, or whose prompt an agent there works on now (issue 1455).
  The session records which chop it is, and the chops panel marks it with a dot.
  `chopRuns` in src/shared/session-chop.ts.
- **Recent chop.** One of the last three chops run in a repository, from
  anywhere, that are no favorites. The chops panel lists them above its groups
  from 13 chops, and in their own place too. `recentOf` in
  src/shared/chop-groups.ts, over the names kept in src/shared/recent-chops.ts.
- **Chop group.** Three or more chops of the panel whose names start with the
  same word, whatever its case, under a heading that opens and closes. Nobody
  makes one: it comes from the names, from 13 chops. The ones in no group are
  under "Other". `chopSections` in src/shared/chop-groups.ts.
- **Clip.** A short recording given to speech to text: up to a minute of 16 kHz
  mono samples. It is in memory only and gone once its words are answered.
  `transcribeClip` in src/shared/engine.ts; a phone's comes in parts,
  src/bun/phone-clips.ts.
- **Chop card.** What resting on a row of the chops panel shows, or moving to
  it with the keyboard: the chop's description, whole text, where it goes and
  comes from, its sound, and its star, Copy, Edit, and Run (issue 1451).
  src/mainview/components/ChopCard.tsx.
- **Commit card.** What resting on a row of the commit graph shows, or moving
  to it with the keyboard: the commit's short hash, author, date, whole
  message, and branches and tags (issue 1214). The setting "Show commit
  details on hover" turns it off.
  src/mainview/components/CommitCard.tsx.
- **Commit graph.** The Changes view's list of the worktree's commits, in its
  footer, with their lanes, badges, author, and time; interface
  text calls it "Graph". It can be hidden and moved, as every section there can.
  "This branch" reads from the worktree's HEAD, "All"
  from every branch, and a branch chosen in Branches from that
  branch. Read-only. Resting on a commit shows its commit card. A click on
  one of a commit's files opens it in a commit's diff tab (`CommitDiffTab` in
  src/mainview/store/state.ts). The phone shows the same commits as a plain
  list, "Commit history" (issue 818).
  `readCommitHistory` on the `Engine`; src/mainview/components/CommitGraph.tsx.
- **Connection log.** The phone page's list of what happened to its
  connection to the desktop: each line a time, an event (connect, lost,
  refused, revoked, retry), and a reason from a fixed table, never text the
  desktop or a link sent. Kept on that phone only, the newest 100 lines.
  Opened from the connection label. `REASONS` and `createConnectionLog` in
  src/phone/connection-log.ts.
- **Contract suite.** A set of tests in tests/engine-contract/suites/ that
  takes an engine factory and runs the same cases against the mock engine
  and the main process's engine, on a temporary real repository (the
  scene), so a test on the mock is known to hold for the app too. The main
  process's side is `createEngineCore` in src/bun/engine-core.ts, run as the
  window's build and as a phone's.
- **Conversation, given id.** An agent's own record of a chat, kept in its
  own folder, which a session goes back to after a sleep or a restart. The
  app gives every agent it starts (from Settings, a workflow's own command,
  or an arena attempt) the id of a new one when the agent takes one and its
  arguments leave room, such as Claude Code's `--session-id <uuid>`, so it
  is known from the start (issue 1043); a prompt first leaves room, a
  subcommand does not. Any other conversation is found in the agent's files
  later. `startsAsTyped` and `agentStartArguments` in
  src/shared/agent-resume.ts; docs/architecture.md, "Going back to a
  conversation".
- **Covered.** A watch target is **covered** when its watch runs, every file
  system it needs reports local changes (`hearsEveryChange` in
  src/bun/local-file-system.ts), and the target is complete (for a shown
  file, it is not a link and has one name only; for a watched worktree, its
  listings were whole and uncapped, no submodule is recorded, and every
  wanted folder and its Git directory are watched). Otherwise it is
  **watched** (the watch runs, but may miss a change) or **unwatched** (no
  watch runs). While covered, the timed stamp check runs every 30 seconds as
  a safety net; while watched or unwatched, it runs at the target's short
  wait (4 seconds for a watched worktree, 2 seconds for a shown file). A
  missed change on an unwatched or covered target restarts the watch; on a
  watched target it does not. `WatchCoverage` and `coveredWatch` in
  src/bun/covered-watch.ts.
- **Current desktop.** The paired desktop, or the demo, that the phone page
  talks to now, and what the phone keeps for it until it leaves: the workspace
  read from it, the waiting order, setup waits, issues boards, and, for a saved
  desktop, its folds, recent files, drafts, and places. Each kept thing says what
  it does when the demo is left, when the desktop is dropped (lost for good,
  stale, or a refused pairing), and when it is forgotten (refused, removed, or
  Disconnect). `createCurrentDesktop` in src/phone/current-desktop.ts.
- **Navigation.** Which screen the phone page is on, what that screen was
  opened from (where Back goes), and the row Workspace scrolls into view.
  `createNavigation` in src/phone/navigation.ts.
- **Nested repository.** A folder inside a worktree that is a Git checkout of
  its own, such as a clone or another worktree (issue 1586). Git does not
  look inside it, so `git status` lists the folder once, as an untracked
  entry ending in `/`. The Changes list shows it as a folder labelled
  "Nested repository", with no Stage or Discard and no diff, since `git add`
  would record it as a gitlink rather than its files. `isNestedRepository`
  in src/shared/nested-repository.ts.
- **Deduction.** Points a Timber review took off its score, with the reason
  and, from Timber 0.5.6, the finding it is for. `ReviewDeduction`
  in src/shared/review-artifact.ts.
- **Copied files.** The files Git ignores, such as `.env`, that Timber copies
  from the primary checkout into a new worktree, named by `[copy_ignored]` in
  Timber's settings. Set in Settings' Copy ignored files group; only their
  names are saved.
- **Crew.** A named set of roles, with its label rules, saved in Settings,
  Orchestration (issue 1231). One may be the default, and a repository may use
  its own; a Dispatch may pick another for itself alone (issue 1237). `Crew`
  and `crewFor` in src/shared/crews.ts.
- **Default agent.** The agent that starts when nothing picked or named one:
  the repository's agent from Settings, Agents, else the first saved agent
  whose executable was found, else none. `defaultAgent` and
  `whyNoDefaultAgent` in src/shared/agent-lookup.ts.
- **Dispatch.** Start several issues with one press on the Orchestration
  board (issue 1091): each joins the queue, and as places are free gets a
  worktree and one agent, with the workflow, and any model and effort level,
  chosen for it. src/shared/dispatch.ts,
  src/shared/dispatch-runner.ts. A phone can dispatch too, onto the same queue
  (issue 1094). It also takes typed tasks: a quick fix, or an issue made
  first (issue 1233). Not Start work, which starts one issue from
  the issues board and can also take over one someone else has.
- **Problem report.** What a phone sends with "Report a problem": a line of
  what went wrong, what its page saw (sizes, switches, when dictation started
  and ended with its error codes, its last minute of turns, keyboard, focus and
  touches, and the last changes to the hidden field the keyboard types into, by
  their lengths), and maybe a screenshot. It holds no typed
  text, terminal output, file contents, keys, or tokens beyond what the person
  writes or shows in it. The desktop keeps each as a file for an agent.
  src/shared/phone/reports.ts, src/bun/phone-reports.ts.
- **Stacked start.** A blocked issue dispatched from its blocker's branch
  rather than after the blocker (issue 1241): chosen in Dispatch, off until
  picked. src/shared/stacked-start.ts.
- **Engine event.** Something the main process tells the window without
  being asked, such as a repository changing or a session printing, heard
  through an `on*` subscription of `Engine`. Each is one entry of the
  `EngineEvents` map (`ENGINE_EVENTS` in src/shared/engine-events.ts), which
  names its payload, how the listener's value is opened from it, and its
  audience: the window, the paired phones, or both.
- **Find session.** A diff tab's search (Ctrl+F) over the diff it shows:
  whether its bar is open, the text, Match case, the match stepped to, and
  where the keyboard goes back to when the bar closes. It lasts while the
  diff tab shows, open or closed. It changes only through named events (`typed`,
  `step`, `contentReread`, `fileChanged`, `comparisonChanged`, `opened`,
  `closed`, and `caseChanged`) in `reduceFind`, src/mainview/diff-search.ts.
  Not search in files (Ctrl+Shift+F), the Search view, the editor's own
  search, nor find in a terminal (src/mainview/terminal-find.ts). The bar's
  replace row (issue 1661) is not part of it.
- **Find and replace.** The setting (issue 1661), off by default, that gives
  the text editor and the Uncommitted diff the find widget, and the side
  panel the Search view.
- **Find widget.** With Find and replace on, the box over the top right of a
  file or its diff that finds and replaces in it, as VS Code's. With it off,
  the find bar above the text.
- **Search view.** The side panel's view that lists the selected worktree's
  matches by file and replaces them (issue 1661). Not search in files, the
  box that Ctrl+Shift+F opens while Find and replace is off.
- **Focused pane.** Of a worktree's Workspace panes, the one that last had
  the keyboard (`layout.focus` in src/mainview/tiling/layout-state.ts),
  whose active tab is the worktree's shown chip. It stays focused while the
  keyboard is elsewhere, such as in the sidebar. A lone pane is focused. A
  terminal in any other pane draws at most every 250 ms, unless the keyboard
  is in it (issue 842, `UNFOCUSED_DRAW_MILLISECONDS` in
  src/mainview/terminal-feed.ts).
- **Folder in sight.** On the phone's Files tab, the folder the bar over the
  tree names: the one opened last while any of its rows is in view, else the
  one the top row of the view is in. Up folds it. It is worked out again when
  the tree scrolls and when its rows change. `folderInSight` in
  src/phone/files-place.ts.
- **Guest copy.** A running copy of the app that started while another
  copy owned the saved sessions (`sessions.json`), such as the dev channel
  beside the installed app, or a new build an installer started beside the
  old one. It opens no saved session, saves none, and puts no session to
  sleep, until the owner quits; then it takes the saved sessions over and
  shows them as sleeping chips. `createSessionsOwner` in
  src/bun/sessions-owner.ts, `SessionLayout.elsewhere` in
  src/bun/session-layout.ts.
- **Icon badge.** The number on the phone's home-screen app icon: how many
  sessions are shown as Needs you (`waitingCount` in
  src/shared/session-status.ts), put there by a push and put right by the open
  page. A seen session still counts. Not the notifications that are held, which
  `readPush` lists.
- **Kept image.** The PNG a screenshot test compares a screen with, in
  tests/screens, one per name in `SCREEN_NAMES` (tests/support/screens.ts).
  `bun run test:screens:update` writes them. A page is **held still** for
  them: clock, random numbers, animations, and caret stopped
  (tests/support/still.ts). The **pinned Chrome** takes them: the Chrome for
  Testing version in chrome-pin.json, the same locally and in CI
  (`bun run fetch:chrome`).
- **Test record.** What one test file depends on, as `bun run test:record`
  found it: the source functions it ran, the CSS rules its pages used, the
  files and packages it read, and the programs it started. **Unknown** says
  something could not be followed, so the file may depend on anything. The
  **test map** is every file's record of one commit (docs/test-records.md,
  scripts/record).
- **Quick run.** `bun run test:change --quick`: the top of the picked list, up
  to 2 minutes of usual test time, plus the branch's new and changed tests. It
  is not a full check, and says what it left out (docs/test-change.md).
- **Shown-first preference.** A preference whose new value the store holds
  while it is saved, and shows in place of the saved one: chop order, recent
  chops, side panel order, Changes section order, dialog frames, and zoom.
  Zoom is the exception to showing: it is held only to step from, and shows
  once saved. A failed save brings the saved value back and is told once, and
  nothing saves before the preferences were read. `createShownFirst` in
  src/mainview/store/shown-first.ts.
- **Latest read.** The store's rule that an older answer never replaces a
  newer one. Each read takes a ticket when it asks, and its answer or error
  is out of date by one of two rules of thumb: keyed reads, such as a
  folder's listing, drop when a newer read of the same thing starts;
  app-wide lookups and saves, such as the preferences, drop when a newer
  answer is shown. A site may keep another rule, as the reloads of
  repositories do. Every read in progress is out of date when Timber is
  replaced. `latestRead` and `latestReads` in
  src/mainview/store/latest-read.ts.
- **Left off, place.** Where the person was on the phone: the screen it was
  on, and for each worktree its last tab, session, file, and diff and where
  each was scrolled to (a **spot**). Kept on that phone only. `WorktreePlace`
  and `Spot` in src/phone/places.ts.
- **Leftover.** What a forced stop left of a backup that was still being
  made: an `.incomplete-<id>` folder in Timber's backup storage, listed under
  Backups as not usable. It cannot be restored and can hold copies of ignored
  files. Timber says which ones it can remove, and the app's Remove asks
  Timber to. `LeftoverName` in src/shared/backups.ts.
- **Wrapped for the phone.** How the phone shows a terminal: the desktop's size
  stays, and the phone lays the prose out again at its own width, keeping
  tables, boxes, and diffs as they are. src/phone/mirror.ts and
  src/phone/reflow.ts.
- **Handler set, build.** The main process's answers to the `Engine`
  requests that the window and the phones both ask, built once from the same
  parts by `createEngineCore` in src/bun/engine-core.ts. The window's build
  answers the window; a phone's build (`by: "phone"`) answers the methods a
  phone may ask, with the phone's own narrower rules in
  src/bun/phone-handlers.ts. A step added to the window's request reaches the
  phone's too.
- **Handoff.** The record `timber new` or `timber open`, typed in one of the
  app's terminals, leaves for the app in place of starting its agent there:
  the repository, the worktree, whether Timber wanted its agent, the setup
  it left to the app, and the `--workflow` it was given. The app opens the
  worktree's session as the New worktree dialog does: the named workflow's
  own agent when that workflow sets one, else the default agent. It adds
  which session the record came from, and when an agent runs there the view
  stays where it is and the sessions start in the background. Not an
  agent's `resolve_handoff`, nor the handover code. src/shared/handoff.ts,
  src/bun/handoffs.ts, src/mainview/handoff-format.ts.
- **Handover code.** The one-time code a phone paired in the browser gives the
  home-screen app made from its page, so the app pairs as a phone of its own
  with nothing typed. It works once and for 10 minutes. `AppCode` in
  src/shared/phone/offer.ts, `newHandover` in src/bun/phone-pairing.ts. Not
  an agent handoff.
- **Check (of a phone).** The six digits a phone that asks to be allowed and
  the desktop both show before Allow, made from both sides' keys and random
  parts, so a device in the middle would show other digits.
  `checkCode` in src/shared/phone/check.ts. An **ask** is that waiting
  request (src/bun/phone-asks.ts).
- **Lift, lifted.** A repository, group, or worktree in the phone's Workspace
  list that a finger held until it can be dragged. Moved, it is dragged, and
  stays lifted until it is dropped and the desktop answered, or the drag ends;
  let go without moving, it opens its sheet, with its tag or color and Move up
  and Move down. `DragState` in src/phone/move-drag.ts. **More** is the button
  of a header or row that opens the same sheet from a screen reader or a
  keyboard.
- **Line blame.** Who last changed the cursor's line in a file tab, and in
  which commit, in the editor's status line: from `git blame` on the text the
  editor shows, unsaved edits included. Interface text says "who last changed
  the cursor's line". `LineBlameResult` in src/shared/line-blame.ts;
  `blameLine` on the `Engine`.
- **Main view.** The React interface in `src/mainview`, which runs in the
  webview. It never touches Git, files, or processes; it asks the `Engine`
  contract. Not the main process (`src/bun`).
- **Muted worker.** A worker the orchestrator handed out, or one you added to
  its plan (also one you had dispatched), whose agent's Done and crashed say
  nothing while that orchestrator leads, and Settings, Notifications, Mute
  workers' notifications is on (issue 1514). Never a reviewer or a plain
  terminal. Needs you and Error still notify. src/shared/crew-watch.ts.
- **Crew notice.** A notification for something in a crew run that waits on
  you: a plan, a request outside it or to add to it, a message that waits for
  Send, a question that is yours, a race to pick, or a worker that stopped
  with no pull request. One per thing, taken back once it is answered or
  gone. A click opens its repository's Orchestration board.
  src/shared/crew-notices.ts.
- **Open documents.** The file, diff, and commits' diff tabs of the
  worktrees, the files open in them, the tab each worktree shows, and the
  question about unsaved edits with the step it holds back. One module of the
  store owns them (`src/mainview/store/open-documents.ts`).
- **On screen.** What the main pane shows now: the Issues dashboard, a
  repository's issues board, its Orchestration board, the Orchestration dashboard, an arena's dashboard, or the selected worktree in its chosen tab, and in
  its Workspace tab the shown file tab, diff tab, or chip's session. A board
  or a dashboard covers every tab of the worktree. It is about the main pane
  only: not the side panel, the other panes of the Workspace tab, dialogs,
  or whether the window itself shows. `onScreen` in src/mainview/on-screen.ts.
  Not the chosen tab, which `state.tab` holds even while a board covers it.
  For notifications, a covered worktree is not on screen, and a repository's
  orchestrator is while its Orchestration board is.
- **Orchestration board.** A repository's workers on one screen (issue 1090),
  opened from its tab or card while Settings, Orchestration shows
  Orchestration (off at first). Each worker is in one group: Needs
  you, Merged, Pull request open (open or draft), Working, or Idle, the first
  rule that fits deciding (`workerGroup` in src/shared/worker-groups.ts), and
  drawn in the order Needs you, Pull request open, Working, Queued (the queue's
  issues and quick fixes), Idle, Merged. A
  tile shows the worker's newest agent session live, as an arena's dashboard
  does. src/mainview/components/OrchestrationBoard.tsx. A phone has it too, as
  square cards, while its own switch is also on (issue 1093). Not the issues board,
  which lists a tracker's issues, linked or not.
- **Orchestration dashboard.** Every repository's agents on one screen
  (issue 1654), opened from the one Orchestration row at the top of the
  sidebar: a card per repository that has agents, its orchestrator first,
  then its workers. Its tabs open each repository's Orchestration board.
  src/mainview/components/OrchestrationScreen.tsx.
- **Issues dashboard.** Every repository's open issues on one screen
  (issue 1655), opened from the one Issues row at the top of the sidebar: a
  card per repository, its issues in progress first. Its tabs open each
  repository's issues board. src/mainview/components/IssuesScreen.tsx.
- **Waiting for you.** What Orchestration counts (issue 1654): each worker
  in Needs you, the orchestrator's own question or approval, and each
  decision on its plan. The row, the tabs, the cards, the header, and the
  board count it the same way (src/mainview/orchestration-state.ts).
- **Orchestration reads.** What the window shows on the Orchestration board,
  the dashboard, and their cards that the main process keeps: crew questions, the crew plan,
  follow-ups, worker limits, the orchestrator switch, review loops, and
  dispatches. Each is read, or told: a change told is newer than any read of
  the same repository asked for before it. Not the phone's
  `OrchestrationReads`, which is what a phone's board reads from the desktop.
  src/mainview/store/orchestration-reads.ts.
- **Orchestration wiring.** The one place that builds the runners behind the
  Orchestration board and says who hears which outside event, for the app and
  the mock engine alike; each gives it only its machine's facts.
  src/shared/orchestration-wiring.ts.
- **Orchestrator.** A repository's planning agent (issue 1229): an ordinary
  agent session in the primary checkout, shown in the first tile of the
  Orchestration board (a phone's first card), which you type to like any other.
  It is not a worker.
  With none started, that tile holds an agent conversation already running or
  kept in the primary checkout. It proposes a **crew plan** and hands out
  its tasks, and starts nothing by itself. src/shared/orchestrator.ts. With
  several chats there, you **pick** which one orchestrates (issue 1557): the
  others run on as ordinary chats, and a picked chat is sent the starting
  prompt once. Not **Switch orchestrator**, which closes it.
- **Crew plan.** The tasks an orchestrator proposes with `timber crew propose`
  (issue 1238): each a brief, an issue choice, and an agent. Proposed until you
  approve it or send it back; then approved. **Delegate** is the orchestrator
  handing one approved task to Dispatch's queue; a task that differs is
  **outside the plan** and waits for you. Starting it also covers the
  orchestrator's messages to that worker. **Pause** holds what was delegated
  and has not started. src/shared/crew-plan.ts.
- **Waiting note.** The file the app leaves beside a `send` or `delegate` it
  holds for you (issue 1555), so `timber crew` can say what you must press and
  why. It is not a reply: the request stays open. src/shared/crew.ts.
- **Request to add.** What a session asks with `timber crew add` (issue
  1343): an issue or a branch for the crew plan. It waits on the plan card
  until you add it, which adds the running worker or queues the task, or
  refuse it. src/shared/crew-add.ts.
- **Added worker.** A worker that already ran, which you put in the crew plan
  with "Add to plan" (issue 1341). It joins as a task already delegated, so
  the orchestrator hears its results and questions and sends it follow-ups.
  "Remove from plan" undoes that and stops nothing. Only a person adds or
  removes one. src/shared/crew-added.ts.
- **Plan box.** The dialog that sends the orchestrator ticked issues, a typed
  goal, or both. It also lists the workers, each with a tick to add it to the
  plan. src/mainview/components/PlanDialog.tsx.
- **Card, card add-on.** A card is a worker's tile on the Orchestration board.
  A card add-on is a part under it, in a file of its own in
  src/mainview/components/card-addons, such as the agent's question with a
  button for each choice (issue 1228), a crew question, follow-ups, and the
  file overlaps.
- **Crew question.** What an agent asks with `timber crew ask` in one of the
  app's terminals, answered on its card or on the orchestrator's tile (issue
  1235), on the desktop or on a phone (issue 1236). It waits in the session's **crew folder**, which `TIMBER_APP_CREW`
  names. Not the agent's question (issue 1228), a dialog on its screen that
  one key answers. Named for Timber's `crew` commands, not a saved
  **Crew**. src/shared/crew.ts. The setting "Who answers workers' questions"
  lets you, the orchestrator, or both answer a worker's (issue 1242). One the
  orchestrator alone may answer is **held**: its card shows no answer
  controls. One it leaves to you is **passed**. src/shared/crew-answers.ts.
- **Opened, ready, stuck, finished.** What the orchestrator hears of a
  worker (issue 1376): its pull request is open; its checks and review passed;
  nothing moves it on by itself; or its agent ended without a pull request.
  src/shared/crew-pull.ts judges a pull request; what is told, and once, is
  **crew news**.
- **Crew news.** What the orchestrator hears of its workers: the events of
  `timber crew wait` (**opened, ready, stuck, finished**, a failed start, a
  question), each told once, also after a restart. src/shared/crew-news.ts.
- **Report.** What a delegated worker writes to `report.md` in its crew folder
  before it stops (issue 1242): what it did and what is left. Its card shows
  it, and `timber crew wait` gives it to the orchestrator with the worker's
  branch, pull request, and checks, together its **result**.
- **Follow-up.** More to do for a worker that already started (issue 1239),
  written on its card, sent by the orchestrator with `timber crew send`, or
  by the review loop. It waits until the agent can read it, and is never typed into a question.
  src/shared/follow-up.ts. A worker **sent back** with one takes a place
  again until its turn ends. It waits in the **follow-up queue**. Not the one
  follow-up run the window makes after a reload.
- **Follow-up queue.** The messages that wait for each worker, in the order
  written, at most 10 per worker. The review loop's message is exempt from
  that limit, so it is always queued, but it counts toward the limit for the
  others. The only writer of `followUps`.
  src/shared/follow-up-queue.ts.
- **Merge when ready.** A tick on the crew plan (issue 1554) that has the app
  merge the plan's ready pull requests, one at a time, rebasing those that
  fall behind. "Do not merge this one" on a worker's card keeps one back.
  Not a **landing**, which combines local branches into one pull request.
  src/shared/auto-merge-runner.ts.
- **Review loop.** The app reviewing a worker's pull request and sending the
  worker back until it passes or the rounds run out (issue 1245). It never
  merges. src/shared/review-loop.ts.
- **Review round.** One review by the loop's reviewer. The limit counts
  reviews, not passes of fixes.
- **Reviewer.** The agent the loop starts beside a worker to write a Timber
  review: the crew's reviewer role, else the default agent. It changes nothing
  in the worktree. Not the person who reviews a pull request.
- **Fallback.** The agent that takes over when another stops at its plan limit
  (issue 1247), of a different provider, named on a crew's role or a plan's
  task. Not the default agent a feature falls back to. `fallback` in
  src/shared/crews.ts.
- **Takeover.** Replacing the agent of a worker (issue 1247) or of the
  orchestrator (issue 1249) with another saved agent: the switch is saved as
  unfinished, the old agent is closed, the handover is written, the new one is
  started, and the switch is then kept, marked failed, or undone. A card and
  the code call it a switch too. Not the **handover**, which is only what the
  new agent is told, and not the session host's taking over of saved sessions
  at a launch. src/shared/takeover.ts.
- **Handover.** What the agent taking over is told (issue 1247): the task, the
  last report, the changes so far, and the open questions, not the old
  conversation. For the orchestrator (issue 1249), the run: the plan, each
  worker's state and report, the open questions, and what you decided.
  src/shared/handover.ts, src/shared/orchestrator-switch.ts.
- **Switch orchestrator.** The **takeover** of a repository's
  **orchestrator**: closing it and starting another agent in its place with a
  **handover**, only by a press (issue 1249).
  src/shared/orchestrator-switch-runner.ts.
- **Failing checks sent back.** A follow-up the app writes about a failing
  check of a worker's pull request (issue 1246): by itself in an approved
  plan, else on a press. A **try** is one such message that was entered; a
  pull request gets three. src/shared/check-return.ts.
- **File overlap.** A file two workers both change, committed since each one's
  saved base or not (issue 1234): a likely merge conflict. Both cards name the
  file and the other worker, until one of them no longer changes it or its pull
  request is merged. It only warns. src/shared/file-overlaps.ts.
  Not a conflict, which Git has already stopped on.
- **Paired computer.** A second computer paired by the link of Connect a
  computer (issue 1647), listed apart from phones. It uses the phone page in a
  browser, and what is said of a paired phone holds for it, phone permissions
  included. `DeviceKind` in src/shared/phone/settings.ts.
- **My computers.** The other computers this one can reach (issue 1648), added
  by the link of each one's Connect a computer, under Settings, Computers. The
  other direction from a paired computer, which reaches this one. Each keeps
  its addresses and the pairing with it. `createComputers` in
  src/shared/computers.ts.
- **Phone permission.** Something a paired phone may do only once Settings,
  Phone allows it, off at the start, such as resolving merge conflicts,
  editing files (`edit`, issue 823), adding and removing repositories
  (`repositories`, issue 914), or Done and Discard (`removal`, issue 458). The
  bridge checks it at each request. `PhonePermission` in
  src/shared/phone/settings.ts.
- **Pick, winner.** Picking an arena keeps one attempt, the winner, and
  removes or archives the others under `refs/timber/arena/`. The button says
  "Keep". `pickArena` on the `Engine`; a phone's pick is run by the window
  (src/bun/window-pick.ts). "Picked" also means an agent
  someone chose, and picked worktrees, neither of which has anything to do
  with arenas.
- **Picked worktrees.** Rows of one repository gathered with Ctrl-click
  (Cmd-click on macOS) and Shift-click for Snooze, Wake, or Done on all of
  them after one confirm (issue 849). They are the sidebar's own, as its
  filter is, and only the drawn ones count. The selected worktree is the one
  shown, which picking never changes; boxes in a dialog are ticked, not
  picked. src/mainview/sidebar-picks.ts.
- **Race, racer.** Several agents trying one dispatched task, each in an
  attempt of one arena, until the person picks a winner (issue 1244). A
  racer is one of them. `racers` on a queued task names the agents, and
  `attempt` on a dispatched worker the arena and attempt it got.
  src/shared/race.ts, race-runner.ts, and race-settle.ts. The desktop's
  dialog and the phone's Dispatch screen both start one, and both boards show
  it as one card. See arena, pick.
- **Pinned worktree.** A row the person pinned from its menu (issue 848): it
  sits first in its repository, with the other pinned rows, arranged among
  themselves as **Group by tag** and **Sort by** say, and moves only among the
  pinned rows, or with Group by tag on those of its **tag group**. Kept in the window's layout per
  repository, not shared with phones; a worktree that leaves the list drops
  its pin. `pinnedWorktrees` in src/shared/layout.ts;
  src/mainview/sidebar-pins.ts.
- **Place.** One of the workers at once a repository allows (issue 1092). A
  dispatched worker holds one from when its worktree is made until it has a
  pull request, its agent's session ended, or its worktree is gone. One that
  needs you, is done, or sleeps keeps it. One sent back with a follow-up
  holds one until that turn ends. src/shared/dispatch-runner.ts. Not
  a place in the sidebar.
- **Provider rules.** What each agent's provider allows Timber to do with it
  by itself (issue 1227): the registry's `terms`, the person's choices in
  Settings, Orchestration (which follow-ups are off, how OpenCode signs in),
  and the one check, `whyAgentMayNot` in src/shared/agent-rules.ts. A bot's
  level is not one of them: a bot asks the check too (issue 1254), and stages
  the worktree when the answer is no.
- **Held.** A queued issue whose agent Dispatch does not start (issue 1232):
  it stays in the queue with the reason, takes no place, and waits for another
  agent. So does one on a workflow's own agent while the workflows cannot be
  read. src/shared/dispatch-offer.ts. Not held back by setup, which is an
  agent that waits for a setup that did not succeed, nor held by its plan.
- **Plan room.** Whether an agent's plan has room (issue 1574): ok, low with the
  limit and its reset, or unknown. Asked for a purpose: **start** (Dispatch),
  **take over** (an agent joining work under way: a takeover, or the review
  loop's reviewer, which is not a Takeover), or **used up** (nothing left at
  all). src/shared/plan-room.ts.
- **Held by its plan.** A queued issue or quick fix whose agent's plan has too
  little left (issue 1230): it stays in the queue with the limit and its reset,
  takes no place, and starts by itself once there is room, or with Start
  anyway. src/shared/plan-room.ts.
- **Reserve.** What is kept back of a plan an orchestrator is on, over what is
  kept of every plan (issue 1230), from Dispatch, takeovers and reviewers, so
  workers cannot use up what the orchestrator needs to finish.
  src/shared/plan-room.ts.
- **Queue.** The dispatched issues and quick fixes of a repository that have
  no worktree yet (issue 1092), kept over a restart: the issues in the order
  they were ticked, then each dispatch's quick fixes. Each starts when a
  place is free, and an issue only while the tracker lists no open issue
  blocking it. src/shared/dispatch-queue.ts. Not the turns of Git writes in one
  repository.
- **Quick fix.** A task Dispatch starts without an issue (issue 1233): a
  typed **brief**, which its agent is sent as its first prompt, and a branch,
  suggested from the brief's first words. It runs no workflow. It shares the
  queue, the limit, and the places with issues, and is named by its branch
  until it has a worktree, then by that worktree's folder. Its brief is not
  the orchestrator's starting prompt. src/shared/quick-fix.ts.
- **Recent files.** The files opened lately in a worktree, newest first, 20 a
  worktree, in 20 worktrees. The window keeps its own in its layout, and quick
  open lists them first. The phone keeps those of its Files tab on that phone
  only, forgotten with the desktop, and they head its search by name. The two
  lists are not shared. With something typed, the ones that match rank first.
  src/shared/recent-files.ts.
- **Review comments.** The comments on a worktree's open pull request, shown
  on their lines in the Base comparison. src/mainview/store/review-comments.ts,
  src/bun/pull-request-comments.ts. Not review notes.
- **Review notes.** The person's own notes on lines of a diff tab, kept in
  the Review section of the Changes view and sent to an agent as one message.
  Hiding that section keeps them. `ReviewNote` in src/shared/review.ts. Not
  review comments.
- **Review round.** One round of a Timber review of a branch, kept on
  `refs/timber/reviews/<branch>`. A round not seen yet shows a `review 3` chip
  on the worktree's row. src/shared/review-rounds.ts.
- **Label rule.** In a crew, a tracker's label with the agent, model, and
  effort that build an issue that has it, in place of the implementer (issue
  1240). The first that matches wins. `LabelRule` and `ruleFor` in
  src/shared/crews.ts.
- **Role.** What a crew gives an agent to do: orchestrator (leads),
  implementer (builds, as Dispatch starts it), or reviewer. Each is a saved
  agent with a model and effort level. `Role` in src/shared/crews.ts.
- **Scorecard.** What each agent, model, and effort level did in one
  repository (issue 1248): issues, review loop rounds, checks passed first
  time, and time to merge, over the merged pull requests of dispatched
  workers, for a chosen period. Kept on this computer. Opened from the
  Orchestration board. src/shared/scorecard.ts. Not a Timber review's score.
- **Seen (a session).** The person looked at a session that needs them: its
  chip came to show in the focused window, or a phone showed it. Its
  notification then goes from the desktop and every phone until the session's
  status moves again. `seen` in src/shared/status-notices.ts. Not a seen
  review round, which is kept with the settings. Also the state a finished
  session was read in (issue 815): a Done, Error, or crash the person saw on the
  desktop or marked read on a phone, `TerminalSession.seen`, which draws quiet
  everywhere until the state changes. Needs you is never read. A session kept
  running while the app is closed stays read after a restart, unless its state
  changed meanwhile.
- **Recording.** What a terminal session printed and the sizes it had, held in
  memory while the setting is on, and saved to a file to be played again
  when a screen was drawn wrong. src/shared/terminal-recording.ts,
  `recordTerminals` preference. Not the phone's voice recording.
- **Selected files.** The files of the Changes list picked with Ctrl+click or
  Shift+click (issue 1606), which its actions then take together. Not the open
  file, `selected` in the store's `ChangesView`, whose diff shows.
  `FileSelection` in src/mainview/changes-selection.ts.
- **Session, chip.** A session is one process in a pseudo terminal in a
  worktree: a terminal, an agent, Timber, an editor, a multiplexer, or an
  agent's own login that Sign in started (a sign-in session, issue 348). Its
  chip is its tab in the Workspace panes, and the docs often say "chip" for
  the session as people see it. `TerminalSession` and `SessionKind` in
  src/shared/terminal.ts. "Chip" also names small labels, such as the review
  chip.
- **Session input.** What a session knows about its input, and the one way
  text goes into it: its turns, its input marks (such as text typed and not
  sent), why a follow-up cannot go now, and delivery, a paste and then Enter
  a moment later, never into a question. One module for the app and the mock
  engine. `createSessionInput` in src/shared/session-input.ts.
- **Session start.** What a request to open a session may start and what gets
  launched for it: the checks on it and their order, then the executable, the
  conversation, and the preview, the same for the app and the mock engine. It
  answers a plan or a refusal; running the program is not part of it. Not the "session
  starts" (`SessionStarts`), the list of agents and multiplexers a phone's "+"
  shows. `readSessionStart` and `resolveSessionStart` in
  src/shared/session-start-rules.ts, `launchSessionStart` in
  src/shared/session-launch.ts.
- **Settle.** A stage, unstage, or discard in the Changes view settles at the
  first read of the list that began after it ended; that read says which
  paths the write moved. src/mainview/store/changes-view.ts.
- **Shown chop.** A chop's kind, text, and agent as a phone's sheet showed them
  before Run, with the default agent it named. The chop runs only while it is
  still exactly that. `ShownChop`
  in src/shared/chops.ts.
- **Shown file.** The file of a file tab in sight: the selected worktree's
  shown file tab, or one in a pane, while the window and its Workspace tab
  show. The main process watches its folder and runs its timed check through
  `coveredWatch`, and tells the window only when it changed
  (`shownFileNews`). Whether it is **covered**, **watched**, or
  **unwatched** follows **Covered** above, with waits of 2 seconds and
  30 seconds. (A watched worktree is another thing.) `ShownFile` and
  `ShownFileNews` in src/shared/shown-files.ts; src/bun/shown-files.ts;
  src/mainview/store/file-viewer.ts.
- **Sidebar arrangement.** The order of the repositories and of each one's
  worktrees, and the groups, as saved in the desktop's settings and shared
  with phones. Part of the **sidebar state**, without the tags and header
  colors. The window shows a change of its own at once, keeps it over a list
  read until it is saved, puts the last saved arrangement back when a save
  fails, and holds one heard from a phone until no change, removal, or read
  of another list of its own is pending. Pinned worktrees are not part of
  it: they are the window's own, in its layout. Not a chop's arrangement
  (`ChopArrangement`). `createSidebarArrangement` in
  src/mainview/store/sidebar-arrangement.ts.
- **Sidebar filters.** The kinds of worktree the sidebar's Filters menu hides
  (issue 848): snoozed worktrees (but not the selected one, nor one with a
  review not seen yet), the primary checkout, worktrees not created
  with Timber, and all but those on a detached HEAD, which a worktree with a
  branch being rebased in it does not count as; and, once any tag is ticked
  there (issue 1636), all but those of a ticked tag. Beside the typed filter,
  which matches names. Saved in the layout, off by default.
  `SidebarFilters` in src/shared/sidebar-filters.ts.
- **Sidebar state.** What the sidebar draws that only the settings file
  holds: the repository list and order, each worktree order, the groups, the
  tags, and the header colors. Sent as `sidebarChanged` to the window and the
  phones after a save changes it. `SidebarState` in src/shared/sidebar-state.ts;
  made in src/bun/sidebar-changes.ts.
- **Sign in (an agent).** Run an agent's own login, from the registry's
  `signIn.login`, in a sign-in session the person sees, after showing the
  exact command (issue 348). The app keeps nothing the login prints. Not
  Timber's sign-in to a tracker or host, which Settings checks.
  `offersSignIn` in src/shared/agent-sign-in.ts; `OpenTerminalRequest.signIn`
  in src/shared/terminal.ts.
- **Sleep, snooze.** Both free memory. A session sleeps: its chip stays with a
  hollow dot, and Start brings it back in the same conversation. A worktree
  is snoozed: its sessions stay asleep until Wake. The person, the idle
  timer, or a death puts a session to sleep: an agent whose session host went
  away, or that was killed alone, sleeps in its conversation (issue 953,
  `SessionsLost`). A click on a sleeping chip, or one tap on a phone, wakes
  it, and Start fresh starts a new session beside one that cannot come back
  (issue 1221). A worktree's sleeping chips are held while Timber moves
  its folder, as when an arena's winner takes the arena's name: a reload
  keeps held chips until they move to the new worktree or are dropped.
  `holdChips` in src/mainview/store/terminal-sessions.ts.
  src/shared/sleep.ts, src/bun/session-sleep.ts.
- **Speech model.** The 672 MB of files the speech engine reads clips with. Not
  part of the app: downloaded when asked for in Settings, Speech.
  `SPEECH_MODEL` in src/shared/speech.ts, src/bun/speech-model.ts.
- **Rewritten by.** Who rewrote a branch, from Git's reflogs: "them" when the
  upstream was once at the branch's commit, "you" when the branch was once
  at the upstream's, and nothing when the reflogs cannot tell. Not the
  force-pushed mark, which a fetch sets and which goes once seen.
  `rewrittenBy` in src/shared/model.ts, src/bun/upstream-history.ts.
- **Speech to text.** Turning a clip into words on this computer, by the speech
  engine, a process of its own. Off until turned on in Settings, Speech.
  src/shared/speech-service.ts, src/bun/speech-engine.ts.
- **Start from.** The base a new worktree starts from, typed or picked from
  the listed branches in New branch or Start work: a local branch, a remote
  branch (fetched first), a tag, or a commit. Timber is given its exact name
  (`BaseRead.argument` in src/shared/base-ref.ts). Arena (Beta) has the same
  field for every attempt's base; Timber reads that one itself.
- **Stray container.** A Docker container in no worktree of any repository in
  the app's list: its Compose folder is elsewhere or gone, or Compose did not
  start it. The code's word: the interface says "Not linked to a worktree",
  but for the palette's "Remove stopped strays".
  One marked **Expected** is meant to be there, and the rail does not count it.
  `placeContainers` in src/shared/containers.ts.
- **Sync base.** Bring a local Start from base up to its upstream from the
  field, with Git: a fast-forward, or, for a base with commits of its own,
  a base backup first and then a move, which Undo puts back. Not Pull, which
  is a worktree row's action. `syncBaseSteps` in src/shared/base-ref.ts.
- **Tag group.** The rows of one repository with the same tag, drawn together
  while **Group by tag** is on, in the order **Sort by** gives them, one tag
  after another in the order of Settings (issue
  1526). While Sort by is My order, a row moves only inside it. It has no heading and is not saved. Pinned
  rows have tag groups of their own, before the rest. Not a group of
  repositories. src/shared/row-blocks.ts.
- **Task line.** One line a program appends to its session's status file
  (`TIMBER_APP_STATUS`) to report a task: the pairs of an OSC 7501 report
  with `id` required, such as `id=advisor-review:state=working`. For a
  program with no terminal of its own, such as a wrapper around a headless
  agent run. It sets only that task, never the root record, and reports
  only state: `title` and `msg` are dropped. Not a status hook's line,
  which has an `agent` key. src/shared/task-lines.ts.
- **Test control channel.** The desktop test's way into the running app:
  an HTTP server on a Unix socket that answers what the window shows, runs
  one of a fixed list of clicks in it, types into a session, and quits. Only
  in a development build started with TIMBER_APP_TEST_CONTROL; never in a
  stable or canary build. `startTestControlFor` in src/bun/test-control.ts;
  the launcher in tests/support/desktop-app.ts.
- **Unheard.** An engine call that failed or never answered, so the app
  learned nothing from it, and keeps what it showed. `unheard` in
  src/mainview/store/store.ts; `unheardRead` in
  src/mainview/store/open-file.ts.
- **Repository upkeep.** What the main process does as repositories are
  listed, change, are added, or are removed: the marks taken before a
  listing, forgetting what is gone, passing changes on, and the watches.
  `createRepositoryUpkeep` in src/bun/repository-upkeep.ts.
- **Watched worktree.** The one worktree whose files are watched for edits, so
  a change in them shows at once: the window's selected worktree while the
  window is visible, and a phone's worktree while its Changes tab is open.
  `WatchedPlace` and `createWorktreeEdits` in src/bun/worktree-edits.ts;
  `WatchedWorktree` in src/shared/phone/watch-params.ts. Whether it is
  **covered**, **watched**, or **unwatched** follows **Covered** above,
  with waits of 4 seconds and 30 seconds. While `worktree-edits.ts` watches
  a worktree, `refresh-policy.ts` skips its fallback poll for it
  (`watched`).
- **Watch bot.** A bot that runs commands on a schedule and posts what they
  find to Slack (`slack.mode: watch`): it watches no tracker and nobody calls
  it. Each of its jobs has a schedule, a command, and where it posts; a
  **finding** is one thing a job's command reports, with an ID and a revision,
  posted once per destination until the revision changes. Not a watched
  worktree. src/shared/watch.ts, src/bun/watch-runner.ts.
- **Workflow.** A named workflow Timber offers for a repository: a name, a
  description, and an agent command, from the machine's defaults and the
  repository's `.timber.toml`. src/shared/workflows.ts, src/bun/workflows.ts.
  The Workflows view of the side panel lists the selected worktree's
  repository's workflows, to start a worktree with one, add one in the view,
  or edit one in Settings. src/mainview/components/WorkflowsPanel.tsx.
  Start workflow, in a worktree's menus, starts one on a worktree that is
  there already. src/mainview/components/StartWorkflowDialog.tsx.
  The phone's Workflows view lists the same ones, to start one on the worktree
  shown or in a new one. src/phone/screens/WorkflowsPanel.tsx.
  Not the Workflow group of Settings, Shortcuts.
- **Worker.** A worktree Timber lists as linked to an issue, however it was
  made (Dispatch, Start work, a bot, or the command line), the primary
  checkout too, or one Dispatch made for a quick fix, unless it is an arena's attempt (a race's attempt kept by the person is a worker, and an undecided race is one card), or the orchestrator's tile
  holds its conversation. What the Orchestration board shows, along with a
  card for any other worktree while it has a crew question. A **dispatched worker** is one Dispatch made, whose workflow and
  agent the app remembers.
  `workersOf` in src/mainview/orchestration-format.ts. Not an agent: a worker
  may have no agent session, or several.
- **Worktree.** A Git worktree as Timber lists it (`timber ls --json`), one
  row in the sidebar; the primary checkout is one too. It is known by its
  common Git directory and its path, never by its branch or label.
  `Worktree` in src/shared/model.ts.

# Architecture

Timber app is a thin window over Timber and Git. This page says how it is put
together, where the line with Timber sits, what comes next, and what has
actually been run.

## Shape

```text
src/mainview   React interface, runs in the webview
      |        talks only to the Engine contract
src/shared     Engine contract, data model, typed bridge, pure parsers
      |
src/bun        Bun main process: the window, Git queries, terminal sessions,
               watching for changes, fetching
src/phone      the phone page, a second Vite build served by the phone bridge
```

- **Interface (`src/mainview`).** React with plain CSS. It never touches Git,
  files, or processes. It asks an `Engine` (see `src/shared/engine.ts`).
- **Engine contract (`src/shared`).** The list of things the interface may ask
  for, the data model, and parsers with no side effects. Two engines answer the
  contract: the desktop one, over Electrobun's typed RPC, and a mock with
  sample data for browser work and tests.
- **Main process (`src/bun`).** Runs on Bun inside Electrobun. It owns the
  window and everything that touches the machine.
- **Phone page (`src/phone`).** A small React page for a phone, served by
  the main process's phone bridge while Settings, Phone, "Let phones connect"
  is on. It asks a `PhoneEngine`, a part of the same contract, over an
  encrypted WebSocket (see [phone bridge](#phone-bridge) and
  [docs/phone.md](phone.md)).

`bun run dev:web` runs the interface alone in a browser against the mock
engine. That loop needs no desktop toolchain and is the default for UI work.

Where the mock engine answers a request the way the main process does, it
calls the same decision in `src/shared` rather than a copy, so a test on the
mock exercises the real rule. Each decision takes the request and what is
known now, and answers a refusal or a plan; the main process reads Git,
Timber, and Settings for what is known, the mock its pretend data. These are
shared:

- Staging, unstaging, and discarding files, and committing:
  `writeRequestReadable`, `planIndexWrite`, and `planDiscard` in
  `src/shared/change-writes.ts`, and the refusal when the command is not
  the one shown (`shownChangedMessage` in `src/shared/index-writes.ts`).
- Opening a terminal session, in `src/shared/open-request.ts`: the checks
  before anything is looked up (`checkOpenRequest`), the arena attempt
  (`requestedAttemptOf`, `attemptLaunchOf`), the agent from Settings
  (`requestedAgentName`, `savedAgentCalled`), Timber for a worktree's setup
  (`requestedSetupOf`, `setupCommandOf`), a workflow's agent
  (`workflowAgentOf`), and the words for what did not start
  (`notStartedWords`).
- Running `timber rebase --resolve` in a session: `requestedResolveOf`,
  `resolveCommandOf`, and `noPausedRebase` in `src/shared/open-request.ts`,
  with the arguments from `rebaseResolveArguments` in
  `src/shared/timber-rebase.ts`.
- Saving a file from the editor over one changed on disk: `changedOnDisk`
  in `src/shared/worktree-files.ts`.

Of the checks the mock says it makes as the main process does, two are
still written twice, each side with words of its own, since the main
process makes them while reading: that a worktree is listed with its folder
there (`findListedWorktree` in `src/bun/listed-worktree.ts`, which reads the
repository again and looks at the disk), and that a repository is in the
list and Timber is ready (`src/mainview/engine/mock-timber-ready.ts`).

Why the mock does not run the main process's whole session lifecycle over
a fake pseudo terminal, and which session rules are still written twice,
is in [decision 0002](decisions/0002-terminal-session-lifecycle.md).

### Desktop development commands

Three commands run the desktop app from source. They differ in what is left
when the window closes, and that is deliberate.

- **`bun run start`** builds the interface once and runs the app. Closing
  the window ends the app and the command.
- **`bun run dev`** builds the interface once and runs `electrobun dev
  --watch`. Closing the window ends the app, but the watcher keeps running,
  and a later change to a watched file (such as `src/bun/index.ts`) rebuilds
  and relaunches the app with a new window. The watcher prints nothing when
  the app exits, so the terminal looks idle. Stop it with Ctrl+C. This is
  kept because it is how a watch loop is expected to behave, and because
  `electrobun dev` has no option to end with the app: its usage lists only
  `--env`, `--watch`, and the `--inspect` flags.
- **`bun run dev:hmr`** runs the Vite dev server and `bun run start` side by
  side. Nothing relaunches the app there, so when either of them ends, the
  other is stopped too (`concurrently --kill-others`; only the app ending
  first was run). Closing the window ends the whole command. It succeeds
  when the one that ended first, usually the app, exited with 0
  (`--success first`).

With a terminal session running, closing the window first asks "Quit
Timber?", so the app and the command stay until Quit.

What each of the three leaves behind was observed on Linux only.

**`bun run build:host`** bundles the session host (`src/bun/session-host.ts`)
to `dist-host/session-host.js` (ignored by Git). `start`, `dev`, `build`, and
`build:canary` run it, because Electrobun builds one entry and the host is a
second one (see [kept sessions](#kept-sessions-issue-171)). A kept session of a copy run from source stays running after the dev app
quits; end it with Settings, Terminal, Stop all, or `bun dist-host/session-host.js
--stop-all`.

None of them fetches the bundled Timber, so they run the timber on PATH
until `bun run fetch:timber` has run once (see
[the bundled Timber](#the-bundled-timber)).

### Two type checks

`bun run typecheck` is the everyday check. It needs no toolchain and applies
the full strict settings to this project's code, using a small stand-in for
the Electrobun browser SDK (`types/electrobun-web.d.ts`).

`bun run typecheck:desktop` checks the same code against the real SDK in
`.hutch/devkit`. Two things about `tsconfig.desktop.json` are deliberate:

- It lists the `electrobun/...` import paths itself instead of extending the
  devkit's own tsconfig, because that file sets `baseUrl`, which TypeScript 7
  no longer accepts. Add a line there when the app imports a new SDK entry.
- It turns `exactOptionalPropertyTypes` off, because the SDK ships as
  TypeScript source and its own files do not pass that setting.

`bun run typecheck:desktop` is also the only check that sees the main
process's bridge table, because `bun run typecheck` leaves out
`src/bun/index.ts`. Electrobun types the handler maps of `defineRPC` as
optional, so a request or message declared in `src/shared/rpc.ts` with no
handler would compile and fail only when the window sent it (see
[the bridge's requests](#the-bridges-requests) for where the requests come
from). The table in
`src/bun/index.ts` therefore ends with `satisfies BunHandlers`, a type in
`src/shared/rpc.ts` that needs one handler for every request and message of
`AppRPC["bun"]`, with the declared params and response. A missing handler
fails with TS2741 and one for a name that is not declared fails with TS2353.
Electrobun's own type already rejected an undeclared name; it now fails
against our type too. `BunHandlers` leaves out Electrobun's `_` and `"*"`
fallbacks, since a fallback would hide a missing handler. This is types
only: nothing changes at run time, and the time limits stay in the window
(`REQUEST_TIME_LIMITS` in `src/mainview/engine/desktop-requests.ts`).

### The bridge's requests

Each `Engine` method that returns a promise is a request, and is written
out once, in `src/shared/engine.ts` (issue 799). `EngineRequestName` in
`src/shared/rpc.ts` names them, and `AppRPC["bun"]["requests"]` gives each
one its method's arguments, as an array in order, and its method's answer.

- **The window.** `engineRequests` in
  `src/mainview/engine/desktop-requests.ts` answers every request of the
  desktop engine with one JavaScript `Proxy`: a call sends its name and its
  arguments, without the `undefined` ones at the end, and the time limit
  that `REQUEST_TIME_LIMITS` gives that name, or none for the bridge's 15
  second default. The table says why each limit is what it is. `then` and
  symbols are not requests, so the engine can pass through `await`
  (`createEngine` is async). `src/mainview/engine/desktop.ts` writes out
  only the messages it sends, `onQuitRequested`, and one request that does
  more than cross the bridge: `agentWorktreeParents`, which answers no
  parents when it fails or runs out of time. Its other `on*` subscriptions
  come from the events map (see "The bridge's events" below). Only those parts
  are there to spread or list: `{ ...engine }` and `Object.keys` see no
  request.
- **Unanswered reads.** A read or list that the window does not hear back
  about, because the bridge failed or the time limit ran out, answers its
  own failure instead of throwing (issue 802). `UNANSWERED_READS` in
  `src/mainview/engine/unanswered-reads.ts` gives each such method's
  failure, in the shape the method already has for one (`ok: false`,
  `outcome: "failed"`, or `state: "failed"`) and in the words "The app did
  not hear ...". `engineRequests` uses it for the desktop engine, and
  `withUnansweredReads` wraps the mock engine the same way, a method set on
  it later included. So the store calls these reads with no `catch`. Actions
  are not in the table, and keep their catches in the store: what an
  unanswered action did is unknown, so the store says so, rolls back, or
  shows a toast. Neither are reads whose callers handle a missing answer
  each in their own way, such as `readIssueStatuses` and `readWorktreeFile`.
- **The main process.** The handler table in `src/bun/index.ts` stays
  explicit, since many handlers check or do more than pass a call on. Each
  takes the arguments array (`removeRepository: ([path]) => ...`).
  `BunHandlers` needs one for every request, so a missing one fails `bun
  run typecheck:desktop`. The bridge sends JSON, so an argument left out
  before the last one arrives as `null`: `WireArguments` types each one
  that may be `undefined` as maybe `null` too, and the handler turns it
  back (`createRepositoryGroup`, `placeRepository`, `takeBot`,
  `slackConnectStart`), or takes `null` as left out (`savePreferences`,
  `agentUsage`, `confirmQuit`).
- **Kept by hand.** The messages the window sends, the window's `askQuit` and
  `askPick`, and `onQuitRequested` and `onPickAsked`, which answer them, in
  `src/shared/rpc.ts` and `src/mainview/engine/desktop.ts`. `tests/desktop-requests.test.ts` checks
  that the bridge holds exactly the `Engine` requests and events and that
  only these are left out, and how the proxy sends.

### The bridge's events

Each event the main process tells the window is one entry of the
`EngineEvents` map, `ENGINE_EVENTS` in `src/shared/engine-events.ts`
(issue 1033). An entry's name is its bridge message, and its doc comment
says what the event means. It names its audience (`window`, `phones`, or
`both`), kept as its literal type for the main-process hub and the phone side
to read (issue 1034),
and, when the payload on
the wire wraps the value a listener gets (`repositoryChanged` crosses as
`{ path }` and its listener gets the path), the `open` that takes the value
out. Payloads keep the shapes they had, so the main process's sends in
`src/bun/index.ts` and the phone's events are unchanged.

- **`Engine`.** `EngineEventSubscriptions` gives `Engine` one subscription
  per entry, named `on` and the capitalized entry name
  (`onRepositoryChanged`), each returning a function that stops listening.
  `Engine` extends it, so its own body holds no event.
- **The bridge.** `AppRPC["webview"]["messages"]` is the map's wire payloads,
  by name.
- **The window.** `desktopEvents` in `src/mainview/engine/desktop-events.ts`
  builds a handler for each entry's message, which opens the payload and
  tells the listeners, and the subscriptions, both from the map's keys, so
  neither can leave an event out. `createDesktopEngine` hands the handlers
  to Electrobun and spreads the subscriptions into the engine.
- **The mock.** `createMockEngine` keeps one `createEngineEventHub`. Its
  named controls (`tellShownFile`, `clickNotice`, `announceChange`, and the
  rest) and the mock's parts (terminals, Slack, phones, remotes, chops) tell
  an event with one `emit(name, value)` call, and the engine spreads the
  hub's subscriptions. A payload is copied once where it is told, so every
  listener of one event gets the same copy.
- **The main process.** `createEventHub` in `src/bun/event-hub.ts` is the
  main process's single event hub (issue 1034). `events.tell(name, wire)`
  reads `ENGINE_EVENTS[name].audience` and sends to the window, the paired
  phones, or both, each inside its own `try`/`catch` so a failure on one side
  never stops the other. `events.tellPhone(name, data)` sends only to paired
  phones, for phone-only broadcasts and for `pullRequestsChanged` after the
  window made a pull request or pushed. `repositoryChanges` has one
  subscription in `src/bun/index.ts`.
- **The phone.** In `src/shared/phone/methods.ts`, `PhoneEvents` derives the
  shared entries from `PhoneEngineEventName` and `EngineEventWire`, combined
  with the phone-only broadcasts (`noticeCleared`, `agentsChanged`,
  `pushChanged`, `permissionsChanged`) and per-socket events
  (`terminalOutput`, `terminalSize`, `shownAsked`, `worktreeEdited`).
  `PhoneBroadcast` and `PhoneEngineListener` derive from the same map. In
  `src/phone/socket-engine.ts`, `EVENT_READERS` requires a reader for every
  `PhoneEventName`, so typecheck fails if a phone event in the map lacks one,
  and the `heard` listener map is built from its keys.
- **Checked.** `tests/desktop-requests.test.ts` checks that the bridge's
  messages are the map's events, that the events for phones
  (`PhoneEngineEventName`) match the broadcasts the window hears too, and
  that their wire payloads and `PhoneEngineListener` match the map.
  `tests/event-hub.test.ts` checks audience routing and failure isolation in
  both directions. `tests/engine-events.test.ts` checks the window/mock hub's
  order and stopping. The events suite (`tests/engine-contract/suites/events.ts`)
  subscribes to every entry on the mock and on the desktop engine's side,
  and on the desktop side hands each message in and checks its listeners
  hear the opened value until they stop. The main process's engine only
  sends events, so it has none to subscribe to.

To add an event, add its entry to the map, its send in `src/bun/index.ts`
(and its reader in `src/phone/socket-engine.ts` when phones hear it), and its
control in the mock.

### Engine contract suites

The browser tests run on the mock engine, so they prove the app only as far
as the mock answers as the main process does. The suites in
`tests/engine-contract/suites/` check that (issue 927). Each takes an engine
factory and a scene, a temporary real repository made by
`tests/engine-contract/scene.ts`: `sample` on `main`, its linked worktree
`feat/x` with a modified and an untracked file, and a branch `spare` that no
worktree has checked out. `mock.test.ts` runs every suite on the mock engine,
given the scene as its pretend data, built from the scene's description and
never from what the main process read. `bun.test.ts` runs them on the main
process's engine, both the window's build and a phone's. Each suite makes
its own scene, since some cases write.

- **The main process's engine.** `src/bun/index.ts` starts the window and
  cannot be loaded in a test, so the requests it answers, every one a phone
  may ask and the few the window alone asks that the suites check, are in
  `createEngineCore` (`src/bun/engine-core.ts`), the one built handler set
  (issue 1036). The window's handler table spreads its build
  (`windowRequests`), and each phone bridge gets a build of its own
  (`by: "phone"`, see "The one built handler set" below). The parts it
  answers from that the suites build too (the repository list over recent
  listings with the installed Timber, the saved preferences, the file
  changes with the Git writes, the terminal sessions, the history, and the
  text search) are built in one place, `src/bun/engine-parts.ts`, in two
  stages (`createListParts`, `createSessionParts`) that `index.ts` and
  `tests/engine-contract/engines.ts` both call. The suites give every other
  part a stand-in from `tests/support/engine-parts.ts`. Left out of the
  building: the repository watch and the listing pace, so the kept listing
  of issue 867 is not used, and what a Git write tells the watch. Left out
  of the answers: the force-push marks, sidebar tags, and seen reviews that
  `index.ts` adds to the shown list (`shown`).
- **The phone's path.** `bun.test.ts` runs the suites over the phone's build
  too (`phoneEngine`), with `Engine`'s signatures, so a phone's params checks
  stay with `tests/phone-bridge.test.ts`. The three requests of the suites a
  phone may not ask (`readTrialSections`, `renameTerminal`,
  `shareBotOverview`) are the window build's there. The terminal suite also
  checks, for both builds, that a session's changes reach the save of the
  sessions and the phones' alerts (`HeardTerminalChanges`).
- **What is compared.** Only the parts both engines must agree on
  (`tests/engine-contract/projections.ts`, which lists what it leaves out and
  why), against what the scene says, never one engine's answer against the
  other's.
- **Read-only.** Every read is checked to leave the files, refs, index, and
  worktree list of each checkout as they were (`sceneFingerprint`).
- **Covered so far.** Repository and worktree reads (`listRepositories`,
  `loadRepository`, `listBranches`), what the settings say about a
  repository's chops (`readChopOptions`), the bots the window shared for
  the phones (`shareBotOverview`, `readBotOverview`), the Changes view's list and its
  index writes (`readFileChanges`, `stageFiles`, `unstageFiles`), a merge
  conflict resolved, continued, and aborted (`resolveConflict`,
  `finishOperation`), on a scene whose linked worktree is in a merge that
  stopped, and a shell
  session's records (`openTerminal`, `listTerminals`, `readTerminal`,
  `renameTerminal`, `closeTerminal`).
- **Where they run.** In CI, on whichever shard gets each file. The main
  process's side needs the installed Timber, which the Windows job does not
  have, so it is skipped wherever Timber is not found; off Windows a test
  fails then, so the real side is never skipped quietly in CI. The terminal
  suite runs a shell of its own, `/bin/sh`, so the main process's side of it
  is skipped on Windows.

A difference found is fixed in the same PR or filed, and the case stays on
for the engine that passes, with the issue number at the case for the other.
The first run found two: the mock offered only the branches of its
worktrees, so it now takes `spareBranches`; and the main process read a
repository not in the list for `loadRepository`, which now answers null, as
the mock and `listBranches` did.

### The one built handler set

Before issue 1036 the phone's handlers wired the main process's parts a
second time, so a step added to a window's request (the quit save told
what came of `openTerminal`, for one) did not reach the phone's. Now
`createEngineCore(parts, { by })` in `src/bun/engine-core.ts` is the one
built handler set:

- **The window's build** (`by: "window"`) answers every request a phone may
  ask (`PhoneEngineMethod`) and the window's `readTrialSections`,
  `renameTerminal`, `shareBotOverview`, and `savePreferences`, plus the
  glue of the window's messages that is a decision: `writeTerminal`,
  `attend` (the saved sessions, the alerts, what is watched, and the
  selected worktree's edits follow it, and a session coming forward is
  seen), and `terminalChanged`, where a session's change goes (the window,
  the save of the sessions, the desktop's alerts, the phones' alerts
  without a Done message, the bells). `savePreferences` tells the phones
  `agentsChanged` when the agents or multiplexers changed, after
  `afterPreferencesSaved`, the app's own steps. `index.ts` spreads the
  requests into its handler table with `windowRequests`; its other entries
  call one part each.
- **A phone's build** (`by: "phone"`) is the same requests narrowed to
  `PhoneEngineMethod`, with `Engine`'s signatures and `whyGone` last for the
  writes marked `asksAgain: true` in `PHONE_METHODS`, plus the phone's own rules
  (`src/bun/phone-handlers.ts`): the linked or listed issue checks of
  `readIssue`, `readIssueDetails`, `readIssueStatuses`, and `updateIssue`;
  `openWorktree` only for a listed branch; the size caps of
  `listWorktreeFiles` and `readImageFile`; `readFileStamp` only in a listed
  worktree; `runChop` refused while Use chops is off; the phones' own
  history and text search instances; the phone side of a pull request and
  of Pull or Push; the bot switch as a phone presses it; the arena pick run
  through the window (`./window-pick.ts`); the unsaved-text check when
  removing a repository; and Done and Discard
  (`./phone-removal.ts`). `phoneHandlers` turns it into the bridge's table,
  taking each method's params record apart by its `args` in
  `PHONE_METHODS`.
- **The list check lives in the parts.** Whether a repository is in the
  app's list is each part's own check (`isListed` or `includes`), as it is
  for the window; the phone no longer wraps a part with one of its own. The
  arena pick (`createWindowPick`'s `isListed`) and a phone's bot switch
  (`createBotSwitch`'s `includes`) gained theirs with this change, and a
  phone's `listArenas` is now the window's, which also remembers which
  arenas can take a header color.
- **Checked by** `tests/engine-drift.test.ts`, which, for each
  `PhoneEngineMethod`, asks both builds on a listed repository over parts
  that record every call, and expects the same answer and the same parts
  asked, apart from the differences above, written in the test; by the
  contract suites over both builds; by `tests/engine-core.test.ts` for the
  glue; and by the phone handler tests, which build their parts with
  `fakeEngineParts` in `tests/support/engine-parts.ts`.

### Browser tests

The files named `*-browser.test.ts` drive the interface in the installed
Chrome or Chromium over its debugging protocol (`tests/support/browser.ts`),
and are skipped where none is installed. `openSidebarPage` opens one of the
pages in `tests/support/*-page.tsx`, the app over the mock engine. Each
starts the app with `mountTestApp` (`tests/support/mount-test-app.tsx`),
which does what `src/mainview/main.tsx` does first: it puts the saved theme
and terminal look on the page before the first draw. The app draws the theme
again only when the choice changes, so a page without it has none of the
theme's colors, and a dialog no background or border.

The same tests can run in WebKitGTK, the engine the Linux window draws with
([decision 0003](decisions/0003-webkit-browser-tests.md)). Every test of a
page talks to one `BrowserDriver` (`tests/support/browser.ts`): the Chrome
driver there, or the WebKit driver in `tests/support/webkit-driver.ts`, which
starts WebKitWebDriver and its MiniBrowser and drives it over W3C WebDriver.
`TIMBER_APP_TEST_BROWSER=webkit` picks WebKit, and fails instead of skipping
when WebKitWebDriver (`WEBKIT_WEBDRIVER_BIN` names another) or MiniBrowser
(`MINIBROWSER_BIN`) is missing. `bun run test:webkit` runs the files in
`WEBKIT_TESTS` (`tests/support/webkit-tests.ts`), the tests of the wheel
and of the window that never scrolls, that way under xvfb, one at a time,
as the CI job `webkit` does; given files, it runs those.
`NOT_ON_WEBKIT_YET` lists every other browser test with why. A new browser
test goes on one of the two lists, or `tests/webkit-tests.test.ts` fails.
The phone page's tests run on Chrome only.

Those pages are built once, not per test file. `testPages` in
`tests/support/test-pages.ts` runs `vite build` with the repository's
`vite.config.ts` on every page, in React's development build so StrictMode
and React's checks run as in `bun run dev:web`, and keeps the output in
`node_modules/.cache/timber-test-pages/<hash>`. The hash covers `src/`, the
pages, that file, `vite.config.ts`, `package.json`, `bun.lock`,
`tsconfig.json`, and the devkit's `package.json`, so a change to any of them
builds again on the next run, and an unchanged checkout reuses the build.
Bun's parallel workers share it: the first to need it takes a lock folder
and builds, about 2 seconds, while the others wait up to 25 seconds. A lock
whose process is gone, or older than two minutes, is taken over; each build
goes into a folder of its own and only the first to finish is kept. A build
for other sources is removed once no run has used it for a day, since
another run may still be serving it. The hash leaves out the devkit's other
files and packages changed by hand in `node_modules`: delete the folder to
build again after those, or to build again regardless.

Each test file then starts its own `Bun.serve` on port 0 that serves the
built files, the page's HTML with its stylesheets and script, and the
file's `/timber-test-api` routes, and its own Chrome with a fresh profile.
Before issue 581 each file started a Vite dev server, which built the app
from source on the first load: with four files at once, opening a page took
8 to 9 seconds and each reload about 2. Built, it takes about 2 seconds and
a reload under 1. CI needs no extra step, as each shard builds once.

Faster loads also load the lazy chunks, such as xterm.js, in milliseconds.
A browser test that checks something right after an action must wait for
what can still change, not rely on a slow load to check first.

### Screenshot tests

`tests/screens-*-browser.test.ts` take the main screens, every Settings
section among them, and compare each with its kept image in `tests/screens`
(issue 928), so a rule added to the stylesheet for one part cannot move
another unseen. The desktop screens are `tests/support/sidebar-page.tsx`, the
app over the mock engine's usual sample, at 1280 by 800. The phone's are its demo (`tests/support/phone-demo-page.tsx`,
in the same build, with `__PHONE_DEMO__` defined) at 390 by 844, one pixel to
a CSS pixel.

The page is held still (`tests/support/still.ts`), so two runs in a row draw
the same pixels: `Date` stops at a fixed instant after the mock's sample
dates; `Math.random` and `crypto`'s random values come from one seeded
sequence, so the mock's ids are the same each load; animations end at once
and transitions are off; the caret is hidden; and the time zone (UTC),
language (en-US), and `prefers-color-scheme` (light) are fixed. The desktop
images are dark all the same, since the default theme is a fixed dark one;
the phone's follow the system, so they are light. Timers and
`performance.now()` keep running. Chrome hides scrollbars and draws text
without hinting or colored edges. Before a screen is taken, the test waits for
the fonts, the images, and two frames, and the screen is the first of two
screenshots in a row, a tenth of a second apart, that are the same. A part the app does not draw itself
and that differs by machine is covered with one gray: the desktop terminal,
which xterm.js draws with WebGL.

`expectScreen` (`tests/support/screens.ts`) compares the PNGs pixel by
pixel (`tests/support/png.ts`, `tests/support/screen-compare.ts`): no
channel of any pixel may move by more than 2 of 255, room for rounding only,
so a hairline that moves or a color a little off shows. A screen that does not match writes
`<name>.kept.png`, `<name>.now.png`, and `<name>.diff.png`, the kept image
faded with every changed pixel in magenta, into `artifacts/screen-diffs`, and
CI uploads that folder as `screen-diffs-<shard>` when the shard fails. A
screen's images from an earlier run are removed at its first comparison in a
run, not at a later one, so the second sidebar test, which shows that two
runs in a row match, cannot wipe out the first one's failure. A screen with no kept image
fails too and writes its `.now.png`. `bun run test:screens:update` runs the
three files with `TIMBER_UPDATE_SCREENS=1`, which writes each kept image that
no longer matches; it fails where the tests cannot run, rather than ending
green with nothing written. `tests/screens.test.ts` checks that the folder
holds one image for each name in `SCREEN_NAMES` and no other, and acts out
`expectScreen`'s cases on temporary folders: a match, a change within the
tolerance, a mismatch, a missing or unreadable kept image, and an update.

The tests run on Linux with Chrome or Chromium, and are skipped elsewhere:
another system draws text differently. Text is in the bundled Geist fonts, so
a developer's Linux machine and CI's runner should draw the same, but CI is
the reference. Its runner's Chrome is updated with the runner image, and a
new Chrome can draw text a little differently and fail these tests with no
change to the code; the failure names the Chrome that took the screen. Then
copy the `.now.png` images from the artifact into `tests/screens`.

### The desktop test

Every other test runs the interface in a browser or a module on its own, so
until issue 926 quitting the app and starting it again was only tried by
hand, and the bugs on that path (issues 884, 903, 761, and 659) were found
in the installed app. `bun run test:desktop` (`scripts/test-desktop.ts`)
builds a development build (`electrobun build --env=dev`, with the pinned
Timber) and runs `tests/desktop-restart.test.ts` against it under
`xvfb-run`, or on the display in DISPLAY where xvfb is not installed. Linux
only so far. The `desktop` CI job runs it on `ubuntu-24.04`, with WebKitGTK,
the tray library, and xvfb installed by apt, and `check` requires it.

- **The sandbox.** `tests/support/desktop-app.ts` starts the build's
  launcher with HOME, XDG_CONFIG_HOME, XDG_CACHE_HOME, XDG_DATA_HOME,
  XDG_STATE_HOME, XDG_RUNTIME_DIR (mode 0700), and TMPDIR all in one
  temporary folder, and a temporary real repository saved in its settings
  file, so nothing of the person's own is read or written. The app also
  works there, so a run that is killed has its app found and stopped by
  `scripts/test.ts` (see below). After the test, `removeSandbox` kills what
  still runs from the folder, found as `scripts/test.ts` finds a run's
  processes (the launcher starts the app in its own folder, so its TMPDIR
  is what names it), and removes it. The tests are skipped without
  TIMBER_APP_DESKTOP_LAUNCHER, which the script sets to the launcher, and
  fail when it names a file that is not there, so a broken build never
  passes as skipped.
- **The control channel.** `src/bun/test-control.ts` is an HTTP server on a
  Unix socket in the main process: `GET /state` answers what the window
  shows (whether the page loaded, the sidebar's worktree rows, the selected
  one, and the chips) and every session, with whether the session host keeps
  it, and the end of its output;
  `POST /page` runs one of a fixed list of page actions (select the first
  worktree, click Open terminal), never script the caller sends; `POST
  /write` types into a session; `POST /quit` quits as the person's Quit
  answer does (`quitGuard.confirm`), answering first. The window is read
  with Electrobun's built-in `evaluateJavascriptWithResponse` request, so
  the interface has no code for the test.
- **Off in release builds.** `startTestControlFor` makes the whole decision:
  it starts the server only in a build whose channel is `dev`, read with no
  fallback, so a build whose channel cannot be read never starts it, and
  only when TIMBER_APP_TEST_CONTROL names a socket in a folder of the
  person's own that only they can open. Stable and canary builds never
  start it; `tests/test-control.test.ts` says so. Whoever can reach the
  socket can type commands into a session, which is why it is held to the
  person's own private folder and to development builds. While the variable is set,
  a development build also never loads the interface from a Vite server, so
  the test runs the interface it was built with.
- **What the test does.** It starts the app; waits for the page and the
  repository's row; selects the worktree and clicks Open terminal; types
  `tty` and waits for a `/dev/pts/` path; quits; starts the app again; and
  waits for the shell to be back, a new session started from the saved one
  (`restored`) whose chip shows and which answers `tty` again. That is the
  default path, through `sessions.json`.
- **Kept sessions (issue 939).** A second test saves `keepSessions: true`
  in the sandbox's settings (`createRepository`'s `preferences`), opens a
  shell the same way, sets a variable in it and prints a marker, and quits
  without stopping the kept sessions. The session host must still run, with
  its socket under the sandbox's XDG_RUNTIME_DIR and the shell under it
  (`sessionHosts` reads both from `/proc`), and `quit` waits only for the
  rest to end. The second launch must take over the same session: same id,
  kept, restored from the saved session, its chip shown, the marker in its
  output, the same processes still running, and only one shell. `tty` answers, and
  the variable from the first launch is still set. Quitting with `stopKept`
  must then leave no process of the sandbox, host and shell included.

### What a test run leaves behind

Nothing, when it runs through `bun run test` (issue 536), except the images
of a failed screenshot test in `artifacts/screen-diffs`, which CI uploads
(see [screenshot tests](#screenshot-tests)). `scripts/test.ts`
runs `bun test` with a temporary folder of its own, named in TMPDIR, TEMP,
and TMP, so every `tmpdir()` of the tests and every process they start puts
its files there, and runs it in a process group of its own. When the run
ends, passing, failing, or stopped by SIGINT, SIGTERM, or SIGHUP, it kills
what is left of the group and, on Linux, the processes found in `/proc` that
work in the folder, name it, or have it as TMPDIR: a terminal's shell leads a
session of its own, which a process group does not reach. Then it removes the
folder. A run killed outright leaves its folder until the next run, which
first removes the folders, and processes, of runs whose process is gone.
Given `--timings`, it also gives `bun test` a copy of that file in the
folder, with a duration for every test file there is (issue 704;
CONTRIBUTING.md, "Running tests").

This is done outside the tests because it cannot be done inside them: the
workers of `bun test --parallel` are stopped without running an exit or
signal handler, and `process.on("exit")` does not run even without
`--parallel`.

A browser's `close()` (`tests/support/browser.ts`) waits until Chrome and
every helper that names its profile have ended before it removes the
profile, since they write to it while they shut down, and removes the folder
Chrome made for itself in the temporary folder, found through the profile's
SingletonSocket link. A browser a test file left open, such as after a
failed test, is closed after the file by the preload `tests/support/cleanup.ts`.
The WebKit driver's `close()` ends its WebDriver session, which closes
MiniBrowser, then ends WebKitWebDriver and removes the folder it gave
MiniBrowser for its XDG data; both inherit the run's TMPDIR, so the run's
end stops whatever a killed test left.

Chrome puts a Unix socket in the temporary folder, and such a path may have
at most 108 characters on Linux. Under `/tmp` it is about 80 with the run's
folder; a much longer TMPDIR makes Chrome fail to start with "Socket path
too long".

### Tests on Windows

`bun run test` runs on Windows too, and the `test-windows` CI job fails the run
when a test fails there. That job installs no Timber, so the tests that need
the installed Timber are skipped in it and are run on a Windows machine with
Timber instead (see [what has been verified](verification.md)). A few things
keep the tests the same on both systems:

- **Paths.** Recordings write their folder as `/work`. `recordedHere` in
  `tests/support/timber.ts` puts the test's own folders in place, with
  backslashes on Windows as the real Timber prints them, escaped when the
  recording is JSON. Git prints worktree folders with forward slashes there,
  so `listedWorktrees` reads them back in this system's form. A stand-in that
  records folders keeps them with forward slashes.
- **The temporary folder.** It can be given in its short 8.3 form, such as
  `C:\Users\RUNNER~1\...` on GitHub's runners, while Git and Timber print the
  long one. `tests/support/windows.ts`, loaded first through `bunfig.toml`,
  puts the long form of the run's temporary folder in TEMP and TMP. At the
  end of a run `scripts/test.ts` stops the tests with `taskkill /T /F` and
  removes that folder, with the compiled stand-ins in it; neither is tried
  on Windows yet.
- **Stand-ins.** A stand-in Timber that runs a Bun script is compiled into a
  `timber.exe` on Windows (`bunStandIn`), like the installed one: cmd.exe
  refuses an argument with a line break for a `.cmd` file, and stopping a
  `.cmd` leaves the Bun it started running, holding its output. A stand-in
  player or `notify-send` ends in `.exe`, since `Bun.which` finds a file
  there only by an extension in PATHEXT.
- **Timeouts.** A run of the installed Timber takes from under a second to
  over four there, so each file that runs it sets a default timeout of a
  minute on Windows, and of 30 seconds elsewhere, as `bun run test` gives
  every test (`REAL_TIMBER_TIMEOUT_MS`). Bun sets the default again for each
  file, so a preload cannot.
- **Private folders.** Timber reads its private records and credential store
  on Windows only when their access list allows nobody but the user, SYSTEM,
  and Administrators. A test that writes such a folder by hand makes it with
  `privateFolder`, since a temporary folder can allow others too.

A test that cannot run on Windows is skipped there with a comment that says
why: it acts out a Linux-only feature such as restarting through `/proc`,
needs a POSIX shell or pseudo terminal, uses permission bits that Windows
does not have, or makes symbolic links, which Windows allows only in
Developer Mode or for an administrator.

### Test coverage for Fallow

Fallow scores each function's risk (CRAP) from its complexity and how much of
it the tests run. Without coverage it estimates the second from which tests
import the function, so a short function could score as if untested. It reads
an Istanbul coverage map (`coverage-final.json`) or V8 coverage. Bun runs on
JavaScriptCore and writes neither: `bun test --coverage` writes text or lcov.

- **The converter.** `scripts/lcov-to-istanbul.ts` reads one or more lcov
  files, sums each line's hits across them, and writes
  `coverage/coverage-final.json` with paths relative to the repository root.
  Bun's lcov counts hits per line only and names no functions or branches,
  and Fallow matches a function in the map to its own by name. So the
  converter asks Fallow for its list of functions (`fallow health` with a
  CRAP limit of 1, which every function meets) and writes an entry for each
  function in a covered file, with Fallow's name and lines. Fallow takes a
  function's coverage from the lines inside it.
- **Locally.** `bun run coverage` runs every test with lcov coverage into
  `coverage/` (git-ignored) and converts it. Fallow finds
  `coverage/coverage-final.json` by itself, so `fallow health`,
  `fallow audit`, and `bun run check:fallow` use it, without saying so, for
  as long as it is there. Its hits are by line number, so after an edit
  that moves lines the scores are wrong, not just old: delete the file, or
  run `bun run coverage` again.
- **In CI.** Each of the five `test` shards runs with
  `--coverage --coverage-reporter=lcov` and uploads its `lcov.info` as the
  artifact `lcov-<shard>`, failing when there is none. The `fallow` job waits
  for the shards (`needs: test`), downloads the five, merges them, and
  passes `--coverage coverage/coverage-final.json` to both the audit and the
  full check. The merge names each shard's file, so a missing one fails the
  job instead of leaving the scores estimated. The paths are already
  relative, so no `--coverage-root` is needed. Fallow now starts only after
  every shard passed, so `check` finishes later than the shards by the
  fallow job's run, and a failed shard skips Fallow until the tests pass.
  The full check runs on pull requests as well as on main, since a change
  can lower the coverage of a function in a file it does not touch, which
  the audit, looking only at changed files, would miss.

What the scores leave out, so measured coverage there reads low or falls
back to the estimate:

- **Windows.** The `test-windows` job collects no coverage.
- **Page code in headless Chrome.** The browser tests run the interface in
  Chrome, and only the Bun side of those tests is measured. The `webkit`
  job's run on WebKit feeds no coverage; `tests/webkit-driver.test.ts`
  covers the WebKit driver against a stand-in WebKitWebDriver.
- **Code in another process.** A script or Timber stand-in that a test
  starts with `Bun.spawn` runs outside the measured process, so its lines
  count as not run, as for `scripts/check-commit-attribution.ts`.
- **Test files.** Bun leaves the test files themselves out of its lcov, so
  their functions keep the estimate, as does any file no test loads.
- **Some names.** A few functions that Fallow names after a call with a
  quoted argument, such as `input.addEventListener("change")`, do not match
  and keep the estimate.

Measured coverage can score a function worse than the estimate did: a
function in a file the tests load but that no test runs counts as untested,
so its CRAP score is its cyclomatic complexity squared plus itself, and a
function of complexity 5 reaches the limit of 30. Test it, or split it.

## Boundary with Timber

Timber's safety logic must exist once. The app follows two rules:

1. **What Timber owns or changes goes through Timber's machine interface.**
   The worktree list is `timber ls --json`. New, open, rebase, and done run
   the `timber` command, and the interface shows the command before it runs.
   Creating a worktree and opening an existing branch are built (see
   [creating and opening worktrees](#creating-and-opening-worktrees)), and
   so is rebasing, which reads Timber's result file (see
   [rebasing a worktree](#rebasing-a-worktree)). Pull requests come from
   `timber __app-pr`, with Timber's GitHub or Bitbucket login (see
   [pull requests](#pull-requests)), and the live state of a worktree's
   issue from `timber __app-issue`, with Timber's tracker logins (see
   [linked issues](#linked-issues)). Recovery backups are listed, restored,
   and deleted with `timber backup list --json`, `timber backup restore`,
   and `timber __app-backup delete` (see
   [recovery backups](#recovery-backups)).
2. **Git is asked directly only for read-only status that Timber does not
   report.** Today that is which repository a folder belongs to, how each
   branch stands against its upstream, which branches there are to offer
   for picking, the changed files and diffs of the Changes view (see
   [the Changes view](#the-changes-view)), and the status of the selected
   worktree for the background check (see
   [watching for changes](#watching-for-changes)). Git is invoked as an
   executable plus an argument array.

Five things are not read-only and do not go through Timber, because Timber
has no command for them:

- **Fetching** (see [fetching](#fetching)). It writes only remote-tracking
  refs (`refs/remotes/`), which Timber neither owns nor checks, and never a
  local branch, a tag, the index, or a working tree.
- **Sync actions** (see [sync actions](#sync-actions)), started from a
  worktree's row: Pull, which fetches and then fast-forwards the worktree's
  branch to its upstream, and Push, which runs `timber publish`. Neither
  creates, rebases, or removes a worktree, makes a merge commit, or
  rewrites a branch, and Push never force-pushes.
- **Index writes** (see [staging and unstaging](#staging-and-unstaging)),
  from the Changes view: Stage (`git add`), which also marks a conflict
  resolved, and Unstage (`git restore --staged`, or `git rm --cached -f`
  before the first commit). They write only the index of a worktree Timber
  lists, never a ref, a commit, or a working tree file.
- **Discards** (see [discarding](#discarding)), from the Changes view,
  after a confirmation: working tree restores of listed files (`git restore
  --worktree`, or `git restore --staged --worktree --source=HEAD` for a
  staged file) and deleting listed untracked files (`git clean -f`, never
  `-d` or `-x`). They write only the files named, on disk and in the index,
  never a ref or a commit, and never a folder or an ignored file.
- **Commits** (see [committing](#committing)), from the Changes view:
  `git commit -F -`, which adds one commit of what is staged on the
  worktree's current branch. It never amends, stages, or pushes, and never
  runs on a detached HEAD or during a merge, rebase, cherry-pick, or revert.
  Amending is left out because it rewrites a commit, as the sync actions
  never do.

An agent that writes a commit message or a pull request's text (see
[generating text](#generating-text)) is none of these: it starts an outside
program, as a session does, and sends the diff to that agent's provider, but
writes nothing in a repository and runs no Timber command.

Everything else that writes still goes through Timber.

Timber itself rules out GUI work, a daemon, and a local API inside its own
repository. That is why this is a separate repository, and why the app's
long-running parts (sessions, file watching) live here in the main process
instead of in a `timber serve` mode.

### The worktree list

The sidebar shows exactly the worktrees Timber lists, in Timber's order
(primary first, then by registered path).

- **Asking.** For each repository the main process runs `timber ls --json`
  with the repository's folder as the working directory
  (`src/bun/timber-ls.ts`), using the Timber found on start. Only standard
  output is read. The run is stopped after 10 seconds.
- **Accepting.** `src/shared/timber-ls.ts` reads the record, and is pure. A
  list is used only as a whole: the output must be one JSON record for `ls`
  with `schemaVersion` 1, the exit code in the record must be the exit code
  the process really had, and every worktree record must be readable.
  Anything else is a failure with a message, never a shorter list. Fields the
  app does not use, or that a later Timber adds within version 1, are ignored.
- **Mapping.** Each `WorktreeRecord` becomes a `Worktree` in
  `src/shared/model.ts`: branch, detached, primary, locked, prunable, whether
  the folder exists, the changes, which are either known with their
  modified and untracked paths or unknown with Timber's reason, and the
  saved base (below). Ignored files are left out.
- **Saved base.** The record's `base` field becomes `Worktree.base`, a
  `SavedBase`: assigned with the canonical ref exactly as Timber saved it,
  a commit with its full lowercase hash (SHA-1 or SHA-256), unassigned, or
  invalid with Timber's reason (malformed, stale, or unreadable). A record
  without the field, as from a Timber before it, reads as null and the app
  shows no base at all. A field of any other shape, including a commit
  whose hash is abbreviated or not lowercase, refuses the list like any
  unreadable record. The app never infers a base from branches or history,
  and never checks that the saved ref or commit still exists: Timber reads
  it offline, so it is a saved choice. Its words come from
  `src/mainview/base-format.ts`, which is pure. A ref is named as people
  say it (`baseName` in `src/shared/base-name.ts`, the rule Timber's own
  output follows): `refs/remotes/origin/main` as `origin/main`, and
  `refs/heads/main` as `main`. A local branch keeps its full ref when its
  name could be misread: it starts with one of the repository's remotes and
  a slash (`refs/heads/origin/main`), starts with `refs/`, or looks like an
  abbreviated or full commit hash. A remote-tracking ref whose remote is
  not configured keeps its full ref too. The remotes are
  `Repository.remotes`, the names `git remote` gives, read with the
  repository in the same `Promise.all` as the other Git reads and passed on
  to the fallback base read, so `git remote` runs once a read. Absent when
  Git could not say, and then any local name with a slash keeps its full
  ref. A failed read keeps the last good list's remotes with its worktrees
  (`keepLastGood`). The Changes view's base name (`BaseComparison.name`)
  follows the same rule, with the remotes the main process reads from the
  worktree. A commit is worded by the first seven characters of its hash,
  `a1b2c3d`, and the sentences call it a commit. The row's tooltip is its
  path followed by "(Base origin/main)", "(Base main)", "(Base a1b2c3d)",
  "(No saved base)", or "(Base unknown)". The workspace header shows the same words after the
  changes, with the whole sentence as a tooltip, and "Base unknown" in the
  error color.
- **Saved issue link.** The record's `issue` field becomes `Worktree.issue`,
  an `IssueLink`: linked with the tracker (`github`, `jira`, `linear`), the
  key as saved, and the `https` address; none; or invalid with Timber's
  reason. It is read as strictly as `base` (`readIssue` in
  `src/shared/timber-ls.ts`): a record without the field, as from Timber
  0.1.2, reads as null and no issue shows; any other shape, an unknown
  tracker, or an address that is not `https` refuses the list. So a tracker
  Timber adds later makes an older app refuse the list rather than guess.
  Timber reads the link offline; its title and status come from
  [linked issues](#linked-issues).
- **Identity.** A worktree's `id` is the common Git directory plus its
  canonical path, and the selection holds that, not a path or a branch.
  Timber gives a canonical path only for a folder it verified. For a missing
  or replaced folder the registered path stands in and is marked as such, so
  it never shares an identity with a verified folder. The registered `path`
  is kept verbatim as the exact selector for later Timber commands.
- **Upstream state.** Version 1 does not report ahead, behind, upstream gone,
  or local only. One read-only `git for-each-ref` per repository, run against
  the common Git directory from the record, gives it for every branch
  (`readBranchSync` in `src/bun/git-engine.ts`). For a listed worktree on a
  branch with no upstream, a read-only
  `git rev-list --count <head> --not --remotes --` counts the commits no
  remote branch has (`readUnpushedCount`, through `countUnpushed` in
  `src/bun/repository-reader.ts`, once per commit and four at a time), as
  `unpushed` on the `unpublished` state. A detached HEAD has none.
  A branch Git did not answer about has none either, and its row says "sync
  unknown" instead of looking up to date, and so does the workspace header.
  The counts are as of the last fetch, because the app does not fetch yet.
- **Fallback base.** Whether the primary checkout's Rebase is offered as
  Pull (`pullsInsteadOfRebase` in `src/shared/fallback-base.ts`) needs what
  a worktree with no saved base is rebased onto, which Timber does not
  report. `Repository.fallbackBase` holds it as far as it can be told
  offline (`readFallbackBase` in `src/bun/repository-reader.ts`), and only
  for a primary checkout on a branch with no saved base that tracks the
  remote branch of its own name; otherwise it is null and nothing more
  runs. Git gives the remotes (`git remote`) and their cached default
  branches (`git for-each-ref --format=%(refname)%00%(symref)
  refs/remotes/**/HEAD`), read-only. When one of Timber's
  settings files exists, Timber's effective `base_branch` and `remote` are
  read with `timber __app-config read --scope repository`
  (`src/bun/configured-base.ts`), kept per repository until either
  settings file or the Timber executable changes, because the read opens
  Timber's credential stores; a failed read is not kept. As Timber does,
  a `base_branch` that starts with a remote's name (`origin/main`,
  `refs/remotes/origin/main`) is on that remote; otherwise the remote is
  the configured one, else the only one. The fallback is then
  `refs/remotes/<remote>/<base_branch>`, or with no `base_branch` the
  remote's cached default. It is null when the settings cannot be read,
  when the setup is unknown, when the configured remote does not exist or
  no single remote is chosen, when a `base_branch` is not a plain branch
  name, and when the remote has no cached default to fall back on. The
  read runs while the repository is read, so the first list read of such
  a repository waits for it (at most 10 seconds); later ones use the kept
  answer. Timber asks the remote for its
  live default first; the app uses the cached one and never reaches the
  network for this. It only chooses which action is shown; Timber keeps
  every rule about a rebase and Git every check of a pull.
- **Base counts.** Timber does not report how far a worktree is from its
  saved base either. For each listed worktree whose saved base Git can
  compare with (`savedBaseRef`: a canonical ref under `refs/` or a full
  commit hash) and whose head is a full commit hash, one read-only `git
  rev-list --left-right --count <base>...<head> --` in the common Git
  directory gives the commits behind (the base's side) and ahead (the
  head's side) (`readBaseCounts` in `src/bun/git-engine.ts`). Worktrees with
  the same base and head are counted once, at most four at a time
  (`BASE_COUNTS_AT_ONCE`), alongside the upstream read.
  `Worktree.baseCounts` is null when there is nothing to count, and
  "unreadable" when Git could not count, as when the base branch was
  deleted, which the interface never shows as level. A missing folder has
  no counts, because Timber cannot verify its base. The repository watcher
  hears commits and fetches under `refs`, so the counts are read again then.
- **Files in conflict.** Timber lists every file in conflict as modified
  and does not say which are (issue 839). For each listed worktree whose
  folder is there with a modified file, one read-only `git ls-files -u -z`
  in the worktree reads the index for files in conflict; only when it lists
  one does `git rev-parse --git-path` name the files Git keeps for a merge,
  rebase, cherry-pick, or revert in progress there (`OPERATION_MARKERS`),
  which are looked for on disk (`readConflicts` in `src/bun/git-engine.ts`).
  At most four worktrees are read at a time (`BASE_COUNTS_AT_ONCE`), at the
  same time as the base counts, four at a time of their own, and the
  upstream read. `Worktree.conflicts` is absent when no file
  is in conflict and when Git could not say, so it never makes a flag of
  its own for not knowing. The repository watcher hears the index, so the
  row's "merge conflicts" flag goes on the next read after the last file is
  marked resolved or the operation is aborted. The mock engine works it out
  from its pretend files in conflict and its operation; a worktree it is
  given with `conflicts` starts with that many files in conflict.
- **Row markers.** `describeRowMarkers` in `src/mainview/format.ts` is pure
  and turns one worktree into the markers its row shows, each with a kind, a
  short text, and a sentence in plain words. `WorktreeRow` only draws them.
  Beside the branch: a down arrow and an up arrow with counts (for a branch
  never published, the commits no remote has), "local only",
  "upstream gone", or "sync unknown". Below it: how far the worktree is
  from its saved base, such as "4 ahead, 1 behind base", "detached HEAD", "folder
  missing" or "status unknown", "locked", "prunable", and "base unknown" for
  saved base metadata Timber cannot use. Timber calls the base stale
  whenever it could not verify the worktree, so a row that already says
  "folder missing" or "status unknown" is not marked again for that. At the end: the
  counts, such as `3M` and `1U`. A clean worktree that is level with its
  upstream has no markers, and a status or upstream state that could not be
  read always has one, so an empty row never means "not known".
- **What the counts count.** They are the lengths of Timber's `modified` and
  `untracked` lists. `M` is one for each entry `git status` shows for a
  tracked file, staged or not: modified, added, deleted, renamed (once, under
  the new name), or in conflict. `U` counts untracked files one by one, as
  `git status --untracked-files=all` does, so a new folder with two files is
  `2U` where plain `git status` shows one line. Ignored files are left out.
- **Tooltips.** Each marker carries its sentence as a tooltip. A row is one
  button, so a marker cannot take focus or a role of its own. The markers are
  hidden from assistive technology, and the button is described
  (`aria-describedby`) by all of their sentences in a row. Its name stays the
  branch and the kind of checkout.
- **Failures.** A repository that Git can read but Timber could not list
  comes back with `failure` set to the diagnostic and no worktrees. The store
  keeps the worktrees it listed last, and the sidebar shows the diagnostic
  under the repository's header with the command that failed. The next read
  that works clears it. Whether a saved folder is a repository at all is
  still Git's answer, so a missing folder is unavailable, not a failure.

### Commands that report through a result file

New, open, done, rebase, saving a worktree's base (`base`), opening a pull
request (`pr`), saving Timber's settings (`config`), restoring a backup
(`backup-restore`), and deleting one (`backup-delete`) say how they ended in
a result file, not on standard output. One helper runs all of them, so no
dialog reads a result its own way: `runTimberWithResultFile` in `src/bun/timber-run.ts`. Creating and
opening worktrees use it (see [below](#creating-and-opening-worktrees)), and
so do the Done dialog (see [removing a worktree](#removing-a-worktree)),
the Rebase dialog (see [rebasing a worktree](#rebasing-a-worktree)), and
the Set base dialog (see [setting the base](#setting-the-base)).

- **The file.** Each run gets a fresh file name in a new folder that only
  this user can open, made in the system's temporary folder. Timber creates
  the file itself and refuses one that exists, so a retry never reuses a
  name. A temporary folder that turns out to lie inside the folder the
  command runs in is refused before anything runs.
- **Running.** Timber runs as an executable plus an argument array, with
  standard input closed and no time limit, because setup scripts take as long
  as they take. The file is read only after the process has ended, and the
  folder is removed whatever happened.
- **Accepting.** `src/shared/timber-result.ts` reads the file, and is pure.
  A result counts only when the file holds one `schemaVersion` 1 record for
  the command that ran, its exit code is the one the process really had, and
  outcome and exit code go together. A missing, empty, or malformed file is a
  failure even when the process exited with 0 and printed something that
  looks like success.
- **Outcomes.** Succeeded and cancelled always come from a checked record. A
  failure carries Timber's diagnostic and the record when there is one, so a
  dialog can tell "created, then stopped" (`materialized`) from "nothing
  happened". With no usable record, what the command did is unknown: the
  message says so, and the caller reads the list again and never retries by
  itself.
- **Output.** Standard output and standard error are kept together in the
  order they arrive, but only the last 64 KiB, with terminal escape sequences
  removed (`src/shared/captured-output.ts`). It is never parsed. It is also
  private, because setup scripts can print anything: it goes to the person in
  the failure's details area and is never written to a log. Callers of the
  helper must not log it either.
- **The command shown.** `describeTimberCommand` words a command for the
  person, with `<temporary file>` where the result file goes, since its real
  name does not exist before the run. That text is for reading only.
- **An input file.** `timber __ide-done apply` and `timber __app-config
  apply` also read a file. The helper writes the bytes it is given,
  unchanged, to a new file beside the result file, in the same private
  folder, readable by this user only (mode 0600), and removes it with the
  folder. It is shown as `<approved preview>` or `<settings draft>`.

### Removing a worktree

Done runs Timber's native cleanup approval: a preview that changes nothing,
then a removal that is tied to that one preview. The app never works out by
itself what is safe to delete. It shows what the preview says, and Timber
decides, both when it previews and again when it removes.

- **Entry.** Done in the workspace header's More menu opens the dialog for
  the selected worktree (`workspaceMenuChoice` in
  `src/mainview/workspace-actions-format.ts`), and Done in a sidebar row's menu (right-click,
  Shift+F10, or the context menu key) opens it for that row's worktree,
  without selecting it (`worktreeMenuChoice` in
  `src/mainview/worktree-menu-format.ts`). For the primary checkout, and
  while Timber removes the worktree, both are disabled with the reason. Timber refuses the primary checkout anyway, and the main
  process does not rely on the interface's check.
- **Preview.** Opening the dialog runs
  `timber __ide-done preview [--keep-branch] [--keep-ignored] [--delete-review | --keep-review] [--base=<ref>] -- <registered path>`
  in the primary checkout (`src/bun/done.ts`). It runs no script and removes
  nothing, and it is stopped after 30 seconds. Standard output is the
  preview, read by the pure `readDonePreview` in `src/shared/timber-done.ts`:
  one version 1 record with a snapshot, `expiresAt`, the repository, the
  worktree with its modified, untracked, and ignored files, and the options
  as Timber understood them, with `review`, the review on the review remote
  the removal may delete and when (`always` or `merged-author`), or null.
  Timber prints `deleteReview` and `keepReview` only when given, and the
  approval file hands each back the same way. A refusal exits with 1 and says why on standard
  error, and that line is shown as it is. A preview for another path or other
  options than were asked for is not used.
- **The branch's review** (issue 688). Timber 0.5.0 deletes a branch's
  review, with every reviewer's decisions, for everyone, only for the pull
  request's author by default, and with `--delete-review` for anyone.
  `DoneOptions.review` is `keep` (`--keep-review`, the default, and the only
  value Clean up merged uses), `delete`, or `default` (no flag). Only
  `doneReviewOption` in `src/shared/timber-done.ts` gives anything but
  `keep`, and only `doneReviewStart` in
  `src/mainview/components/done-dialog-parts.ts` calls it with a switch: for
  a worktree whose `__app-pr` entry says `viewerIsAuthor: true`, read once
  as the dialog opens, starting as the `reviewDelete` preference says
  (`src/shared/review-delete-setting.ts`). The main process does not check
  authorship again before a preview: that would cost a pull request read per
  preview, and the options come from the window, which the app trusts as
  it trusts its other requests. The done record's `reviewCleanup` is read
  by `readDoneReviewOutcome` into `DoneApplyResult.review`; the store adds
  it to the toast after a removal (`withReviewOutcome` in
  `src/mainview/done-format.ts`), or names the review first in the failure
  when the remote refused the deletion, which Timber reports after the
  worktree and branch are gone.
- **Which worktrees.** Both commands act only on a repository in the app's
  list (`RepositoryList.find`) and on a path that `timber ls --json` lists
  for it at that moment. That registered path, verbatim, goes after `--`.
  Neither runs while Timber is not ready.
- **What is shown.** The exact folder and branch, every modified and
  untracked file, the count of ignored paths and how far removal reaches for them,
  whether the local branch is deleted or kept, that nothing on a remote is
  touched, and both commands, in full under a "Timber command" label. That
  the preview expired is said once it has; until then its time is not shown.
  The preview says
  nothing about commits, and the removal deletes a branch whose commits are
  nowhere else. So the dialog adds one sentence from what the list already
  shows: never published, upstream deleted, or commits to push.
- **Three wordings** (`describeDoneHeading` in src/mainview/done-format.ts).
  Modified or untracked files make it "Delete anyway?" with Keep. Without
  them, such commits name the branch and why in the title, with Cancel, from
  the same rule as the sentence. Otherwise it is a plain confirmation. This
  only chooses the words. In all, focus starts on the button that keeps the
  worktree, Enter in a field never removes, and the one Remove button is the
  only thing that does.
- **Options.** "Keep the local branch" (`--keep-branch`), "Stop if there
  are ignored files (don't delete them)" (`--keep-ignored`), and base are the
  preview's flags. Changing one takes the preview off the screen at once and asks for a
  new one. Every question takes a ticket, so an older answer never replaces a
  newer one (`src/mainview/store/done-session.ts`). Remove is possible only
  for a preview that is on screen, is for the options on screen, and has not
  expired.
- **Where the approval is kept.** In the main process. The interface gets the
  parsed preview and a name for it. On Remove it sends the name back, and the
  main process writes the version, snapshot, expiry, repository and worktree
  identity, and options from Timber's preview to the private approval file.
  File lists can exceed Timber's 1 MiB approval-file limit and are used only
  for the preview. The interface cannot alter the approval, and each name is
  used up by one call. At most 64 approvals are kept (`HELD_PREVIEWS` in
  `src/bun/done.ts`), the oldest going first: twice what one run of [Clean
  up merged](#cleaning-up-merged-worktrees) holds, so Done dialogs opened
  while it runs do not push its approvals out.
- **Remove.** `timber __ide-done apply --approval-file <approved preview>
  --result-file <temporary file> -- <same path>` through the helper above,
  with no time limit, because scripts that run before deletion take as long
  as they take. Timber refuses when the worktree no longer matches the
  snapshot, and when the preview is older than ten minutes. The dialog does
  not let an expired preview be submitted, and the main process refuses one
  before running anything.
- **After every outcome** the store reads the repository again before it
  answers (`applyDone` in `src/mainview/store/store.ts`), also after a
  failure and after an engine that could not answer, because the folder can
  be gone while the branch remains. Nothing is ever tried again by itself.
  After a failure the dialog shows Timber's diagnostic and a new preview,
  which needs a new press of Remove. When the worktree is no longer in the
  list, as after a partial failure, the dialog says so and offers only Close.
  The same holds when a worktree leaves the list for any other reason while
  its dialog is open.
- **In the background.** Once Remove is pressed, the store owns the removal
  (`removeWorktree` in `src/mainview/store/store.ts`) and closes the Done
  dialog as it starts, so nothing covers the window while Timber works. Each
  removal is a record in `removals` (`src/mainview/store/state.ts`), named by
  the repository and the worktree's registered path, because the worktree's
  identity can change while its folder is deleted. While it runs, the row says
  "removing", and Done, Rebase, Open in editor, and new sessions are off for
  that worktree. The store refuses them as well: Done and Rebase by not
  opening their dialogs, the others by running nothing. Closing the dialog
  would leave the keyboard nowhere, because Done in the More menu is
  disabled, or gone once the removal worked, so it goes to the first worktree row of the
  repository's group, or to the group's header while it is collapsed
  (`focusFirstWorktree` in `src/mainview/sidebar-focus.ts`). A second removal of the
  same worktree runs nothing. Other worktrees, sessions, and dialogs keep
  working, and removals of different worktrees run at the same time. Two real
  `timber __ide-done apply` runs in one repository at once have not been
  tested against Git's own locks; a clash would show as a normal failure.
- **How it ends.** A removal that worked leaves a toast, and closes the Done
  dialog of that worktree if one is open again, never another dialog. A
  failure stays as a record until the person closes the Done dialog that
  shows it: the row says "removal failed" with Details, which opens the Done
  dialog with Timber's diagnostic and output. Details, with the row's other
  controls, shows on a line of its own under the row without pointing at it,
  so it covers nothing at any sidebar width. When the row does not show,
  because the worktree left the list (as after a partial failure), the group
  is collapsed, or the filter hides it, the failure shows in its repository's
  group with Details and Dismiss, and a removal that runs shows there as
  "Removing" and the worktree's name. Unless the
  Done dialog of that worktree is open, a toast points at the failure as
  well, with its own mark. A failure goes when its repository leaves the
  list. One whose worktree leaves the list is kept as gone, and a gone one
  goes when a worktree is listed at its path again. The
  records live in the window only: reloading the window forgets them, while
  Timber goes on in the main process.
- **Live sessions.** When a terminal runs in the worktree, the dialog says
  that removing the worktree ends it (`LiveSessionsWarning` in
  `src/mainview/components/DoneDialog.tsx`). Once Timber says the worktree is
  removed, the store closes that terminal (`applyDone` in
  `src/mainview/store/store.ts`). A failed removal leaves it running.

### Cleaning up merged worktrees

Clean up merged removes every linked worktree of one repository whose pull
request merged, with the same preview and approval as Done, one worktree at
a time. It adds no Engine capability: it is `previewDone` and `applyDone`
once per worktree. It always passes `--keep-review`
(`DEFAULT_DONE_OPTIONS`): one confirmation covers many rows, so deleting a
review is left to Done and Settings, Repository, Reviews.

- **Entry.** The repository header's menu (right-click, Shift+F10, or the
  context menu key; `cleanUpMenuItems` in
  `src/mainview/worktree-menu-format.ts`) and one command palette entry per
  repository. Both are disabled with the reason unless at least one linked
  worktree has a merged pull request (`cleanUpUnavailableReason` in
  `src/mainview/clean-up-format.ts`). There is no version for every
  repository at once, but there is one per group (below). While it
  is available, the header also shows a button before Fetch now, with the
  number of merged worktrees that no removal has taken yet
  (`describeCleanUpButton`). The button is gone once that number is zero.
- **Candidates.** `mergedCandidates`: linked worktrees on a branch whose pull
  request, as `timber __app-pr` last answered, is merged and is for the
  branch the worktree has now. The primary checkout never is one. A run
  previews at most 32 (`CLEAN_UP_LIMIT`); the rest are listed as skipped.
- **Preview.** Opening the dialog asks Timber for every candidate's preview
  with the default options, so ignored files are discarded, as Done does by
  default (`src/mainview/store/clean-up-session.ts`). Previews only read and
  each is its own process with a 30 second limit, so four run at a time
  (`CLEAN_UP_PREVIEWS_AT_ONCE`). Every answer is sorted by `skipReason`:
  modified or untracked files, a branch never published, commits still to
  push, an upstream state Git could not read, or files Timber could not
  read make a row Skipped, as does a removal that runs or waits.
  (`skipReason` reads `lossOf`, which tells a "loss", files or commits that
  would go, from an "unknown", a state in which that cannot be said.)
  So does a preview for another commit than the list has: what the list
  says about commits would then be out of date, and Timber's removal never
  asks about them.
  Ignored files never do, and the dialog neither lists nor counts them. A
  failed preview is Skipped with Timber's diagnostic. Each Skipped row opens
  the single Done dialog for its worktree.
- **Running sessions do not skip a row.** Most merged worktrees still have
  the agent or shell that built them open. A Ready row whose worktree has
  running sessions says how many removing it ends, in a per-row form of the
  Done dialog's warning (`describeReadySessions`), and the dialog says above
  Remove how many end in total over the ticked Ready rows
  (`describeCleanUpSessionsTotal`). An unticked row keeps its own line,
  which helps decide whether to tick it, but is left out of the total. The
  counts are read from the app's state as it renders, so a session started
  while the dialog is open is counted. Each count looks the worktree up by
  path in the list as it is now, as closing its sessions does. Sessions of
  Skipped or unticked worktrees are not counted, since Remove leaves them.
  Once a worktree is queued, no new session starts in it, so the count at
  Remove is the most it ends. A session may commit
  after the preview, or while the worktree waits its turn: Timber then
  refuses the apply, since the worktree no longer matches the snapshot, and
  the row keeps a failure record with Details and its sessions.
- **A deleted upstream is Ready.** That is the usual state after a pull
  request merged and its branch was deleted on GitHub. Timber's apply then
  discards local commits without asking, as `timber done` does, and does not
  check that they are integrated. So the Ready row says, in the Done
  dialog's words, that commits only on the branch are deleted with it.
- **Choosing.** Each Ready row has a box, ticked by default, and Select all
  and Select none sit beside the Ready title (issue 532). The session keeps
  the paths of the unticked rows (`unticked` in its state, `tick` and
  `tickAll`; `tickedRows` lists the rest), so a choice survives Preview
  again, and a row that turns Ready later starts ticked. Select none
  unticks the rows still loading too, so after it nothing arrives ticked;
  Select all forgets every untick. Neither button is ever disabled, so the
  keyboard stays on it. Remove reads "Remove 1 worktree" or "Remove 3 worktrees" for the ticked count
  (`describeCleanUpSubmit`) and is off at none. An unticked row's preview is
  never approved and simply expires.
- **What is shown.** Every preview command, and one `apply` command per
  ticked Ready row, before Remove, in a footer that scrolls once it is
  long. A preview that expires takes its row out of Ready at once, and
  Remove checks the time again. The dialog says that a worktree whose turn comes more than ten
  minutes after the previews is not removed. When the repository leaves the
  list or its folder goes, the dialog closes.
- **Remove** checks every Ready row against the clock and the list again,
  and hands the ticked ones, each with its own preview's name, to the
  store (`cleanUpMerged` in `src/mainview/store/store.ts`) and closes the
  dialog. The store queues them all as `waiting` removals, which turns their
  actions off as a running removal does, and removes them one at a time
  through `removeWorktree`, so scripts that run before deletion never
  compete. A second run, in the same repository or any other, is queued
  the same way and starts once the one before it ended (`lastCleanUp`), so
  removals never run side by side across repositories either; a run that
  rejected never holds the next one back. Before each turn it looks the worktree up again: one that left
  the list is passed over. A running session never holds a turn back: each
  removal goes through `applyDone`, which closes the worktree's sessions
  (`closeTerminalsOf`) only once Timber reports it removed, so a worktree
  whose removal fails keeps its sessions. The repository is read again after
  every outcome.
- **Outcomes.** Each worktree ends as a Done removal does, without its own
  toast: removed, or a failure record with Details, including a refusal
  (such as a preview that expired while earlier ones ran, or a worktree that
  changed) and a partial failure. One failure never stops the others. One
  toast says how many were removed and how many did not finish. The records
  stay after the dialog closed, and the sidebar shows the list as it is.
- **For a group** (issue 690). A group header's menu has Clean up merged
  first (`groupCleanUpMenuItem` in `src/mainview/worktree-menu-format.ts`,
  passed to `groupMenuItems`), and the palette one entry per group that
  qualifies (`groupCleanUpEntries` in `src/mainview/palette.ts`, in the
  "app" section, named with `groupLabel`). Both read the group's
  repositories at any depth, in sidebar order, from the whole list
  (`itemsInGroup` in `src/shared/repository-groups.ts`), and a repository
  counts when `cleanUpUnavailableReason` is null for it
  (`cleanUpRepositories`). `groupCleanUpUnavailableReason` says why not:
  an empty group, every folder missing, pull requests not read, or nothing
  merged. The dialog request is `{ kind: "clean-up-merged-group", group }`;
  `CleanUpMergedGroupDialog` (`src/mainview/components/CleanUpMergedGroupDialog.tsx`)
  makes one `createCleanUpSession` per qualifying repository when it opens
  (`openGroupCleanUp`), and reuses the single dialog's parts
  (`CleanUpFrame`, the Ready and Skipped lists, and the foot). The sessions
  share the 32 previews a run may hold (`limit`, handed out in sidebar
  order; the rest are Skipped as over the limit) and the four previews at a
  time (`sharePreviews`, whose `clear` answers the waiting ones when the
  dialog closes). Remove calls each session's `remove`, then
  `cleanUpMerged` once per repository in sidebar order; the store's single
  chain runs them one after the other. A section whose repository leaves
  the list or loses its folder is dropped for good (`sectionsNow`), its
  session stopped and its waiting previews answered without asking
  (`drop`), and the dialog closes once none is left, or at once for a group not known
  or with nothing to clean up.

### Picked worktrees

Snooze, Wake, and Done for several rows of one repository (issue 849). The
words and rules are pure, in `src/mainview/sidebar-picks.ts`.

- **The picks are the sidebar's.** `Sidebar` keeps them with `useState`, as
  it keeps the filter, since only it knows which rows are drawn: a store
  field could act on a row the filter or a folded list hides. `Picks` holds
  the repository, the picked paths, and the anchor a Shift-click ranges
  from. `RepositorySection` works out the drawn order (`drawnOrder`, from
  `ShownAgentRows.drawn` and the arenas' attempts) and the picked rows among
  it (`pickedInOrder`), so nothing prunes the picks: a row that left the
  list or the view simply stops counting. An effect clears them whenever
  another worktree is shown; Escape on the sidebar and a plain click on a
  row clear them too. Menus stop their keys, so Escape in one only closes it.
- **The row.** `WorktreeRow` takes `picked`, `onPick`, `onDeleteKey`, and
  `pickedMenu`, which takes the place of its own menu while it is one of
  several picked. A modified click picks and focuses the row's button, so
  the keyboard is on the sidebar for Escape and Delete. Opening the picked
  menu asks `checkSleepable` for every picked row's running sessions.
- **Done.** The dialog request is `{ kind: "picked-worktrees", action,
  repository, paths }`. `PickedWorktreesDialog` makes one
  `createCleanUpSession` with `keepsLoss`, so a worktree whose `lossOf` is
  a known loss is Ready with that loss on its row instead of Skipped, while
  an unknown is still Skipped. The agent worktrees nested under the picked
  rows (`pickedCandidates`, from `nestedRowsOf`) are candidates too, but
  start unticked (`unticked`), and the dialog's box ticks or unticks them
  all with `tickMany`, whether their previews have arrived or not. The
  primary checkout is never a candidate. Remove hands the ticked rows to
  `cleanUpMerged` with `picked`, which runs on the same chain as Clean up
  merged, and whose toast names each worktree not removed
  (`describePickedEnded`).
- **Snooze and Wake** run no Timber command. `sleepPicked` in the store
  snoozes or wakes each worktree in turn; `snoozeWorktree` answers the
  first reason a session was kept awake, and in a run of several keeps it
  for the menu instead of the pane, since the toast at the end names it.
- **No new `Engine` request.** Previews, removals, and sleeping sessions
  already were. No setting either: whether nested agent worktrees are
  included is chosen in each confirm.

### Creating and opening worktrees

`timber new` and `timber open` are the `newWorktree` and `openWorktree`
capabilities of the `Engine` contract.

- **One source for the command.** `src/shared/worktree-commands.ts` builds the
  arguments from a request, and is pure. The interface words the command in a
  dialog's footer from that function, and the main process runs Timber from
  the same function with the real result file, so the command shown is the
  command that runs.
- **The arguments.** Options first, then `--`, then what the person typed as
  one argument: `new [--base <ref>] [--workflow <name>] [--branch <name>]
  [-c] [--assign] --no-setup --result-file <path> --no-editor
  --no-agent -- <name>` and `open [--issue <selector>] [--base <ref>]
  [--workflow <name>] --no-setup --result-file <path> --no-editor --no-agent
  -- <selector>`. Text that starts with a dash is therefore never read as an
  option. Both launch flags are always passed, so an editor or an agent
  configured in Timber does not start. `--branch`, `-c`, and `--assign`
  come only from Start work on the issues board, beside an issue selector
  (see [Issues board](#issues-board)). The app never passes `--reassign`.
- **Setup never holds the window.** `--no-setup` makes Timber answer as soon
  as the worktree exists, so the dialog never waits for setup scripts, however
  long they take. When Timber skipped configured scripts, its record says
  `setupSkipped: true` (`setupSkipped` in `WorktreeCommandResult`), also when
  only the picked workflow has scripts, and the app runs them itself in a
  "Setup" session in the worktree: `timber open --setup [--workflow <name>]
  --no-editor --no-agent -- <exact path>` (`worktreeSetupArguments`,
  `timberWorktreeSetup` in `OpenTerminalRequest`). Timber does not remember a
  worktree's workflow, so the session passes the one the dialog ran with
  again; without it, only the ordinary scripts would run. The main process
  accepts only a workflow name there, as for `new` and `open`. The session
  shows what the scripts print as they run, and how they ended. Without
  configured scripts no session starts. Timber still runs the scripts, so its
  rules for them stay Timber's.
- **Running.** `src/bun/worktree-commands.ts` runs the command in the
  repository's primary checkout. It refuses a request whose parts are not
  the text and flags the command is built from, refuses a path that is not a
  repository in the app's list, runs nothing while Timber is not ready, runs the
  commands of one repository one after another, and never logs what a
  command printed or what it answered. It checks nothing about a name, a
  base, or a folder: those rules are Timber's. A workflow must have the form
  of a workflow name, so it can never read as an option; whether one by that
  name exists is Timber's to say. `branch` must be text that is not empty
  and does not start with a dash, since it is an option's value before `--`,
  `assign` only `assign` (a request for `reassign` is refused and runs
  nothing), and `allowClosed` true, and any
  of them only with a name `isIssueLinkSelector` accepts; Timber judges the
  branch name.
- **The answer.** A `WorktreeCommandResult` (`src/shared/model.ts`).
  Succeeded needs a checked record with exit code 0 that names a worktree.
  A failure says whether the worktree was created all the same
  (`materialized` in Timber's record) and which worktree Timber reported, by
  the same identity the list uses and with the exact path for a later
  command.
- **Afterwards.** The store's `newWorktree` and `openWorktree` ask the engine
  once, read that repository again after every outcome, including a request
  that threw, and select the reported worktree when the list has it, by its
  identity or else by its registered path in that repository. Nothing is
  retried, but for one case in the main process: `timber open --base` on a
  Timber without `open --base`, such as 0.5.0, which Commander refuses
  before anything is done (`isOpenBaseUnknown`), runs once more, in the same
  turn, without `--base`. The answer then has `baseLeftOut`, and the toast
  or the failure says the base was not saved and how to save one.
  Sessions start afterwards through `startSessionsIn`, never from
  these two.

The New worktree dialog (`src/mainview/components/NewWorktreeDialog.tsx`)
opens from the "+" on a repository's header and names that repository in its
title. It is a frame around modes (`components/worktree-modes`): each mode
brings its fields, the exact command it is about to run, and what running it
means, and the frame draws the selected one in one `OperationDialog`. The
switch between modes sits beside the title. Switching puts a failure away,
keeps what was typed in each mode, and is not possible while a command runs.
Each mode lists every label its submit button can show (`submitLabels`), and
the frame reserves room for all of them across modes, so the button keeps one
width; the frame also keeps one height (`.dialog.steady` in
`components/OperationDialog.css`), so the footer buttons never move between
modes and steps.

"New branch" is the first mode, with a name and an optional start point.

- **The Tracker field.** Under Name, for picking which issue tracker a bare
  issue number or key is read with, for this one creation. The mode's model
  reads `readIssueTrackers` once when the dialog opens (only the latest read
  counts), and the field shows only with two or more trackers set up, Default
  first and picked. Default passes the name unchanged, so Timber's
  `default_tracker` applies; it is labelled with that tracker, or plain
  "Default" when Timber reads bare issues with none. A pick goes through
  `issueSelector` (`src/shared/issue-trackers.ts`) inside
  `newWorktreeRequest`, so the footer and the run pass the same name: a name
  that Timber reads as an issue of that tracker (a positive whole number for
  GitHub, a whole key such as `ENG-42` for Jira and Linear, in any case)
  gets the prefix, and anything else, including a name with a prefix
  already, passes unchanged, so a prefix never turns a name into a selector
  Timber refuses. A key keeps the case it was typed in (`eng-42` becomes
  `jira:eng-42`), since Timber 0.1.4 reads keys in any case and uppercases
  them. So with Jira or Linear picked, a key-shaped branch name such as
  `fix-2` is read as a key too; Default or `feature/fix-2` keeps it a branch.
  A pick the field no longer offers is Default. No setting is saved.
  Start work on the issues board does not prefill this dialog: it has its
  own (below), and names the issue with `issueLinkSelector`, never
  `issueSelector`, which would pass a bare key to Timber's default tracker.
  (`worktree-modes/tracker-choice.tsx`.)

- A failure before anything was created keeps the form open with Timber's
  diagnostic, for example for a name or a base that is ambiguous.
- When the worktree was made, the dialog closes and setup follows in its
  session, as above. A script that fails shows there, in the worktree, and
  the worktree stays.
- A failure after the worktree was created but before setup, such as a base
  Timber could not save, is reported as created, then stopped before setup.
  The worktree is in the list and selected, the form is replaced by that
  news, and the dialog offers "Run setup". That starts the setup session on
  the exact path Timber reported, whose command the footer shows first, and
  closes the dialog; it runs nothing in the dialog. The dialog does not
  suggest creating again.
- Left out of the agreed mock on purpose: the checkbox that starts an editor,
  which is a later ticket and would go against `--no-editor`, and a line
  predicting the branch and the folder, which only Timber can know.

"Existing branch" is the second mode: `timber open` for a branch, a ticket
key, or a worktree path. The Timber command always has `--no-setup`.

- **Setup runs only in a new worktree** (`setupOwed` in
  `src/shared/worktree-commands.ts`, which Check out PR uses too): one this
  run created, when Timber says it left setup scripts (`setupSkipped`), or
  one an earlier failed run of the same dialog created, whose setup never
  ran. A worktree that was already there counts as set up, whoever made
  it, also `timber new` in the person's own terminal, which runs the setup
  scripts itself, so opening it runs no setup again. Nothing is recorded
  for this: Timber's answer (`created`) is the only source, and the footer
  says the setup line applies only if the run creates the worktree
  (`SetupStart` `if-created`). There is no checkbox to run setup again.

- **The base.** A Base field, empty by default. Empty passes no `--base`,
  and Timber saves its default base when it creates the worktree; a typed
  base, without the spaces around it, is `--base <ref>`, the base Timber
  saves. Timber refuses `--base` for a worktree that is already there, with
  a message naming `timber base --set`; the app does not guess what the
  selector names. While the fields name a kept worktree, the field is
  hidden and no base is passed. Check out PR passes no base. Saving a base
  on open needs a Timber with `open --base` (Timber PR 300, after 0.5.0):
  0.5.0 saves none, so its rows are flagged "not from Timber" until a base
  is saved with Set up with Timber.
- **The selector.** Typed, or picked from the list under the field. The
  spaces around it are left off, as for the name in "New branch", and nothing
  else about it is changed or checked: Timber alone decides what it means,
  and its own guidance is shown when it knows no match or several.
- **Branches to pick from.** The `listBranches` capability. One read-only
  `git for-each-ref` over `refs/heads` and `refs/remotes` (`readBranches` in
  `src/bun/git-engine.ts`, parsed by `parseBranchList`) lists local branches
  by name and remote-tracking branches as `<remote>/<branch>`, the form
  Timber itself names in its guidance. Only symbolic refs such as
  `origin/HEAD` are left out. A remote-tracking branch is listed even when a
  local branch of the same name exists, which Timber refuses to open by the
  remote name; its message says so. The list is a help and never the only
  way in: when it cannot be read, the field is plain text. It is read when
  the dialog opens and again whenever the repository was read again.
- **A worktree that was already there** is selected, nothing is created, and
  the toast says it was opened.
- **A failure that still names a worktree** is reported as that, with the
  worktree selected in the list. The fields change to its exact path, so
  the next run the person starts cannot create anything. When the failed
  run created it, that next run finishes the creation and runs setup in its
  session; when it was already there, the next run only opens it.

"Arena (Beta)" is the third mode: `timber arena new` with the fields and
command the New arena dialog had (`worktree-modes/arena.tsx`, its state in
`arena-form.ts`). The palette's New arena opens the dialog on it
(`mode: "arena"`). It starts its own agents, so it sets `ownFollowUps`: the
footer shows the `timber __app-arena launch` the store asks next in place of
setup and the picked agent, worded by `arenaAgentsFollowUp` from
`AppState.agentStarts` (issue 781), and the frame draws no Agent field. Its run
reports no worktree, so the controller starts nothing; `store.newArena`
starts each attempt's agent in the background, and answers with
`agentsStart` so the mode's toast (`describeArenaCreated`) says whether
they start. The mode sets `elapsed`, so `OperationDialog` (`showElapsed`)
shows the time taken under its progress bar (`describeElapsed` in
`elapsed-format.ts`), outside the `role="status"` line so it is not read
out every second: `timber arena new` reports nothing until it ends. A create that stopped shows what Timber
reserved as the mode's `failureNote`. The presets are read only once the
mode is on screen, since each read runs Timber. When the Timber found has no
arenas for apps, the mode's `unavailable` reason disables its option on the
switch, and a request for it opens on New branch instead.

The New branch and Existing branch modes have a **Workflow** field among their own fields, for the
repository's [named workflows](#named-workflows): None first and by
default, then each workflow in Timber's order with its description. A pick
adds `--workflow <name>` to the command in the footer, so Timber runs that
workflow's `post_create` scripts after the ordinary ones.
(`worktree-modes/workflow-choice.tsx`.)

- **The list.** The dialog's controller reads `listWorkflows` once when the
  dialog opens, and again only after a run that failed, when a workflow may
  have left the settings. Each read runs Timber, so it is not read again
  whenever file watching reads the repository again. With no workflows
  there is no field. When the list cannot be read, the field is
  replaced by a short note with the reason, and creating without a
  workflow still works. A pick the list no longer has passes none, so the
  footer never shows a workflow the field does not.
- **Setup repeats it.** Timber does not remember the workflow a worktree
  was created with, so the Setup session that follows passes the workflow
  the dialog ran with (`--workflow <name>`), and "Run setup" after Timber
  stopped in a New branch run passes the workflow that run had, even when
  the list has changed since. Existing branch does the same while its
  fields name the kept worktree; the field then shows that workflow, marked
  "no longer listed" when the list has lost it.
- **A workflow that is gone.** Removed from the settings between listing and
  creating, it fails with Timber's diagnostic shown as it is ("Unknown
  workflow. ..."), and nothing is created.
- **Its agent** is the default of the Agent field, and the person can pick
  another (issue 769). Timber still runs with `--no-agent`, and the app
  starts the agent itself, as below. A workflow that sets a command
  (`agent = { command, args }`) defaults the field to an option named after
  it, "The <name> workflow's agent", which starts that command in place of
  the app's agents; one that turns the agent off (`agent = false`) defaults
  it to None; one that leaves the agent unset leaves the pick as it was.
  While a workflow decides, the field still lists every saved agent, the
  multiplexers, and None, and a pick there is that workflow's override,
  with the workflow's prompt in a Prompt field for a saved agent:
  kept per workflow name in the dialog controller (`overrides`), so another
  workflow shows its own default, and the shared pick is untouched. The
  workflow's setup scripts run whatever starts. A workflow the dialog cannot look up,
  such as a kept one the list has lost, leaves the field to the pick; the
  field and the footer say that the workflow's agent starts instead if it
  sets one.

**The default agent.** Wherever an agent starts that nobody picked or
named, it is the default agent (`defaultAgent` in
`src/shared/agent-lookup.ts`). In a repository that names one of the saved
agents (below), it is that agent, when its executable was found, whatever is
known of the others. In any other, it is the first saved agent, in Settings
order, whose executable was found. None when none was found, and none while any agent is not known yet (never
looked for, a look that failed, or a look from before its command changed),
so a missing agent is never started ahead of one that is there. A
repository's agent that was not found, cannot start, or is not saved under
that name is none too: no other agent takes its place.
`whyNoDefaultAgent` says which of none saved, none found, not known, or the
repository's agent missing (with its name) it is, and the messages that say why no agent started key off it;
the main process and the mock say the same with `noPromptAgent`. The one rule
serves the New worktree and Start work dialogs' Agent field, the `timber new`
handoff (as the fallback of a named workflow's own agent, issue 1106), a review sent to a new agent, and a prompt chop that names no
agent. The window looks for the agents again before the handoff, a new
review agent, or a prompt chop's new agent starts (`AppStore.locateAgents`),
and the Send review and Send prompt dialogs look again as they open, so the
text that names the default agent names the one that starts. The main
process applies the same rule itself for prompt chops, with
`TerminalSessions.locateAgent` (`locateAgent` in `src/bun/find-executable.ts`
on the PATH the app was started with), since it picks the agent there; the
mock engine applies it to its own look. An agent picked in a dialog, or
named by a chop, is never replaced: it starts found or not, and a missing
one fails in its pane. An arena's agents are as Timber says, and Generate's
agent is `generateWith`; neither uses the default agent.

**A repository's default agent.** Settings, Agents, "Per repository",
lists each repository with First found (naming the saved agent that starts
now, from `firstFoundLabel` in `agents-section-parts.ts`) or one of the
saved agents. The pick is the agent's name, saved as `agent` beside the
repository in the app's settings (`SavedRepository` in
`src/shared/settings.ts`, the rules in `src/shared/repository-agents.ts`),
never in the repository, and never in Timber's `[agent]` table. It is
written only once one is picked, so a file without picks stays as it was,
and one written before this reads as none picked.

- **Saving.** The picks go with the agents in one save
  (`Engine.savePreferences` and its `repositoryAgents`), so a rename and its
  picks are never half saved. The section holds each pick by its row, so a
  renamed row keeps it and a removed one clears it. A save of the agents
  that takes one away clears its picks, whoever asks. A name no agent is
  saved under saves nothing, and a repository that left the list meanwhile
  is skipped. Removing a repository drops its pick with its entry; moving it
  keeps it.
- **Reading.** `Engine.listRepositoryAgents` is read beside the repository
  list and shown in the same update. A read that fails keeps what was known;
  while none was ever read, the default agent is not known, none starts, and
  Settings, Agents saves nothing, as a rename could not take its picks along.
  A read asked for before a save answered is dropped.
- **A name edited by hand.** One that no saved agent has is kept, starts
  nothing, and shows in Settings as "(not saved)" until another is chosen.
  One that is not a name is dropped, and the repository kept.
- **Development override.** None are kept for its repositories: none are
  listed, a pick is refused, and a save of the agents leaves the saved picks
  as they are.

Both modes share an **Agent** field under their own fields: the agents from
Settings, Agents, in menu order, then None. The default agent is picked,
and the hint says when it is the repository's own;
with none found, the repository's own missing, or while the default agent is
not known yet, None is, and the hint says why, naming the missing agent. An agent not found is marked "(not
found)", one found but refused (a relative path, or a Windows batch file)
"(cannot start)", and either can still be picked, with a hint that it will
not start; started anyway, it fails in its pane as before. The dialog looks
for the agents again as it opens (`locateAgents` in its controller). Until
that look answers, the pick follows what the app knew, and may change once
when it does; then the dialog holds the pick it made as if the person had
made it, so a later look changes only the marks. An agent that says it is
signed out is marked "(signed out)", unless it was not found or cannot start,
with a hint when picked; that never changes the pick
([signed in or not](#signed-in-or-not)). A look that got no answer,
or an answer older than one already shown, holds nothing. With no saved agents it offers only None and
points to Settings. Timber still runs
with `--no-agent`. The app starts the picked agent itself
(`src/mainview/components/worktree-modes/agent-choice.ts`).

- **When it starts.** Only after a run worked and the worktree is one this
  dialog created: `timber new` that worked, `timber open` that Timber says
  created the worktree, or "Run setup" (or Existing branch run again on the
  kept path) in a worktree an earlier run of this dialog created. By
  default it starts beside the setup session at once and does not wait for
  setup: a script that is still installing does not stop the person from
  writing a prompt. When Timber's agent settings say `wait_for_setup = true`
  it waits for setup to succeed (see "Waiting for setup" below). A failed run starts nothing, and a
  worktree that was already there never gets an agent. A run in between
  that names no worktree, such as a refusal, does not forget that the
  dialog created it; an edit to the Existing branch fields does.
- **How it starts.** Each mode's `run` reports the worktree it created and
  the one to set up, and `runAndStart` hands them to the store's
  `startSessionsIn` without waiting. That asks for the setup session first,
  then for the agent once the setup session is there (one request at a time
  per worktree), and shows the agent's pane. The
  dialog's controller (`worktree-modes/dialog-controller.ts`) holds the
  selected mode and the pick, takes the agent as picked when the person
  submits, and runs the submission; the component only draws it, so the
  tests drive the same wiring. That
  selects the worktree, shows the Workspace tab, and calls `openTerminal`
  with the agent's name, so the main process takes the command from the
  saved Settings, never from the dialog, or, with a workflow picked, with
  `workflowAgent: { workflow, agent?, override? }`. `agent` is the picked
  agent's name, sent when the dialog left the field to the pick, or with
  `override: true` when the person picked it in place of what the workflow
  decides (`overridesWorkflow` in `src/shared/open-request.ts`): then the
  main process (`workflowOf`) does not read the workflow at all, and
  `workflowAgentOf` answers the picked agent, which starts from Settings as
  any saved agent does. With `prompt` beside `override`, the workflow's
  prompt as the dialog's Prompt field had it (`workflowPromptOf`, then the
  person's edit), `checkOpenRequest` makes it the session's prompt chop
  (`workflowPromptChopOf`): sent with Enter once the agent is ready, and
  refused beside another chop or a review, or as text `pasteProblem`
  refuses. A multiplexer is never named there: it starts as a
  plain `multiplexer` request, the workflow's setup still beside it.
  Otherwise the main process reads the workflow again from Timber, through the same read
  as `listWorkflows`, and starts what it reports now: a command starts as
  Timber reports it, even if it changed or was unset when picked; a
  workflow that turns the agent off starts nothing. Otherwise the picked
  agent named with it starts, as the field showed, even when the workflow
  is gone or cannot be read. The workflow's own agent, the field's default,
  names no picked agent, so then nothing starts, with the reason in the pane: it never falls back to an
  agent the person did not see. The session starts at 80 by 24 and
  the pane fits it once it shows. An agent that cannot start is shown in the
  worktree's pane as for the "+" menu, never as a failure of the dialog: the
  worktree stays, and the toast still says it was created. When the list
  does not have the worktree, for example because reading it again failed,
  there is no pane, so nothing starts and the toast says so.
- **The footer.** Under the Timber command, a note and a command on a line of
  their own for each session that follows ("Command that will start next"),
  never joined to the Timber command: setup first, with `<worktree>` for
  the path until Timber has made it, then the agent (`followUps`). A
  workflow's agent shows its command as Timber reports it; the session
  shows the executable as found on the PATH, as for any agent. Setup says
  "if Timber left setup scripts to run", and Existing branch says "if this
  creates a worktree", because only Timber knows.

### Finding Timber

Nothing that depends on Timber is offered until a usable one is found.

- **Which Timber.** The app ships a pinned Timber release inside it (see
  [the bundled Timber](#the-bundled-timber)) and runs it by default.
  Settings, Timber, Executable picks another: the timber on PATH, or one
  executable by its full path (the `timber` preference,
  `src/shared/timber-choice.ts`). `chooseTimber` in `src/bun/timber.ts`
  decides, in this order: the development override, a chosen file, the
  bundled Timber, then the timber on PATH. The bundled choice falls back to
  PATH only on a platform the app ships no Timber for, or in a development
  build that never fetched it. A chosen file is the only candidate: when it
  does not answer, that is reported, and nothing else is tried.
- On start the main process runs the chosen Timber with `--version`, as an
  executable plus an argument array, and logs the result with where it came
  from. Every Timber command then runs that executable.
- Saving another choice makes the main process look again at once and tell
  the window (`timberChanged`), with no restart.
- The app requires the newest Timber release (see
  [the newest Timber release is required](#the-newest-timber-release-is-required)),
  and never less than 0.5.0, the first release with the machine interface,
  `__app-config`, one-off workflows, `__app-pr` with each pull request's
  reviewers, Jira and Linear keys in any case, `new --branch` and
  `--assign`, which starting work on an issue runs, and `__app-reviewers`
  with Bitbucket account IDs for `pr --reviewer`, which the Reviewers field
  builds on, and `done --keep-review`, `review list` and `review delete`,
  which Done and Settings, Repository, Reviews pass and run (0.1.1
  had only the first; 0.1.2 had no `__app-pr`; 0.1.3 read only uppercase
  keys; 0.1.4 had no `--branch` or `--assign`; 0.2.0 had no
  `__app-reviewers` and refused `--reviewer` on Bitbucket; 0.4.0 had no
  `--keep-review`, so every Done would be refused). The
  number and the comparison live in `src/shared/timber-version.ts`. A
  pre-release sorts before its release.
- The `Engine` contract reports one of three states: ready (path and version),
  not found, or too old (found and required versions), each with the
  `source` the Timber came from: bundled, setting, path, or override. An
  executable that fails, or does not print a version, counts as not found.
  About and Settings, Timber, Executable show the version, the source, and
  the path.
- When Timber is not ready, the interface shows a full-window notice instead
  of the worktree list, with Retry and Choose Timber, which opens Settings,
  Timber, Executable. Settings is the one dialog that opens without a
  usable Timber, so a chosen Timber that stopped working never locks the
  person out. It gives install guidance for the timber on PATH,
  and for a bundled or chosen Timber points to reinstalling the app or to
  Settings instead. Retry looks again, so a Timber
  installed into a folder already on PATH is picked up without a restart. A
  change to PATH itself still needs a restart, because the app keeps the
  environment it was started with.
- For development, `TIMBER_APP_TIMBER_PATH` names the Timber executable to use.
  It takes precedence over the choice in Settings, and a broken value is
  reported instead of silently falling back.
- In `bun run dev:web`, add `?timber=not-found` or `?timber=too-old` to the
  address to see the notice, or `?timber=newer-release` to see the banner.

### The bundled Timber

- **One pin.** `timber-pin.json` holds the Timber version the app ships and
  the SHA-256 of each platform's binary and of Timber's `LICENSE` and
  `THIRD_PARTY_NOTICES.txt`, read by `src/shared/timber-pin.ts`. Nothing
  else names the version: CI and the release workflow test with the same
  pinned binary.
- **Fetched and checked at build time.** `bun run build` first runs
  `scripts/fetch-timber.ts`, before `electrobun prepare`, which already
  reads the config. It downloads the pinned files for this
  platform from the Timber release into
  `vendor/timber/v<version>/<platform>/` (ignored by Git), checks each
  against the pin, and stops the build when one does not match. Files that
  already match are kept. `electrobun.config.ts` copies that folder into the
  app as `Resources/app/timber`, beside the main process's `bun` folder,
  only when the pinned version's folder is there.
- **Platforms.** Timber publishes binaries for Linux x64, Windows x64, and
  macOS on x64 and arm64. Elsewhere, such as Linux on arm64, the app has no
  bundled Timber and uses the timber on PATH.
- **Development.** `bun run dev` and `bun run start` do not fetch it, so
  they use the timber on PATH unless `bun run fetch:timber` ran first.
- **Raising the version** is a reviewed change; the steps are in
  [releasing](releasing.md#raising-the-bundled-timber).

### The newest Timber release is required

A Timber older than the newest release may lack what the app uses, so the
app requires the newest release of a Timber the person installed: the one
on PATH or the one chosen in Settings (`src/bun/timber-release.ts`). The
bundled Timber is exempt: it is the release this version of the app was
tested with, so it needs only the built-in minimum and gets no banner. A
newer Timber reaches people who use it with the next app release.

- **Looking it up.** The main process sends a `HEAD` request to
  `https://github.com/Coding-M8s/timber/releases/latest` without following
  the redirect, and reads the version from the tag it points to. This needs
  no login and is not counted against GitHub's API limit. Nothing about the
  person or the machine is sent. Only a redirect to a release tag counts; a
  pre-release, an error, or no answer within five seconds is a failed check.
- **When.** On start, and every three hours while the app runs. The first
  look for Timber waits at most two seconds for the lookup on start, so a
  slow network never holds the window up.
- **Saved.** A lookup that worked is saved in `timber-release.json` beside
  the settings file, and stands in when a later lookup fails, for example
  offline. A lookup always replaces the saved release, even with an older
  one, so a withdrawn release cannot lock anyone out. With no release saved
  and no answer, the built-in minimum is required.
- **On start**, a Timber older than the newest release known gets the
  full-window notice, "Update Timber", with the update command.
- **While the app runs**, a release that comes out never takes Timber away
  mid-task. The main process looks for Timber again and tells the window
  (`timberChanged`), and the status stays ready with `newerRelease` set. The
  window shows a banner above the sidebar and the workspace with the update
  command and Check again. Terminals, agents, and Timber keep working until
  the next start.
- **The development override.** With `TIMBER_APP_TIMBER_PATH` set, only the
  built-in minimum is required and there is no banner, because a local build
  may carry any version number.
- **Another choice.** When another Timber is chosen, the newest release is
  required of it at once, even if the last one was usable.

## Saved repository list

The app keeps its own list of repositories, so it is the same after a restart.

- **Where.** One JSON file, `timber-app/settings.json`, in the per-user
  configuration directory: `$XDG_CONFIG_HOME` or `~/.config` on Linux,
  `~/Library/Application Support` on macOS, `%APPDATA%` on Windows
  (`src/bun/settings.ts`). The main process logs the path on start. Each entry
  holds the path of the primary checkout and the repository's common Git
  directory. Parsing and formatting are pure, in `src/shared/settings.ts`.
- **Saving.** The file is written whole to a temporary file beside it, flushed,
  and renamed into place, so a crash leaves the old file or the new one.
  Changes run one at a time, and memory changes only after a save worked.
- **A damaged file.** A file that is not valid settings never stops the app.
  It starts with an empty list, logs a warning, and first copies the file to
  `settings.json.damaged`, so the next save does not destroy it.
- **Adding.** "Add repository" opens the native folder picker in the main
  process (`src/bun/repository-list.ts`). Git says, read-only, whether the
  folder is inside a repository, and Timber's list names its primary
  checkout, so a linked worktree or a folder inside a checkout adds its
  repository. A folder outside any repository is refused with a message, and
  so is one that Timber cannot list, with Timber's diagnostic. The request has no time limit, because the picker stays
  open for as long as the person likes. The picker call blocks the main
  process, so other requests wait until it closes.
- **Adding from a phone (issue 914).** `Engine.listHostFolders` and
  `Engine.addRepositoryFolder` serve a phone, which has no picker
  (`src/bun/host-folders.ts`, `RepositoryList.addPrimary`). Folders are only the
  home folder and below, hidden ones left out, and the real path (links
  resolved) is the only one used after the check. A folder is added only when it
  is itself a primary checkout, with the check made again inside the save's turn,
  where Git and Timber must name exactly the real path that was checked. Right
  before the save `whyNot` is asked: whether the phone is still connected and
  the bridge still runs, and then whether the entry's phone permission
  `repositories` is still on (the bridge asked it on admission and answers both
  through the `whyGone` it hands to writes marked `asksAgain: true` in
  `src/shared/phone/methods.ts`). The window's own
  calls for the same two need no permission. A removal from a phone asks the
  same in `RepositoryList.remove`, and that the window holds no text that is not
  saved, then ends the sessions of the repository after the list changed
  (`removeWithSessions` in `src/shared/phone/remove-with-sessions.ts`, which
  the demo's removal shares, issue 1080).
- **Duplicates.** Two folders are the same repository when Git reports the
  same common directory for them (`git rev-parse --git-common-dir`, with links
  resolved), whatever path was picked. Picking a listed repository again
  selects it and says so.
- **Removing.** Remove only takes the entry out of the settings file. No Git
  command runs and nothing in the repository or its folder is touched.
- **Order.** The sidebar shows the repositories in the order of the entries
  in the file, which starts as the order they were added. Moving a repository
  (`Engine.reorderRepositories`) rewrites that order and nothing else; an
  order that changes nothing writes nothing. The store shows the move at once
  and keeps it over a list read that answers while the save runs. Moves save
  one after another, and a move overtaken by a later one is not saved on its
  own. A save that fails reads the list again, so the saved order comes back,
  and says why. No Git command runs.
- **Worktree order.** Each saved repository may hold `worktreeOrder`, the
  paths of its worktrees in the order the person arranged them (issue 418),
  written only once one was moved, so an older file is unchanged and one
  whose `worktreeOrder` cannot be read loses only that. `Engine.reorderWorktrees`
  (repository, order) saves what the interface sends, each path once, with no
  Timber or Git command; an order that changes nothing writes nothing, an
  empty one forgets it, a repository that is not listed saves nothing, and
  the override refuses. `RepositoryList` applies it with `applyOrder` to
  every read that answers the interface (`list`, `reload`, `find`,
  `findRecent`, `findKnown`), after the reader and its recent listings, which stay in
  Timber's order, so a save needs no invalidation. A worktree the order does
  not name follows the ones it names, so a new one is last, and a path that
  names no worktree is skipped. Removing the repository removes its order.
  After a `list` or `reload` that worked, the order loses the paths that
  listing no longer names (`withoutRemoved`), so a worktree made later at a
  removed one's path is last rather than back in its old place. A repository
  that is missing or that Timber could not list keeps its order, and so does
  one whose order was saved after the listing started, as it may name a
  worktree newer than the listing. That tidying waits its turn with the other
  changes to the file, and a save that fails waits for the next listing.
  The store (`moveWorktree`, `stepWorktree`) moves among the rows that are not
  an arena's attempts, shows the move at once, saves the whole order of that
  repository with the attempts after the rest, and keeps it over a list or
  single read that answers while the save runs; a failed save reads that
  repository again and says why. `WorktreeRows` measures only the rows of its
  own list, which is why a drop cannot leave it.
- **Groups.** The person can gather repositories into named groups, such as
  Work and Personal (issue 130). There are none until the person makes one.
  The file gets an ordered `groups` list, and each grouped entry a `group`
  that names one by id. A group inside another names it in `parent`
  (issue 316):

  ```json
  {
  	"version": 1,
  	"repositories": [
  		{ "path": "/work/api-server", "commonDir": "/work/api-server/.git" },
  		{ "path": "/work/timber", "commonDir": "/work/timber/.git", "group": "4f6c1d2e-..." }
  	],
  	"groups": [
  		{ "id": "4f6c1d2e-...", "name": "Work" },
  		{ "id": "9a07b3c4-...", "name": "Client A", "parent": "4f6c1d2e-..." }
  	]
  }
  ```

  All three fields are optional, so `SETTINGS_VERSION` stays 1, a file
  without groups is written exactly as before, and `parent` is written only
  for a group inside another. Order inside a group is the order of the
  entries, so moving a repository saves the same way as before. Order among
  groups with the same parent is their order in `groups`; where groups with
  different parents sit in it means nothing. Inside a group its own
  repositories show first, then its subgroups, so the shown order is a walk
  of the tree, each group before its subgroups. The repositories in no group
  show after every group (`arrange` and `shownOrder` in
  src/shared/repository-groups.ts, issue 759), so one just added, which is
  saved last and in no group, shows last. Dragging a repository below the
  bottom of the last group drawn takes it out of its group.
  Group data is a convenience, like the layout: a `groups` part that cannot be
  read, an entry with a repeated id or a name that is empty or not text, and a
  `group` that names no group are dropped, and the repositories always load.
  A `parent` is dropped, and its group goes to the top level, in this order:
  when it is not text, names the group itself, or names no group; when the
  group is on a loop of parents (each group on the loop, not those hanging
  under it); and, going down from the top level, when the group would sit
  deeper than three levels (`MAX_GROUP_DEPTH`), so its subgroups go with it.
  The pure rules are in `src/shared/repository-groups.ts`: names are trimmed,
  inner runs of spaces become one, they are cut to 40 characters, and two
  names are the same when they match ignoring case. A name only has to
  differ from those of the groups with the same parent.
- **Group methods.** `Engine.listRepositoryGroups` answers the groups and the
  group of each repository. `createRepositoryGroup`, `renameRepositoryGroup`,
  `deleteRepositoryGroup`, `moveRepositoryGroup`, and `placeRepository`
  each change the file in one save, in turn with every other change to it,
  and answer `RepositoryGroupsResult`: `saved` with the groups as saved, a
  name problem (`name-empty`, `name-taken`), a refused place
  (`inside-itself`, `too-deep`), `overridden`, or `failed`.
  `createRepositoryGroup` takes an optional parent. `moveRepositoryGroup`
  takes a parent (null for the top level) and the sibling to go before (null
  for the end), and refuses a parent that is the group or one of its
  subgroups, a place more than three levels deep for the group and what it
  holds, and a parent that already holds a group with its name. The store
  checks the same rules first, so a refusal says why in the sidebar's notice
  without asking the engine. Deleting a group moves its repositories and
  subgroups up into its parent, or to the top level, its subgroups taking its
  place among their new siblings; it never refuses, even when a lifted
  subgroup then shares a name with a sibling. It forgets that the group was
  folded, in the same save, and nothing else: each subgroup keeps its own
  fold. A group, parent, or repository that is not listed changes nothing and
  answers `saved`, so a request that raced a delete is safe.
  Removing a repository takes its `group` with it; the group stays.
- **Icons.** A repository, by the path of its primary checkout, or a group,
  by id, can have an icon, in an `icons` part of the file written only once
  one is set:

  ```json
  "icons": {
  	"repositories": { "/work/timber": { "kind": "image", "source": "github", "type": "image/png", "data": "iVBORw0..." } },
  	"groups": { "4f6c1d2e-...": { "kind": "bundled", "name": "briefcase" } }
  }
  ```

  A bundled icon is one of twelve names drawn by the interface. An image
  keeps its bytes in base64, with `source` `file`, `github`, or `bitbucket`,
  at most `MAX_ICON_BYTES` (32 KB) and `MAX_ICON_PIXELS` (512) on a side.
  Its type is read from its first bytes (`sniffImage` in
  `src/shared/sidebar-icons.ts`): PNG, JPEG, or WebP, never SVG. Like the
  groups, icons are a convenience: an icon that cannot be read, whose
  bytes are no such image, or whose repository or group is not listed, is
  dropped on its own when the file is read, and the repositories always
  load. The bytes are checked when the file is read and when an icon is
  set, not on every save, since the layout and window save the whole file
  often. Removing a repository and deleting a group drop its icon in the
  same save.
- **Port addresses.** A repository, by the path of its primary checkout,
  can have an address template its ports open at (issue 514), in a
  `portAddresses` part written only once one is saved:

  ```json
  "portAddresses": { "/work/shop": "http://www.example.localhost:{port}" }
  ```

  It is for this machine only, never in a repository or Timber's config.
  A template that `checkPortAddress` refuses, or whose repository is not
  listed, is dropped on its own when the file is read. Removing a
  repository drops its template in the same save. See
  [Ports of a worktree](#ports-of-a-worktree).
- **Icon methods.** `Engine.listSidebarIcons` answers the icons from the
  settings, never from Git or the network, and none under the development
  override. `readRemoteIconSource(path)` runs one read-only `git remote
  get-url --all -- origin` in a listed repository, as an argument array
  with the limits of the issue tracker read, and answers where its icon can
  come from: the owner of a github.com repository (`githubRepositoryOf`, the
  shapes Timber reads) or a bitbucket.org repository in its HTTPS, SSH, or
  short SSH form, a user name in the URL dropped. Only `origin` is read,
  so it works while Timber is not ready. `setSidebarIcon(target, choice)`
  takes a bundled name, `file`, which opens the native file picker offering
  PNG, JPEG, and WebP, refuses a file over the limit by its size before
  reading it, and checks the bytes read, or `remote`, which fetches. Null
  removes the icon. The picker and the fetch happen before the change takes
  its turn with the other changes to the file, so they never hold a save up;
  in its turn the repository or group is looked for again, and one that left
  meanwhile answers `unknown`. A refusal (`refused`) or failure (`failed`)
  says why for the person and changes nothing on disk. The request's shape
  is checked in the main process, and maps are read with `Object.hasOwn`.
  The interface asks with no time limit, as Add repository does, because the
  picker stays open as long as the person likes.
- **Fetching a remote icon.** Only when the person chooses it, or chooses it
  again to refresh it, the main process sends a `GET` to
  `https://github.com/<owner>.png?size=64` or
  `https://bitbucket.org/<workspace>/<repository>/avatar/64`, with no login.
  The URL carries the owner, or the workspace and repository name, from the
  repository's `origin`; nothing else about the person or the machine is
  sent. Redirects are followed one at a time, at most five, and only to
  another HTTPS address, so nothing is ever asked for in the clear. The
  whole fetch, body included, must end within 15 seconds. The answer's type
  counts for nothing; its body is read up to the limit and no further, then
  checked as a file is. A 404 is refused with its own words (Bitbucket shows
  no icon for a private repository without a login), another status, no
  answer within 15 seconds, or no connection fail with the reason, and in
  each case the icon stays as it was. The app never reads Timber's
  credential stores for this, so Jira and Linear images, which need a login,
  are not offered.
- **Worktree tags and header colors (issue 409).** The tags themselves are
  a preference, `tags`: Work first, which cannot be removed, then each tag
  by a stable id, name, and tag color: 1 to 5 for the theme's `--tag-1` to
  `--tag-5`, or a custom lowercase `#rrggbb` from the color picker (issue
  531), kept as picked so it is the same in every theme
  (`src/shared/worktree-tags.ts`). A header's color takes the same values.
  `isTagColor` reads both, in the main process, the mock engine, and the
  settings file; a color that cannot be read costs a header only its color,
  and the tag list as a whole, as before. A theme's tag color tints with the
  theme's `--tag-tint`. A custom color tints with its own:
  `customTagTintStrength` in `src/shared/theme.ts` gives the strongest
  strength, from the theme's down to 4%, at which every word and meaning
  color on it keeps the contrast minimums, or 0, the stripe alone, when none
  does. `src/mainview/tag-style.ts` sets it inline as `--tag-tint` on the
  row or header, from the theme that shows (`currentTheme` and
  `onThemeChange` in `src/mainview/theme-apply.ts`), so it is drawn again
  when the theme changes. The picker (`TagColorPicker.tsx`, with its pure
  parts in `src/mainview/color-picker-format.ts`) is used by Settings, Tags,
  and by the header color dialog (`HeaderColorDialog.tsx`), which a
  header's Color menu opens from Custom...; its square and hue strip are
  painted inline, as the stylesheet holds only theme colors.
  A worktree's tag is kept beside its saved repository, as `worktreeTags`
  by the worktree's path as Git registered it, and a header's color as
  `color` on the saved repository or group, each written only once set, so
  an older file stays as it was. A worktree not named is Work, and Work is
  never written. Nothing about tags goes into Timber's metadata under
  `.git/worktrees/<name>/timber/`, and nothing in a repository changes.
  `Engine.listSidebarTags` answers them from the settings, only tags that
  are saved; `setWorktreeTag` and `setHeaderColor` check the request's shape
  in the main process, take their turn with the other changes to the file,
  and answer `unknown` for a repository, group, or tag not in the settings
  (`src/bun/sidebar-tags.ts`). Saving the preferences with a tag taken away
  moves its worktrees back to Work in the same write. A worktree's tag is
  dropped once a listing of its repository that worked no longer names it,
  so a worktree made later at the same path, by any tool, is Work: a
  repository that is missing or that Timber could not list keeps its tags.
  A tag set while a listing ran is kept, as its worktree may be newer than
  the listing: the main process takes a count of changes before each
  listing and keeps any tag set after it. The listing drops tags before it
  answers, and the interface reads the tags again after each listing, so it
  never shows an old tag on a new worktree. The interface gives a tag to a
  worktree only when Timber reports it created one, after `timber new`,
  `timber open`, or `timber arena new`, failures that still created one
  included. While `TIMBER_APP_REPOS` is set, there are none, and setting one
  answers `overridden`.
  An arena's header color (issue 891) is kept as `arenaColors` on the saved
  repository, by the arena's name, written only once one is set; an entry
  that cannot be read, a name not in Timber's form or a value not a color,
  costs only itself (`readArenaColors` in `src/shared/settings.ts`). It
  reaches the interface as `SidebarTags.arenas`, by the repository's primary
  checkout, then the arena's name, so two arenas of one name in two
  repositories keep their own. A phone that hears from an older desktop
  takes a missing `arenas` as none. The main process wraps `listArenas` and
  `newArena` (`arenasWithColors` in `src/bun/sidebar-tags.ts`): each listing
  tells the store which arenas it shows and which it keeps
  (`arenaSight` in `src/shared/arenas.ts`). An arena shows while Git has an
  attempt under its own branch; it is kept too while Timber could not read
  it or Git could not be asked about an attempt (`unknown`), so one failed
  check never drops a color. A pick is not wrapped: a winner that took the
  arena's name loses the color at the next listing, which the window asks
  for right after the pick. The colors of arenas a listing does not keep go
  before it answers, unless set since the listing started; a listing that
  answers after a newer one changes nothing. `setHeaderColor` with an arena
  target answers `unknown` for a repository not in the settings, or for an
  arena the latest listing of its repository did not show, or before any
  listing. A create or a failed create that reserved a name drops a color
  left under that name, so an arena made again between two listings starts
  with none. The mock engine acts out the same rules from the same
  `arenaSight`.
- **No reload.** Grouping changes only the settings file, never the set of
  repositories, so no Git or Timber command runs, nothing is watched or
  fetched anew, and the interface never reads the repositories again for it.
  The store shows each change at once and applies the groups the engine
  answers. A save that fails puts back the groups and the order last saved
  from memory, and says why, still without a reload. Loading the groups rides
  along with each full list read; they come from the settings, so that is no
  second read of a repository.
- **Unavailable.** A saved repository that Git cannot read at its saved path,
  because the folder is missing or is no longer a primary checkout, stays in
  the list marked unavailable, with Remove offered. It comes back on the next
  refresh once the folder does.
- **Development override.** When `TIMBER_APP_REPOS` is set (paths separated by
  `;` on Windows or `:` elsewhere), the app shows those repositories instead
  and leaves the saved list alone. Add, Remove, moving a repository, and
  every group change then explain that the variable is set, and there are
  no groups. Paths in it that are not repositories are skipped.
  A repository in it that Timber cannot list is shown under the given folder.

## Shared state and live updates

Every part of the interface reads one store, so the sidebar, the title bar,
and the workspace cannot disagree.

- **The store (`src/mainview/store`).** It holds Timber's status, the
  repositories with their worktrees, the selection, operations in progress,
  the latest reload error, the toasts, the layout, the tab that shows, and
  which dialog is open (`dialog`, one at a time, changed by `openDialog` and
  `closeDialog`, drawn by `components/Dialogs.tsx`). `state.ts` is the data and the pure rules,
  `store.ts` talks to the engine, and `react.tsx` hands the store to
  components. Components call its actions and keep no copy of its data.
- **Pushed changes.** The main process reports a change by calling
  `repositoryChanges.announce(path)` in `src/bun/changes.ts`, where `path` is
  the repository's primary checkout. That becomes a `repositoryChanged`
  message over RPC, and the store reloads only that repository through
  `loadRepository`. A message for a repository that is not on screen is
  ignored. What announces a change is described in
  [watching for changes](#watching-for-changes).
- **Merging.** One reload per repository runs at a time. Reloads asked for
  meanwhile share a single follow-up reload, because the one in progress may
  have read its data before the change. The same holds for reloading
  everything.
- **Stale responses.** Each reload is a latest read of its repository, until
  a newer answer is shown (`src/mainview/store/latest-read.ts`); a full list
  reads every repository at once. A response is dropped when newer data for
  that repository is already on screen: a full
  list that answers late keeps a repository that was reloaded on its own
  since, and a single reload that answers after a newer full list is ignored.
- **Selection.** The selected worktree stays selected for as long as it
  exists. When it is gone the selection moves to the primary checkout of the
  same repository, and when that repository is gone too, to the first
  worktree in the list.
- **Failures.** A failed reload leaves the last good data and the selection
  alone and shows the error above the list. The next reload of the same thing
  that works clears it. A single reload that Git cannot answer counts as a
  failure, not as a removed repository; only reloading everything changes
  which repositories are listed. A repository whose worktrees Timber could
  not list is not a failed reload: see [the worktree list](#the-worktree-list).
- **Adding and removing.** After the engine adds or removes a repository the
  store reloads everything instead of patching its copy, so the screen shows
  what was saved. The added repository becomes the selection. When nothing
  changed, the reason is kept as a note below the list until it is dismissed
  or the next add or remove works.
- **Refresh.** The Refresh control reloads everything.

## Watching for changes

The sidebar and the Changes view follow what happens outside the app, such as
a commit in a terminal or a file saved in an editor, without a press of
Refresh. Everything here is in the main process and only reads. What it
finds becomes a `repositoryChanged` message, so the interface reloads one
repository through the path described [above](#shared-state-and-live-updates).

- **What is watched (`src/bun/repository-watcher.ts`).** For each repository
  in the list, its common Git directory: the folder itself (HEAD, the index,
  `packed-refs`, `config`), `refs` and `worktrees` recursively (each linked
  worktree keeps its HEAD and index in `worktrees/<name>`), and `reftable`
  when there is one. Working trees are not watched here, so a dependency
  install or a build costs nothing here. Two exceptions: the chops file of
  each main checkout, watched on its own (see [chops](#chops)), and the files
  of the worktrees people look at, watched by the next bullet. `src/shared/git-watch.ts` decides, purely,
  which names count: lock files, logs, objects, and the scratch files of a
  commit, merge, or rebase in progress do not. Nor does `FETCH_HEAD`:
  nothing shown reads it, and a fetch that moves refs is heard under `refs`.
- **Which repositories.** `RepositoryList.watchTargets` gives each primary
  checkout with its common Git directory, from the saved list without asking
  Timber (or from the repositories the `TIMBER_APP_REPOS` override lists).
  The watches follow the list on start, after adding or removing a
  repository, and whenever the window comes back.
- **Edits in the worktrees people look at (`src/bun/worktree-edits.ts`, issue 867).**
  Separate from the Git metadata above, this watches the files of one
  worktree per owner: the window's selected worktree while the window is
  visible, and a phone's worktree while its Changes tab is open
  (`watchWorktree`, see the phone bridge below). An owner has one worktree.
  Owners of the same worktree share its watches, and the watches end when no
  owner wants the worktree. Only a worktree Timber lists in a repository of
  the list is watched. The last listing is used when it has the worktree, so
  starting a watch usually runs no `timber ls`. Otherwise the repository is
  read again. Git is stopped with the watch: closing a worktree's watch stops
  the Git it was running, without a warning. A repository that leaves the
  app's list ends the watches of its worktrees and forgets their owners
  (`keepRepositories`, called from `settings.onSaved` in `src/bun/index.ts`,
  and not while `TIMBER_APP_REPOS` names the list).
  - **Folders.** Each folder that holds a file Git lists as tracked, or as
    untracked and not ignored, is watched alone, with its parents and the
    worktree's own folder. So are the folders that hold no listed file:
    empty ones, and ones with only ignored files. Git names them collapsed
    (`git ls-files --others --directory` prints `new/`, not `new/deep`), as it
    does a folder with only untracked files, so each is walked one level at a
    time, with one `git check-ignore` per level, skipping `.git`, symlinks,
    and ignored folders. A nested repository is watched itself and not
    entered. An ignored folder, such as `node_modules` or build output, is
    never watched, but a tracked file inside one does put that folder in the
    list.
  - **Cap.** At most 4,000 folders per worktree, shallowest first. Past it,
    one warning names the worktree, and edits in the rest show at the next
    check.
  - **Coverage (`coveredWatch`).** Each watched worktree runs through
    `src/bun/covered-watch.ts` (issue 1041), which owns the watch handles,
    `hearsEveryChange` (`src/bun/local-file-system.ts`, from `statfs`), the
    quiet/most debounce, the three-state coverage (**covered**, **watched**,
    **unwatched**), and the timed stamp check (4 s uncovered, 30 s covered).
    The watches "cover" a worktree while they are known to hear everything
    its status would show: the listings succeeded and were not capped, every
    wanted folder is watched (one that is gone is fine, its parent hears it
    return), the Git directory is watched, the index records no submodule
    (`git status` looks inside one and the watch does not), and the worktree
    and its Git directory are on a file system known to report every local
    change. On Linux those are ext2/3/4, btrfs, xfs, tmpfs, zfs, f2fs, and
    bcachefs. Network folders (NFS, SMB), FUSE, and 9p (WSL's `/mnt`) do not
    report changes made elsewhere, and overlayfs may not report writes to its
    lower layers. On macOS and Windows it is never covered, since the watch
    was not measured there; events still show edits, and the 4 second check
    stays as backup. Coverage is judged when a start or a check ends, not in
    the middle of a rescan, so a branch switch does not flip it, and only
    once a listing added no folder: one made in a new folder before its watch
    ran would be heard by nobody, so the folders are listed again until then.
    The start's second listing is a check like any other, one at a time, and
    reports a folder it adds. It degrades at once when a watch breaks or a
    rescan's listing fails or is capped. A broken Git directory watch is not
    started again, so coverage stays off for that entry. While
    `worktree-edits.ts` watches a worktree, `refresh-policy.ts` skips its
    own fallback poll for it (`watched`).
  - **Git's own files.** The worktree's Git directory is watched for `index`,
    `HEAD`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, and `REVERT_HEAD`, so staging and
    committing are heard. A changed index also lists the folders again, since
    a file may be tracked now in an ignored folder nobody watched.
  - **Grouping.** A burst of events is checked once it has been quiet for
    100 ms, or 500 ms after its first event. The check asks `git check-ignore`
    which of the burst's paths are ignored, and only the others report. A Git
    that fails counts as not ignored. Git runs read-only, with
    `GIT_OPTIONAL_LOCKS=0` and fsmonitor off.
  - **New and changed folders.** A new folder that is not ignored, an event
    with no name, a changed `.gitignore`, or a changed index lists the folders
    again. A new folder reports once, since files may have been written in it
    already. A watched folder that its
    parent names again, as when a branch switch removes it and makes it again,
    is watched again, with the folders below it.
  - **A failed listing.** A failed `git ls-files` keeps the watches as they
    are, and watches again the folders just closed. At the start, a failed
    listing watches only the worktree's own folder, until a rescan. A new
    folder, a changed `.gitignore` or index, or an event with no name starts
    one.
  - **Reports.** Each report calls `onEdited`. That tells the phones that watch
    the worktree (`worktreeEdited`) and passes the repository to the refresh
    policy, which announces it as `repositoryChanged`. Stopping at quit closes
    every watch (`closeWorktreeEdits`). Nothing reads or logs a file's content.
- **Grouping.** Events for one repository are reported once nothing more
  happened for 300 ms, and at the latest 2 seconds after the first, so a
  rebase or a burst of new branches is one reload, or one every 2 seconds
  while it lasts.
- **Pacing by cost (`src/bun/listing-pace.ts`).** Tools outside the app,
  such as agents, editors, and shell prompts that run a plain `git
  status`, rewrite a worktree's index whenever file times are stale, and
  each rewrite is a change here. Reading a repository with many worktrees
  takes seconds, so the reloads of one repository are paced by what they
  cost: every read of its worktrees is timed, and a background change that
  comes while one runs, or sooner than three times its length after the
  last one ended, is held. The changes held for one repository become one,
  which goes back through the refresh policy when its time comes, so it
  waits while the window is hidden and the selected worktree's stamp is
  read again first. A change after a quiet spell goes out at once.
  Refresh and the app's own commands reload without waiting. This bounds
  the time `timber ls` runs, not CPU: it checks every worktree at once.
  Making each listing cheaper is Timber's part.
- **One listing per change (`src/bun/recent-listings.ts`).** The Changes
  tab and running a chop need only which worktrees Timber lists and their saved
  bases, so they reuse the listing the sidebar just read instead of running
  `timber ls` again. A listing is reused until the watcher or a fetch hears
  a change in that repository, and for at most 10 seconds; one that Timber
  could not list is not reused. Every command that changes a repository
  still reads it again. With `TIMBER_APP_REPOS` nothing is reused or paced.
- **Opening a session or the editor from the kept listing
  (`RecentListings.known`, `RepositoryList.findKnown`).** Opening a
  terminal, an agent from Settings, a workflow's agent, an arena attempt, a
  chop, a terminal editor, or the external editor only needs to know that Timber
  lists the worktree, and on Windows `timber ls` takes well over a second, so
  waiting for it made every launch slow. These launches check the last
  listing of the repository first, when no change of it was heard since that
  listing began, the watcher is still hearing it with the same watch it had
  then (`RepositoryWatcher.watching`: none for a repository it could not
  watch, a new one after a watch broke or the repository was added again),
  and it is less than 10 minutes old. The age is only a guard for a watch
  that stopped hearing without saying so. A listing that lists the worktree,
  whose folder is there, is enough. Anything else reads the repository again
  and decides from that read, as before (`findListedWorktree` with
  `LaunchFinders`): a worktree made in the app a moment ago, before the
  watcher heard it, opens, and every refusal is Timber's answer of now, with
  the same message. A worktree removed outside the app is refused: the
  watcher's report forgets the listing, and until that report comes its
  folder is gone. Setup, which runs `timber worktree setup`, and every
  command that changes a repository still read it first, as do the Changes
  view and chops after their own 10 seconds. With `TIMBER_APP_REPOS` every
  launch reads.
- **Folders that come and go.** `worktrees` exists only while there are
  linked worktrees, and its watch stops working when it is removed. Its
  appearing or going in the common directory starts the watch again. A
  folder that is not there is not an error. The common directory's own
  watch is started again the same way when the repository is removed and
  made again in place. A watch that cannot start for another reason, such
  as the system's limit on watches, is reported once as a warning with the
  folder and the reason, and tried again whenever the watches follow the
  list (see above). Until then changes in that folder are missed; the
  check of the selected worktree, getting the focus back, and Refresh
  still work.
- **Edits in the working tree (`src/bun/worktree-stamp.ts`).** Saving a file
  touches no Git metadata, so while the window shows, the selected worktree
  is checked every 4 seconds (or every 30 seconds while covered), never
  sooner than ten times as long as the last check took. When
  `worktree-edits.ts` watches the selected worktree, its `coveredWatch`
  instance owns that timed check (4 s uncovered, 30 s covered) and refreshes
  its own baseline before reporting; `refresh-policy.ts` only runs the 4 s
  fallback poll when `worktree-edits.ts` is not watching it (for example,
  while the window is hidden and a phone keeps the refresh going). While
  covered, the 30 second check is only a safety net: it still finds a
  change of `.git/info/exclude` or of the global ignore file, a write through
  a memory map or through a hard link elsewhere, events the system dropped
  when its queue overflowed, and another file system mounted inside the
  worktree.
  The worktrees where an agent's turn runs (`Attention.busy`,
  issue 559) are checked too, on a timer of their own, one at a time in
  turn with the same pacing, so the editing mark on a row that is not
  selected keeps up (they stay on a timer because most agents report only
  the start and end of a turn, so no event says a file was edited, issue
  730); the first stamp of one is only its baseline, and one
  whose turn ended is forgotten. A check under way is not hurried by a
  change of the window's attention. A worktree that turns selected, or
  stops being selected, starts from a new baseline, so an edit in that
  moment shows at its next change. An agent left at Needs you keeps its
  turn, so its worktree is checked for as long as the window shows. The
  check reads `git status` with the Changes view's options, plus the size
  and modification time of the first 200 files it lists, so editing a file
  that was already modified counts too. A different answer
  from the last one is reported as a change of that worktree's repository.
  A check that fails, or does not answer within 10 seconds, counts as not
  read and keeps the last answer to compare with.
  It runs without Timber, so it first checks that the repository is in the
  list and that Git names the repository's own common directory for the
  folder. Nothing it reads leaves the main process or is logged.
- **The open file (`readFileStamp`, `watchShownFiles`).** Each file tab
  that shows, in any pane, is kept up apart from this (see
  [the file viewer](#the-file-viewer), "Keeping up with the disk"), since
  an ignored file, a file outside the worktree, or one past the first 200
  changed files changes no stamp here. The main process watches and checks
  the folder of each such file through `coveredWatch`
  (`src/bun/covered-watch.ts`, issues 923 and 1041): every 2 seconds while
  uncovered and every 30 seconds while covered, telling the window only
  when it changed (`shownFileNews`).
- **The window (`src/bun/refresh-policy.ts`).** The interface tells the
  engine through `attend` whether the window shows, whether it has the
  focus, and which worktree is selected, whenever one of them changes
  (`src/mainview/window-state.ts` follows the page's `visibilitychange`,
  `focus`, and `blur`). While the window is hidden nothing is reported and
  nothing is checked; repositories that changed meanwhile are reported once
  when it shows again. Showing it again, or giving it the focus back,
  also reports the selected worktree's repository, at most once in 2
  seconds. Until the window has said anything it counts as shown, so a
  webview that never sends these events still gets every change.
  What the window last told the engine through `attend`, and through
  `forcePushSeen`, `reviewSeen`, `watchWorktreeFolders`, and
  `watchShownFiles`, is kept by one helper, `told`
  (`src/mainview/store/told.ts`): it tells the engine only a value whose
  key changed, and forgets a value whose call threw, as it does while the
  bridge is not up yet, so the next change tells it again. There is no
  timer.
  The same reports set `data-away` on the page's root while the window is
  hidden or not focused (`markAway`), which stops the stylesheet's endless
  animations.
- **No double reloads.** Before the selected worktree's repository is
  reported, its stamp is read again, and the next check compares against
  that. So a commit is reloaded once, by the watcher, and not again by the
  check. A save in a file tab is the exception (see **After a save** in
  [the file viewer](#the-file-viewer)).
- **No locks.** Every read here runs Git with `GIT_OPTIONAL_LOCKS=0`, as the
  other status reads do, and Timber's `timber ls` does the same for its own
  Git calls. So the app never takes the index lock from a Git command the
  person runs, and its own reads do not rewrite the index, which would
  otherwise wake the watcher again. `git diff` refreshes the index even so,
  so the Changes view's diffs also turn `diff.autoRefreshIndex` off (see
  [the Changes view](#the-changes-view)). The check also turns `core.fsmonitor`
  off, so a background read never starts a monitor from the repository's
  configuration.
- **Not done here.** Fetching, which moves ahead and behind counts, is
  described [next](#fetching). An already open diff updates when the status
  of the worktree changes or the window gets the focus back.

## Fetching

Ahead and behind counts, "upstream gone", and "force-pushed" are only as
good as the last fetch. So the app fetches every repository in the list, in
the background and when asked, without anyone fetching by hand. The
fetcher's own fetches write only remote-tracking refs and, while background
fetching is on, the app's own copies of the review remote's reviews (see
"New review rounds" below). Pull's fetch (see
[sync actions](#sync-actions)) takes the same turn but runs the plain `git
fetch <remote>` it showed, so, like a fetch typed in a terminal, it follows
the remote's configured refspecs and may also fetch tags and write
`FETCH_HEAD`.

- **When (`src/bun/fetcher.ts`).** Each repository is fetched about 10
  seconds after the app starts or the repository is added, 5 seconds apart
  from the next, then once per interval from the end of the last fetch. The
  interval is the Fetching section of Settings (`fetch` in the preferences,
  `src/shared/fetch-setting.ts`): 5 minutes unless something else is saved,
  any whole number of minutes from 1 to 1440, and background fetching can be
  turned off. Nothing is fetched in the background until the preferences
  were read, and with background fetching off nothing reaches the network
  until Fetch now. While the window is hidden, background fetches wait, and
  what came due runs once it shows again (the `attend` message says so).
- **Sooner, after a push or an agent's turn (issue 495).** The window
  (`src/mainview/store/store.ts`) also fetches a repository, through
  `fetchNow`, when something it hears suggests a new pull request that no
  local ref shows. A push: a read of the repository, in the list or alone,
  shows a branch published, or level with its upstream after being ahead
  with the same commit, or moved to a new commit and level from a state that
  was not behind (`pushSeen` in `src/shared/push-seen.ts`, which compares
  what was on screen with what is now, by worktree identity). A push from a
  terminal counts; so do the app's own Push and Create pull request. A pull
  of a branch a read showed behind does not, and a read that recovers from
  an unknown sync is no push. Counts alone cannot tell every case: a pull
  or a reset to the upstream that no read saw behind counts as a push, and
  a new commit force-pushed over a diverged branch in one read does not
  (the turn's end still fetches). An agent's turn: an agent session's own status
  (its root record, not a task under it) goes to Done or Needs you
  (`agentTurnEnded` in `src/shared/session-status.ts`), which catches `gh pr
  create`, `gh pr merge`, and edits made on the host. A shell session, and a
  change to Working, never fetch. These fetches of one repository are at
  least 30 seconds apart (`FETCH_TRIGGER_SPACING_MS`): the first runs at
  once, and the triggers that come meanwhile make one more when the 30
  seconds are up, as reads of backups and arenas are spaced. They run only
  while background fetching is on, as the saved preferences say, and never
  before the preferences were read or after they failed to load, so with
  background fetching off nothing reaches the network until Fetch now. A
  repository that is unavailable or has nothing to fetch is skipped. They
  show in the header as any fetch, with no toast. They also run while the
  window is hidden, since agents mostly finish while the person looks
  elsewhere (a push is only heard while it shows, as the watcher reports).
  While a Fetch now of the repository runs, none is added, since that
  fetch's end reads the pull requests; a running background fetch is joined
  as Fetch now joins it, so its end, after the trigger, reads them. A
  triggered fetch that fails counts toward the backoff like any other, and
  while the latest fetch of a repository failed none is triggered, so an
  offline remote is not tried at every turn; the background fetch, with
  its backoff, finds when it answers again. An agent that pushes and then
  runs `gh pr create` fetches at the push, before the pull request exists,
  and again when its turn ends, up to 30 seconds later, which is when the
  pull request shows. Nothing is triggered once the store stopped. In
  the browser build (`bun run dev:web`), `gh pr create` typed into a mock
  agent session acts out such a turn: it works, a pull request opens on the
  pretend host for its worktree (pick one with no sample pull request, such
  as `spike/new-idea`), and it is done, so the fetch that follows shows it.
- **One at a time.** A repository is fetched once at a time: Fetch now while
  a fetch runs waits for that one. At most two repositories are fetched at
  the same time.
- **After a failure** the next background fetch waits twice as long each
  time (10, 20, 40 minutes from a 5 minute interval), up to an hour, or up to
  the interval when that is longer. The first fetch that works puts it back.
  So being offline costs one quick failure now and then, never rapid
  retries.
- **What is fetched.** Only remotes that some local branch tracks, read from
  `git for-each-ref refs/heads` with each branch's upstream, so a remote
  nobody tracks never fails a fetch. Each is fetched with its own refspecs
  from `remote.<name>.fetch`, keeping only those that write `refs/remotes/`
  (and negative ones). They are given on the command line with an empty
  `--refmap`, so a refspec that would write a local branch or a tag is never
  used, configured or not. The command is `git --git-dir <common dir> -c
  credential.interactive=false fetch --prune --no-prune-tags --no-tags
  --no-write-fetch-head --recurse-submodules=no --no-auto-gc --refmap= --
  <remote> <refspecs>`. `--prune` removes only remote-tracking refs whose
  branch is gone from the remote, which is how "upstream gone" shows. It
  never pulls, merges, rebases, or touches a local branch, a tag, the index,
  the stash, or a working tree, and it writes no `FETCH_HEAD`, so a fetch
  that brings nothing new changes no file the watcher hears.
- **Nothing to fetch.** When no remote is left to fetch that way, as in a
  repository with no remote, one whose branches track none, or one whose
  only tracked remote has no refspec that writes `refs/remotes/`, nothing
  reaches the network and the answer is `nothing-to-fetch`, never
  `fetched`. It is not a fetch that worked, so `lastFetched` stays as it
  was, but an earlier failure is cleared, since no tracked remote is left
  for it to be about. The background keeps the usual interval, with no
  backoff. The repository reader (`src/bun/repository-reader.ts`) tells
  this ahead of time from the `for-each-ref refs/heads` it already runs:
  `Repository.nothingToFetch` is set when no local branch tracks a branch
  of a remote (`tracksARemote` in `src/shared/git-parse.ts`, by the same
  `isRemoteTracking` rule the fetcher picks remotes with; a gone upstream
  still counts). It is absent when Git could not answer and for a failed
  read, which keeps what the last good list said (`keepLastGood`). The
  watcher hears `.git/config`, so adding a remote and an upstream reads the
  repository again and the flag goes.
- **Never asking (`src/bun/fetch-git.ts`).** Git runs in a session of its
  own with nothing on standard input, so neither Git nor SSH has a terminal
  to ask on, with `GIT_TERMINAL_PROMPT=0`, `GIT_ASKPASS`, `SSH_ASKPASS`
  empty, `SSH_ASKPASS_REQUIRE=never`, and `GCM_INTERACTIVE=never`. When
  neither the environment nor the repository's `core.sshCommand` names an
  SSH command, SSH runs with `BatchMode=yes` and a 20 second connect limit.
  Stored credentials still work: credential helpers, and SSH keys without a
  passphrase or held by an agent. What a helper or an agent shows on its own
  (a keyring to unlock, a key to touch, an agent asking to approve a key) is
  up to it and cannot be turned off from here. An HTTP transfer that stalls
  for 30 seconds is given up, and a fetch is stopped after 10 minutes:
  asked to stop first, so it can remove its lock files, and killed 5
  seconds later. Quitting the app stops a running fetch the same way. Once
  Git has ended, what it printed is read for at most 2 more seconds, so a
  process it started in a session of its own cannot hold the fetch open.
- **Failures.** What Git printed is read as offline (the remote cannot be
  reached), authentication (credentials missing or refused), or failed
  (`readFetchFailure` in `src/shared/git-fetch.ts`), with any password in a
  link taken out. It shows as a quiet grey word beside the repository's
  name, "offline", "sign-in needed", or "fetch failed", with the reason in
  its tooltip. Never a dialog. It is shown, never logged, and the next fetch
  that works takes it away.
- **Force-pushed.** Before and after each fetch the app reads every
  remote-tracking ref. When the upstream of a local branch moved, `git
  merge-base --is-ancestor` asks whether its previous commit is an ancestor
  of the new one. When it is not, the branch is marked force-pushed. The
  window gets the mark on the branch's sync state (`forcePushed` in
  `SyncState`), and the row says "force-pushed" in red, with words. The mark
  stays until the person has seen it: its worktree was selected while the
  window showed and had the focus, and then the selection moved on. A mark
  that arrives on the selected worktree stays until the selection moves on.
  The interface then sends `forcePushSeen` with the mark's time, so a newer
  rewrite stays marked. A mark also goes when it is no longer true: the
  branch is gone, tracks another upstream, its upstream is gone, the
  branch is level with its upstream, or the branch moved since the rewrite
  (a pull, a reset, a rebase) and is no longer behind. The mark keeps the commit the branch was at, so a rewind
  (the upstream reset to an older commit, which leaves the branch ahead
  and not behind) stays marked: pushing would bring back what was dropped.
  A read forgets a mark only when it is the same mark (same time) that was
  there before the read began, so a fetch that marks a branch while a
  slower read runs is never undone by it. A repository that leaves the
  list while its fetch runs keeps no marks from that fetch, and one added
  again waits for it, so it is still fetched once at a time. A fetch that
  waits its turn behind two others does not run when its repository left
  the list meanwhile, nor, unless the person asked for it, when background
  fetching was turned off. A fetch of several remotes also stops before
  its next remote once its repository left the list, and a background
  fetch nobody asked for stops the same way once background fetching was
  turned off. One cut short like this does not count as a fetch that
  worked. Marks are kept in the settings file (`forcePushes`,
  `src/bun/force-pushes.ts`), so a restart keeps the ones nobody saw.
  Only fetches by the app are compared, so a person's own `push --force`
  is not marked, unless it lands while the app's fetch is on the network:
  the comparison cannot tell who moved the ref. Such a mark goes as soon
  as the branch is level with its upstream, which a push leaves it.
- **New review rounds (issue 731).** A branch's review lives on
  `refs/timber/reviews/<branch>`, and Timber keeps its last fetched copy on
  `refs/timber/review-remotes/<remote>/<branch>`, which it reads to tell that
  a review was deleted on the remote. The app writes neither. While
  background fetching is on, the fetch of the review remote adds one more
  refspec, `+refs/timber/reviews/*:refs/timber/app-reviews/<remote>/*`
  (`reviewRefspec` in `src/shared/review-rounds.ts`), so the same `git
  fetch` copies the remote's reviews into a namespace of the app's own,
  which Timber never reads, and `--prune` drops the copy of a review deleted
  there. It is plain Git, so it works the same on GitHub and Bitbucket. The
  review remote is Timber's: its effective `remote` setting, read through
  `timber __app-config read` only when a settings file exists, else
  `origin`, else the only remote (`readReviewRemote` in
  `src/bun/review-rounds.ts`). It is fetched only when a local branch tracks
  it, as any remote, and never alone; when it cannot be told, or its name
  cannot be one part of a ref (a slash, a leading dot or dash), no review is
  fetched. With background fetching off, Fetch now fetches no review, and
  the copies, no longer kept current, are not read either: only the local
  review counts, so a review published in a worktree still marks its row. A
  fetch that moved a copy reports its repository as a moved branch does.
  Reading the repository (`src/bun/repository-reader.ts`) then gives each
  worktree's branch its latest round (`Worktree.review`): the newer of the
  local review and the review remote's copy, from `git ls-tree` of
  `rounds/` and the round's `review.json` for who ran it (`ranBy`, made one
  safe line). Each commit is read once and remembered. A review published
  in a worktree moves the local ref, which the watcher hears, so the row
  shows it within the watcher's two seconds. The main process
  (`src/bun/reviews-seen.ts`) marks a worktree with `newReview` while that
  round is newer than the last one the person saw, kept per repository and
  branch in the settings file (`reviewsSeen`). The window sends
  `reviewSeen` with the round its Review tab shows, once the tab shows it
  in the selected worktree while the window shows and has the focus; a
  round seen is never lowered. When the listing has a newer round than the
  tab, the tab reads again, and syncs once more when background fetching is
  on (`catchUp` in `src/mainview/store/review-tabs.ts`), so the round the
  row names is the one the tab shows. A decision adds no round, so the
  person's own never marks the row; a round replaced with `--round <n>`
  keeps its number and does not either. A branch's entry goes when its
  worktree has no review any more, so a review deleted and published again
  marks the row from round 1 once a listing saw it gone, and a repository's
  when it leaves the list. A listing whose round is older than the one seen,
  as one read just before a sync brought a newer round, marks nothing and
  keeps the entry. A round marked again after it was seen is told again. Right after this ships, every branch with a review shows it
  once, as nothing was seen yet.
  A click on the chip (issue 745) is `AppStore.showReview`: it selects the
  worktree, then `reveal` in `review-tabs.ts` shows the Review tab at the
  latest round at once when the review was read, else once a read or sync
  of it brings a round. Any current answer with a round shows it, since the
  Workspace's own look at the newly selected worktree may take the place of
  the click's read. A round on the review remote only is not in a local
  read, so when the read brings none and background fetching is on, a
  quiet sync follows (a read once more when it is off). A current failure,
  or neither bringing a round, shows nothing, and once the click's reads
  end a round a later fetch brings does not pull the tab over. The usual
  catch-up follows, and the tab showing marks the round seen as above.
- **Reporting.** A fetch that moved a remote-tracking ref, or a mark, reports
  its repository through the refresh policy, so the window reloads it as for
  any other change, and a hidden window catches up when it returns. The
  watcher usually hears the same refs move; the store merges the two
  reloads. Where fetching stands (running, when it last worked, and the
  latest failure) goes to the window directly as `fetchChanged`, without a
  reload. "Fetch now" on a repository's header runs a fetch whether or not
  background fetching is on; one that worked says so in a toast. For a
  repository with `nothingToFetch`, the header control and the palette entry
  are disabled, with "No branch of <name> tracks a remote, so there is
  nothing to fetch." as the tooltip and the palette's reason
  (`fetchUnavailable` in `src/mainview/fetch-format.ts`). A Fetch now that
  is asked all the same, or that finds nothing the read did not foresee,
  shows "Nothing to fetch for <name>" in a toast, never "Fetched".

## Sync actions

A sync action brings a worktree's branch and its upstream together from the
worktree's row: Pull for a branch that is behind, Push for one that is
ahead. Each is one entry in each table below, with its runner, on one
engine call, one dialog, and one kind of row control.

- **The table (`src/shared/sync-actions.ts`).** Pure. `SYNC_ACTIONS` gives,
  for each action, its steps (`syncActionSteps`: the program, Git or
  Timber, its arguments, and whether a step reaches a remote) and when it
  is offered (`syncActionApplies`). `readPullRuns` reads what Git printed
  into a `SyncActionResult`, and `readPublishResult`
  (`src/shared/timber-publish.ts`) reads Timber's record: done (`moved`
  says whether the branch moved, and `fetchFailure` that a pull's fetch
  did not work), refused (diverged, local changes, or refused by Timber,
  with Git's or Timber's words), or failed. The steps name the branch's remote and the upstream's
  full ref, which the list reads with each branch's sync state (`remote` and
  `upstreamRef` on `SyncState`, from `%(upstream:remotename)` and
  `%(upstream)`).
- **The contract.** `Engine.runSyncAction` takes the action, the repository,
  the worktree's registered path, and the target (remote and upstream ref)
  the shown commands named. The window gives it no time limit
  (`REQUEST_TIME_LIMITS` in `src/mainview/engine/desktop-requests.ts`).
- **The runner (`src/bun/sync-actions.ts`).** One runner per action. Each
  run is in the repository's turn (`src/bun/repository-turns.ts`), so it
  never overlaps a rebase or another command there, and only for a worktree
  Timber lists right now, on a branch whose remote and upstream are still
  the ones shown: otherwise nothing runs and the result says so. Pull's Git
  runs as an executable plus arguments in the worktree's folder, with the
  never-asking environment of `src/bun/fetch-git.ts`. Push's Timber runs as
  every Timber command with a result file does (`src/bun/timber-run.ts`).
- **Pull.** Two steps, shown before they run:
  1. `git fetch <remote>`, run through `Fetcher.fetchWith`: after the fetch
     of that repository that runs, never beside it, and followed by the
     same before-and-after check, so a force-push it brings in is marked
     and the repository is reported changed. One that fails shows on the
     repository's header like any failed fetch ("offline", "sign-in needed",
     or "fetch failed", with Git's words in its tooltip) until a fetch works.
     One that works fetched a single remote, so it does not count as a fetch
     that worked and clears no earlier failure. The
     arguments are exactly the ones shown, so the remote's own configured
     refspecs apply, as for a `git pull` typed in a terminal: it may also
     fetch tags and write `FETCH_HEAD`, which the background fetch never
     does.
  2. `git merge --ff-only --no-autostash <upstream ref>`, even when the
     fetch failed: it then fast-forwards to the commits of the last fetch
     that worked, which are the ones the behind count was made from, and
     the result notes the fetch failure with Git's words.
  Online this is `git pull --ff-only`. `--no-autostash` keeps a configured
  `merge.autostash` from putting local changes away and back: when they are
  in the way, Git refuses and leaves them. A branch that diverged is
  refused by Git, with its message and a note pointing to Rebase, or, on a
  primary checkout whose Rebase is replaced by Pull, a note to decide in a
  terminal. Any
  other stop is reported as a failure that may have changed files, with
  Git's words and a note to check the worktree, never as "nothing changed". The
  fast-forward is stopped after 10 minutes, as a fetch is, since it
  updates files and runs hooks.
- **Push.** One step, shown before it runs:
  `timber publish --result-file <temporary file> -- <worktree>`, in the
  repository's primary checkout. Timber pushes the branch under its own
  name to its upstream, or, for a branch with none yet, to the configured
  or only remote and sets the upstream. It never force-pushes, never asks
  for a password, and refuses a remote branch that has moved on and a
  remote it cannot pick; the app repeats none of these rules and never
  picks a remote itself. The request names the upstream the dialog showed,
  or `{ kind: "no-upstream" }` (`NO_UPSTREAM` in
  `src/shared/sync-actions.ts`) for a branch never published. In the
  repository's turn the main process reads the branch again and runs
  nothing when a branch shown with no upstream has one now, saying to look
  at the command again, as it does when the upstream changed. It runs
  through `Fetcher.whileNotFetching`, the same turn as Pull's fetch, because a push moves the upstream's remote-tracking ref too:
  it never runs beside a fetch of the repository. The record's `publish`
  object decides the result: `published` is done and moved, `up-to-date`
  done and not moved, `refused` a refusal (nothing pushed and no local ref
  changed, as the contract says), and `failed` a failure, both with
  Timber's diagnostic, which says what to do, such as signing in outside
  the app. A missing or unreadable record is a failure whose effect is
  unknown.
- **When it is offered.** Pull is offered for a branch that is behind and not
  ahead, Push for one that is ahead and not behind, each only when the
  upstream is a remote-tracking branch that was not marked force-pushed.
  Push is offered too for a branch never published that has commits no
  remote has (`isPublishable`). Neither for a diverged, force-pushed, or
  gone branch, an unpublished one with no commits of its own, or a detached
  HEAD, nor while Timber removes the worktree. The one exception is the
  Pull that takes Rebase's place on a primary checkout whose base is its
  upstream (`pullInsteadOfRebase` in `src/mainview/sync-action-format.ts`,
  see "Fallback base" under [the worktree list](#the-worktree-list)): the
  More menu, the row's menu, and the palette offer it whenever the branch tracks a remote
  branch, since the runner checks only the branch and the target and Git
  refuses what cannot fast-forward.
- **The interface.** `src/mainview/sync-action-format.ts` has each
  action's words, the row's control (`describeSyncControls`), the dialog's
  commands, and how a result is told. On the row, the behind count (Pull)
  or the ahead count (Push) becomes a button beside the row's own button
  (the row is a button, so it cannot hold one), drawn where the marker
  was; the marker's sentence stays in the row's description. The worktree
  menu and the command palette list each action while it applies. Each
  opens `SyncActionDialog`, an `OperationDialog` that shows the commands,
  Pull's second as a follow-up. One that worked closes it with a toast,
  for a pull marked as a problem when the fetch failed, and gives the
  keyboard to the worktree's row, since the control that opened it is
  gone. A refusal or a failure stays in the dialog with Git's or Timber's
  words. The store reads the
  repository again after every outcome, so the row's counts follow without
  a refresh.
- **Skipping the Pull dialog.** The `pull` preference
  (`src/shared/pull-confirm-setting.ts`) holds "Ask before pulling", on by
  default, and the primary checkouts whose "Skip pull confirmation" is on.
  Pull asks only while the first is on and the repository is not listed
  (`confirmsPull`); a saved value that cannot be read whole asks everywhere. The row, the
  menu, and the palette all ask the store's `openDialog` for the Pull
  dialog, so the choice is made there: a pull that skips it runs at once
  through `runSyncAction`, with the same commands and checks, as a
  `pull-worktree` operation that turns the row's control and the menu and
  palette entries off until it ends. One that worked gives the dialog's
  toast. A refusal or a failure opens the dialog on that outcome (`ended`
  on the request), with Git's words and the commands, unless another
  dialog is open, which it would replace: a problem toast says what Git
  said instead. The Pull dialog opened to ask first offers "Don't ask
  before pulling in <repository>", saved when Pull is submitted, never on
  Cancel. Settings, Pull holds both settings. Removing a repository drops
  its entry, in the settings file and on screen. Push always asks: it runs
  a Timber command, and every Timber command is shown before it runs.

## The Start from base and Sync base

The "Start from" field of New branch and Start work (issue 847) takes any
ref: a local branch, a remote branch, a tag, or a commit. Timber's
`new --base` takes only a branch or a full commit hash, refuses a tag and an
abbreviated hash, and does not fetch a remote base
(Coding-M8s/timber#337), so the app reads the text first and gives Timber
an exact name.

- **The words (`src/shared/base-ref.ts`).** Pure. `readBaseText` reads typed
  text against the refs (`parseBaseRefs` of `baseRefArguments`) and the
  remotes, in Timber's order for branches (`resolveBase`): a full hash, a
  full ref, `<remote>/<branch>` for a known remote, longest remote first,
  a local branch, a branch of exactly one remote, a tag, an abbreviated
  hash. A hash is looked up (`readHashBase`). The answer, `BaseRead`, has
  the `argument` Timber is given: `refs/heads/<branch>`,
  `refs/remotes/<remote>/<branch>`, or a full hash (a tag's commit). A
  remote branch with a known remote is a remote base even when it was
  never fetched. `remoteFetchStep` fetches one remote branch;
  `syncBaseSteps` and `undoSyncBaseSteps` are Sync base's commands, which
  the window shows before they run (`describeBaseStep`).
- **The main process (`src/bun/base-refs.ts`).** `read` runs only
  read-only Git: `for-each-ref`, `remote`, `rev-parse --verify --quiet
  --end-of-options` for a hash, `branchSyncArguments` for a local branch's
  upstream, and `worktree list --porcelain` with `status --porcelain
  --untracked-files=no` for where it is checked out and whether that
  checkout has uncommitted changes. `fetchRemote` checks the remote is one
  of the repository's and the branch name with `check-ref-format`, as
  Timber does, then fetches through the fetcher's turn (`fetchWith`).
  `sync` and `undo` run in the repository's turn: they read the branch,
  its upstream, and its checkout again, refuse when any is not what the
  shown commands named, or when the checkout has uncommitted changes, and
  then run the steps. Moving a branch no worktree has checked out uses
  `git fetch .` (fast-forward only) or `git branch --force`, which both
  refuse a branch in use in any worktree, never `update-ref`. A diverged
  branch's commits go to `backup/<branch>-<YYYYMMDD-HHMMSS>` first, made
  without `--force`, and Undo deletes it with `update-ref -d` only while it
  is at that commit. This is plain Git, as Pull is: Timber has no command to
  sync or back up a branch, and none of it creates, rebases, or removes a
  worktree.
- **The engine.** `readBase`, `fetchBaseBranch`, `syncBase`, and
  `undoSyncBase` are in the built handler set (`createEngineCore`), window
  only. The repositories contract suite runs `readBase` and the refusals of
  the other three on both engines; the contract scene has no remote, so
  their runs are tested on real repositories with a bare remote in
  tests/base-refs.test.ts. A move that fails after the backup was made
  deletes the backup again (`update-ref -d`, only at the branch's commit).
  A fetch of a remote base that fails for a branch fetched before lets the
  window go on from that fetch, as offline; `missing` says the remote has
  no such branch. Each of the three waits without a time limit
  (`REQUEST_TIME_LIMITS`). The mock acts all four out
  (`src/mainview/engine/mock-base-refs.ts`), with one tag, `v1.0.0`.
- **The window.** `useBaseRead` and `StartFromField`
  (`src/mainview/components/worktree-modes/start-from-field.tsx`) read the
  text once typing pauses, latest read only. `src/mainview/base-read-format.ts`
  words the hint, keeps Create off for a base that names nothing or is still
  being read (one Git could not read goes to Timber as typed), builds the footer's
  command (`newWorktreeCommand`), runs the fetch before `timber new`
  (`newWorktreeFrom`), and words Sync base and its toast. Sync base asks
  first when Pull asks (`confirmsPull`). A toast may carry one action
  (`Toast.action`), drawn by `Toasts`, which runs it and dismisses the toast;
  such a toast stays `TOAST_ACTION_MILLISECONDS`.

## Reporting outcomes

Every operation reports how it ended in the same way.

- **Toasts.** An operation that worked says so in a toast, for example
  "Added docs-site". The store holds the toasts and takes each one away after
  five seconds (`showToast` in `src/mainview/store/store.ts`); it can also be
  dismissed. A failure stays where the person can act on it. A toast can at
  most point there, with its own mark, as for a removal that failed in the
  background (see [removing a worktree](#removing-a-worktree)).
- **Closing a dialog.** Every `<dialog>` closes through `useDialogDismiss`
  (`src/mainview/components/dialog-dismiss.ts`): the dialog passes its own
  answer to Escape, and the hook returns `onCancel`, `onPointerDown`, and
  `onClick` to spread on the element, so Escape and a click on the backdrop
  always call the same function and keep its guards. The rule is pure and
  tested without a window: `onBackdrop` (on the dialog element itself,
  outside its box, so its scrollbar and a dialog over it are not the
  backdrop) and `backdropDismisses` (press and release both on the
  backdrop, nothing `busy`). Typed input does not count, by choice: a click
  outside closes the dialog with it. `busy` is set while a command or save
  runs, and through `OperationDialog`'s `busy` prop while Generate pull
  request's agent writes. tests/dialog-dismiss.test.ts also checks every
  `<dialog>` in `src/mainview` uses the hook and has no `onCancel` or
  `onClick` of its own.
- **Dialogs.** Every dialog that runs a Timber command is an
  `OperationDialog` (`src/mainview/components`) driven by a submission
  (`src/mainview/store/submission.ts`, through `useSubmission`). The command
  is shown before it runs. While it runs, the fields and buttons are
  disabled, a progress bar shows, the dialog cannot be closed, and a second
  submission does nothing. The submit button keeps room for "Running" and
  any `reserveLabels` (in `data-reserve`), and a `className` of "steady"
  with a class that sets `--steady-height` keeps the dialog one height with
  only its fields scrolling, and a failure or progress pinned under them. When it worked, the dialog closes and the toast
  shows. Done and Clean up merged are the exceptions: their removals are the
  store's (`removeWorktree`, `cleanUpMerged`), and Remove closes the dialog
  as they start. A Done failure is shown when its dialog is opened again
  from Details. When it failed, the dialog stays open with the failure, ready for a
  correction and a retry. Closing gives the keyboard back to the control
  that opened the dialog, such as a worktree row, when it is still in the
  window and enabled. When it is not, as after a removal, the Done dialog
  puts it on the repository's first worktree row (`focusFirstWorktree`).
- **Failures.** A failed Timber command is always shown by
  `TimberFailureDetails`: the diagnostic, and a details area, closed at
  first, with the command and what it printed. The data is `TimberFailure` in
  `src/shared/model.ts`, which `failureOf` makes from a run of the helper
  above.
- **Trying it.** In `bun run dev:web` the "+" on a repository opens the New
  worktree dialog against the mock engine, which acts out `timber new` and
  `timber open` and runs nothing; `timberMock.endCommands` below chooses how
  they end. In `/work/timber` the mock has a few branches without a worktree
  to open. Done in the workspace header's More menu opens the Done dialog,
  which the mock engine acts out as well. Adding `?feedback=demo` to the address still shows the older
  sample dialog. The desktop app never loads that one.

In `bun run dev:web` the browser console has `timberMock` for acting out the
main process: `timberMock.setRepositories(list)`,
`timberMock.announceChange("/work/timber")`, `timberMock.attention()` (what
the interface last said through `attend`; the mock watches nothing),
`timberMock.endFetches("offline")` (or `"authentication"`, `"failed"`, and
`"fetches"` again) to choose how Fetch now ends (the mock fetches nothing in
the background; a repository with `nothingToFetch`, such as the exported
`sampleLocalRepository` that tests add, always answers `nothing-to-fetch`,
and a publish or an opened remote branch takes the flag away), `timberMock.forcePush("/work/timber", "main")` to act out a
fetch that found that branch's upstream rewritten, and
`timberMock.seenForcePushes()` for what the interface said was seen,
`timberMock.failReads("Git is busy")` (pass `null` to let reads work again),
`timberMock.failTimber("/work/timber", "Not a Git repository: /work/timber")`
to make Timber fail on one repository (`null` again to undo), and `timberMock.pickFolder("/some/folder")` to choose what "Add repository"
picks (`null` acts out a closed picker).
`timberMock.endCommands(ending)` chooses how `timber new` and `timber open`
end from then on: `"succeeds"` (the start), `"refused"` (Timber refuses before
anything is created), `"ambiguous"` (Timber finds several matches for what
was typed and lists them), `"stops-after-create"` (the worktree is created,
then Timber stops before setup), `"setup-fails"` (the worktree is created,
and its setup script then fails in the setup session), or `"no-result"`
(exit code 0 and no result file). Every mock repository has a pretend setup
script, so a worktree Timber creates always gets a setup session. A name whose
branch is already checked out is refused whatever the ending, and so is text
for `timber open` that matches no worktree and no listed branch. As Timber
does, `timber open` saves the base asked for, else `origin/main`, for a
worktree it creates, refuses the local branch itself as `--base`, and
refuses `--base` for a worktree that is already there.
`timberMock.endRebaseResults(ending)` chooses how `timber rebase` ends from
then on: `"rebased"` (the start), `"up-to-date"`, `"conflicts"` (two sample
paths, one with a space), `"refused"`, `"failed"`, or `"no-result"` (exit
code 1 and no result file). A worktree with modified or untracked files is
refused whatever the ending, as Timber does.
`timberMock.endSyncActions(ending)` chooses how sync actions end from then
on. For Pull: `"pulled"` (the start), `"fetch-failed"`, `"diverged"`, or
`"local-changes"`; a branch that is ahead is refused as diverged whatever
the ending. For Push: `"pushed"` (the start), `"push-up-to-date"`,
`"remote-moved"`, `"offline"`, or `"sign-in"`, with Timber's wording; a
branch that is behind is refused as moved on whatever the ending.
`"failed"` decides both. In `/work/timber`, `main` offers Pull and
`feat/github-issue-lookup` offers Push.
`timberMock.endPullRequestResults(ending)` chooses how `timber pr` ends from
then on: `"created"` (the start), `"created-reviewer-failed"` (the first
reviewer cannot be requested, with Timber's wording), `"exists"`,
`"refused"`, `"failed-login"`
(nothing pushed), `"failed-after-push"` (the branch was published), or
`"no-result"` (exit code 1 and no result file). An empty title, or a
reviewer that is not a login or `org/team` (an Atlassian account ID in a
repository on Bitbucket), is refused whatever the ending.
Created and exists show the pull request on the next read, with the
reviewers requested (by display name on Bitbucket). Who can review answers
from samples by repository: `/work/timber` on GitHub with code owners,
`/work/api-server` with teams it may not read, `/work/billing` on
Bitbucket with a default reviewer and two people of one name,
`/work/storefront` offline with its code owners, and `/work/docs-site` on
neither host. `timberMock.setReviewers(worktreePath, lookup)` changes one
(`null` for the sample), and `timberMock.holdReviewers()` and
`timberMock.releaseReviewers()` hold every read until released, as a slow
host would. `timberMock.setHeadSubject(path, subject)` sets a worktree's last
commit subject (`null` for none); until then it is "Work on <branch>".
`timberMock.setBranches("/work/timber", list)` replaces the branches offered
for picking (`null` acts out a list that cannot be read).
`timberMock.failLayoutSaves("disk full")` makes saving the layout fail
(`null` again to undo).

## The shell and the saved layout

The window is a title bar over a sidebar and a workspace
(`src/mainview/components`). The words and keyboard rules of that frame are
pure functions in `src/mainview/shell.ts`.

The window never scrolls, only panels inside it: `#root` is positioned with
`overflow: clip` and `html` takes no wheel, so a box that sticks out of a
panel cannot make the page taller than the window, and each panel that
scrolls is the positioned box of its own hidden labels (as decided in
[docs/decision-window-never-scrolls.md](decision-window-never-scrolls.md)).

The window also picks the panel every mouse wheel event scrolls, instead of
the browser engine (`routeWheels` in `src/mainview/wheel-routing.ts`, issue
889, as decided in
[docs/decision-wheel-routing.md](decision-wheel-routing.md)): the panel
under the pointer, else the one in focus; while a dialog is open, only a
panel in the dialog; and a panel at its end keeps the wheel. Where the
engine would scroll the same panel, with no dialog open, the window lets it
(issue 902): WebKitGTK can draw a panel a script scrolled away from where
the pointer acts. A part that scrolls on its own, such as a terminal,
cancels the event it used and is left alone.

- **Title bar.** The logo, a breadcrumb of the selected repository and
  worktree, and the command palette button. The side panel's views open
  from its rail (see "One side panel, five views").
- **Sidebar.** The filter, Refresh, and New group, one collapsible section per
  repository with a "+" for a new worktree and a More menu, the repository
  groups, "Add repository" after the list, and the Settings cog fixed at the
  bottom. Its edge is a resize handle: drag it, or
  focus it and use the arrow keys, Home, and End. The width stays between 200
  and 480 pixels, and never above half the window.
- **Workspace.** A header for the selected worktree and its tabs as one tab
  list: Workspace and Pull request, and Review for a reviewed branch
  (`visibleTabs`). The arrows, Home, and End move between tabs. Workspace
  holds the panes, whose tabs are the sessions' chips and the open file and
  diff tabs (see [File and diff tabs](#file-and-diff-tabs)). Which tab
  shows is in the store and is not remembered between runs.
- **On screen** (issue 798). `onScreen` in `src/mainview/on-screen.ts` is
  the one answer to what the main pane shows: `board`, `arena`, `session`,
  `file`, `diff`, `worktree` (the selected worktree with nothing more
  specific: its Pull request or Review tab, or a Workspace tab whose chosen
  chip sleeps or that has none), or `none`. It reads `tab`, `main`, the
  selection, and the shown doc and chip, so a board or a dashboard covers
  every tab. A caller that asks what is visible switches on its kind, or
  reads `worktreeShown`, `workspaceShown`, `sessionShown`, or `boardShown`
  from it, and pure helpers such as `diffFindKey` and `takesFileStepKey`
  take the value instead of the state it comes from. Only a check of which
  tab is chosen, such as the tab strip's highlight or waking a chip on
  select, reads `state.tab` itself.
- **Command palette.** The title bar button, and Ctrl+Shift+P (Cmd+Shift+P on
  macOS, or the key set in Settings, Shortcuts), open the palette: a `{ kind: "palette" }` dialog in the store, drawn
  by `CommandPalette.tsx`. `PaletteShortcut` listens on the window in the
  capture phase, and a drawn terminal lets the chord through, so it works
  from any focus. It opens only when no other dialog is open. What it lists
  and how typing narrows it are pure functions in `src/mainview/palette.ts`:
  the actions first (New worktree, Open existing branch, Fetch now, Rebase,
  Done, Open in editor, Open terminal, Start each saved agent, Redraw
  terminal while a session's terminal shows, Show next
  session that needs you or is done, Clean up merged for each repository
  and for each group that qualifies,
  Show or hide chops and Run a chop while chops are in use, Show or hide
  files and changes, Collapse all folders while the files show, Settings,
  Add repository), then every worktree of every available repository. An entry's optional `shortcut` comes from the same
  function as that feature's tooltip, so it follows the platform and a key
  set in Settings. Matching is
  case-insensitive and fuzzy over the label, the branch, the folder name, and
  the repository name, and shows at most 50 entries so hundreds of worktrees
  stay quick. Actions that need a worktree apply to the selected one and name
  it. An action that cannot run is listed with its reason, using the same
  words and rules as its button, and Enter does nothing on it.
  `palette-run.ts` does the choosing through the store methods the buttons
  call, so the palette adds no second way of doing anything. "Open existing
  branch" is the New worktree dialog opened on its Existing branch mode
  (`mode: "existing"`), and "New arena (Beta)" the same dialog on its Arena
  mode (`mode: "arena"`). The "+" and the Settings cog only ask: each puts a
  `DialogRequest` in the store (`openDialog`), and the New dialog or the
  Settings dialog is what answers it.
- **Next session that needs you or is done.** Ctrl+Shift+J (Cmd+Shift+J on
  macOS), the title bar's "2 need you, 1 done", and the palette's "Show next
  session that needs you or is done" all call the store's `jumpToWaiting`,
  which shows the session as a click on its notification does
  (`revealSession`). The orders are the interface's own, kept in `update()`
  in `src/mainview/store/store.ts`. `waitingOrder` (`withWaitingOrder` in
  `src/mainview/waiting.ts`, whenever `terminals` changes): sessions join at
  the end as they move into Needs you and leave when they move out, close,
  or exit, so the one that has waited longest is first. `finishedOrder`
  (`withFinishedOrder`, on every update, at once when neither the sessions
  nor what is on screen changed): a session joins at the end as it moves
  into Done, unless it is on screen then. Done stays until the program
  reports something else, so it also leaves once it was on screen and no
  longer is, and joins again only when it finishes again. On screen means
  shown in the window, focused or not, as for a chip's unseen mark, so one
  that finishes in a window behind another never joins. This is not the
  rule for a seen status (below), which needs a focused window. No clock is kept and
  the Engine has no part in it, so after the window reloads, sessions
  already waiting or done are in the order they started. `waitingSessions`
  and `finishedSessions` keep only those whose worktree the list has, and
  `sessionsToVisit` puts every Needs you session before every finished one;
  the counts, the palette, and the key all read them. A press goes to the
  session after the one on screen when that one is in the list, wrapping
  around, or else to the first. A finished session on screen stays in the
  list until the person moves on, so presses go on from it. With none
  listed, while a dialog or the quit question is open, or while Timber is
  not ready, it does nothing and the title bar shows nothing.
  `WaitingShortcut` listens on the window in the capture phase and always
  takes the chord from the page (`handleWaitingKey`), a held one jumping
  once, and a drawn terminal never passes it to its program, even with none
  listed, since Ctrl+J would reach it as a new line. The title bar says "1
  needs you" or "2 need you", a sentence, where a collapsed header's summary
  keeps "2 needs you", and its accessible name joins the parts with a comma.
  Not verified that a desktop webview leaves Ctrl+Shift+J to the page.
- **Working agents** (issue 561). The main process stamps each session
  with `workingSince` (`src/shared/terminal.ts`), the time its status, as
  `alertStatus` tells it, became Working: `withWorkingSince` in
  `src/shared/session-status.ts` runs in `changed()` of
  `src/bun/terminals.ts`, the one place a session changes, on the
  injectable clock (`now`), keeping the time while it stays Working and
  dropping it once it stops. As a spell of Working ends, its length is added
  to `worked`, so a phone can say how long an arena's attempt worked (issue
  920). The mock engine stamps the same way. The field
  rides on `TerminalSession`, so the RPC schema needs no change. The window
  keeps no order of its own, unlike `waitingOrder`: `workingOrder` in
  `src/mainview/working-agents.ts` sorts the running agent sessions, and
  the Terminal chips with a typed agent (`typedAgentName`, issue 693), that
  are Working by `workingSince` (one with none after, ties in start order),
  and `workingSessions` in `src/mainview/store/state.ts` keeps those whose
  worktree the list has, so the order and the times hold after a reload.
  `workingAgents` adds each one's repository name and branch for the menu
  and the palette. The title bar's `WorkingAgents` component
  (`src/mainview/components/WorkingAgents.tsx`) draws the button and its
  menu, reusing the "+" menu's closing and focus helpers from
  `TerminalPanel.tsx` and `menuIndexAfterKey`, and ticks once a second
  only while the menu is open. Choosing an entry, and the palette's "Go to
  agent:" entries (`show-session`), call `revealSession`; Ctrl+Shift+M and
  "Show next working agent" call the store's `jumpToWorking`, which shares
  `jumpToWaiting`'s guards and cycling (`jumpToNext`). `WaitingShortcut`
  hears both keys, and `terminalLeavesToApp` always leaves `next-working`
  to the app. The browser build starts with sample agents
  (`browserSampleAgents` in `src/mainview/engine/mock-sample-agents.ts`,
  the `sampleAgents` option of `createMockEngine`), which the mock leaves
  out of the save at quit (`leaveOutOfSave`) so a reload starts them
  afresh. Not verified in the desktop window.
  A typed agent (issue 693) needs no change to the order, the selectors,
  the menu, or the shortcut: `isWorkingAgent` accepts it, and only
  while the main process's foreground watch keeps its `typed` mark. When
  the watch sets, changes, or clears the mark, `markTyped` in
  `src/bun/terminals.ts` applies
  the records' prompt rule (a `prompt` event: working, blocked, and idle
  end; done and error stay) and sends the records again, so Working and
  `workingSince` end with the agent and a later typed agent does not
  inherit a stale Working. An agent that gives the terminal to a program
  of its own, such as an editor, loses its Working until it reports again;
  the same agent run again within one poll keeps the mark and is not seen
  as new. The mock's pretend typed agent mirrors this: a
  line it hears reports Working, `done` reports Done, and `exit` ends the
  transient records. The palette's "Go to agent:" entry and the menu entry
  add the agent's name for a typed agent. Other agent-only rules, such as
  the fetch after an agent's turn (`agentTurnEnded`), sleeping, the
  arena, and the phone, still read `kind === "agent"` only.
- **Bringing a session's row into sight.** `revealSession` in
  `src/mainview/store/store.ts`, which every jump to a session goes through
  (the next session that needs you, a notification click, a session just
  started or sent a prompt chop or a review), also makes its worktree's
  sidebar row visible (issue 524). It works out a layout with `revealRow`
  in `src/shared/layout.ts`: the repository taken out of `collapsed`, each
  group of `groupChainOf` taken out of `collapsedGroups`, and the parent
  from `agentListHolding` added to `openAgentLists`, the same layout when
  nothing hid the row. It goes out in the same `update` as the selection,
  so the sidebar draws both at once, and is saved as any layout change is.
  It also calls `wantSidebarReveal` in `src/mainview/sidebar-reveal.ts`, a
  wish kept outside the state, as `src/mainview/terminal-focus.ts` keeps
  the keyboard's. After each draw, before it is painted
  (`useLayoutEffect`), the sidebar calls `revealWishedRow` with the
  selected worktree: the wish scrolls the selected row
  (`.row-item.selected[data-worktree-path]`) with
  `scrollIntoView({ block: "nearest" })` and is used up; it waits while
  the row is not drawn yet, and is dropped once another worktree is
  selected or while a typed filter hides the row. Before the transcripts
  are read, an agent worktree's row is at the top level; when
  `refreshAgentParents` then moves the selected row into a list and opens
  it, it asks for the scroll again, so the row stays in sight. `select`,
  which a plain click on a row calls, asks for nothing.
- **Chops panel.** `src/mainview/components/ChopsPanel.tsx`, with its
  words and key in `src/mainview/chops-panel-format.ts`. It is one of the
  side panel's views; the others are [the file explorer](#the-file-explorer),
  [the Changes view](#the-changes-view), and the Bots view, and what they share (the frame,
  the keyboard as the panel shows, switches, and hides, and its edge) is in
  `src/mainview/components/SidePanel.tsx`; see "One side panel, five views" below.
  Its rail button (`aria-pressed`) calls `toggleSidePanel`, and Ctrl+Shift+K
  (Cmd+Shift+K, or the key set in Settings, Shortcuts) `toggleChopsPanel`, which asks
  the store and moves the keyboard: shown by the key, the panel takes focus
  and remembers what had it; hidden while focus is inside it, focus goes
  back there, or to the Chops rail button. Focus elsewhere stays where it is,
  and a panel shown from the saved layout at start takes nothing. The
  store knows nothing of focus. Its Close button only hides it. What it
  shows is `chopsPanelModel` in `chops-panel-format.ts`, pure: the counts
  of each kind, the rows of the tab that match the filter (`chopMatches`,
  name or text, ignoring case), what a tab says when it lists nothing, and
  the footer. Its chops are the selected worktree's repository's, or, with
  none selected, the ones last read, as in the palette. Whether a row can
  run is `chopBlockedReason` in `palette.ts`, the palette's own rule, so the
  two agree: no worktree selected, the folder missing, being removed, or,
  for a command, a session already starting. The buttons use
  `aria-disabled`, not `disabled`, so the keyboard stays on them while a
  session starts, and name the chop's text and the footer with
  `aria-describedby`; a double click chooses once, so a prompt is not sent
  twice. The text is a tab stop, so a long one that scrolls can be read by
  keyboard. A click
  calls `runChopIn` in `palette-run.ts`, the palette's own path, which
  selects the worktree and shows the Workspace tab (not for Copy) and calls
  the store's `runChop`. The tab and the filter are the component's state
  and are not remembered.
  Making, changing, and deleting the person's own chops in the panel use
  the pure rules in `chop-format.ts`: `chopsWithSaved` and `chopsWithout`
  take what is saved when the save starts (`store.getState()`), keep the
  edited chop's place, and check names, text, limits, and the whole list as
  `readPersonalChops` will; `chopTargetOf` maps a listed row to its saved
  chop by group and name, and is null for a repository file's chop. The
  panel saves through `savePreferences({ chops })`, the Settings path, so
  there is no engine capability of its own and the main process checks it
  again; it then reads the listed repository's chops again, which
  `ChopsKeeper` does not do with no worktree selected. The form, a view of
  a file chop, and the delete question are drawn by `ChopEditor.tsx`, in
  place of the row or above the list. The form's Sound field and the file
  chop view's are `SoundPicker.tsx`, the picker Settings, Notifications
  uses, whose Play previews through `playSound` and whose Choose file asks
  `chooseSoundFile`; an answer that comes after the form or view closed is
  dropped. The file chop view saves its sound at once through
  `savePreferences({ fileChopSounds })`, from what is saved when it starts,
  one save at a time, with the picker off while it waits or while saves are
  blocked, then reads the listed chops again; `ChopsKeeper` reads again
  when `fileChopSounds` changes too. What is open is kept in the panel's
  module, as the focus return is, so it survives the panel being hidden.
  A row's menu is the worktree menu (`WorktreeMenu`), opened by right
  click, its actions button, or Shift+F10 and the menu key, handled as a
  key as the worktree row does. Saves are blocked while
  `preferencesProblem` is set, since the window then holds the defaults.
  Favorites and order: the pure rules are in `src/shared/chop-order.ts`.
  A repository's `ChopArrangement` is two lists of names, `favorites` and
  `rest`, each top to bottom, matched ignoring case, since a merged list
  has each name once whatever its kind; one order serves both tabs.
  `arrangeChops` puts the favorites first, then the rest, then chops
  neither names in listed order. `placeChop` puts one chop in a part,
  before a chop or at the part's end, and keeps names not listed now (a
  damaged file, a deleted chop) after the listed ones while there is room
  (`CHOP_ORDER_LIMIT`). `stepChop` is Alt+Up and Alt+Down: the chop takes
  the place of the row shown next to it in its part, so the other tab's
  chops and rows hidden by the filter keep theirs, and a step never stars
  or unstars. `chopDropPlace` in `chops-panel-format.ts` turns a pointer
  position into a place, with the "Other chops" heading, or the drop zone
  while no favorite shows, as the line between the parts.
  `chopsPanelModel` arranges the rows from `shownChopOrder(state)`. The
  panel saves through the store's `saveChopOrder`, which shows the new
  order at once as `chopOrderAim` and calls `savePreferences({ chopOrder
  })`, so quick moves build on each other; a failed latest save shows the
  saved order again, and the live region says why. After a move, focus is
  sent back to the same control of the row (`data-chop-handle`,
  `data-chop-star`, `data-chop-run`, and the like), since React draws a
  moved row anew. A rename keeps the chop's place and star: the panel's
  form and Settings, Chops each find their renames (`chopRenames`, and
  `chopsSectionRenames` by row key in Settings) and save
  `renameInArrangements` of the order on screen in the same save as the
  chops. All renames apply at once, so two chops that swap names swap
  places. The renamed chop is the one listed under its new name, so a
  place that name held before (a deleted chop's, or the file chop's it now
  overrides) is dropped; a chop for every repository is left alone where
  a chop for that repository has its old or new name, since that one is
  listed there. Until the chop list is read again under the new names,
  the store's `chopRenaming` (set by `noteChopRenames` before the save,
  with the list shown then) lets `chopsPanelModel` find the renamed chops'
  places by their old names (`listedChopArrangement`), so a row does not
  jump, and a move made in that time is saved under the new names; a
  failed save lets the renames go. Whether a chop for every repository is
  held back by one for a repository is judged from the list as it will be
  saved. A press on a handle ends on any release of its pointer in the
  window, on lost capture, or on Escape, which a window listener hears
  while a drag is live. While a drag is near the top or bottom of the
  panel's list, or past it, a frame loop scrolls the list by
  `chopsDragScroll` in `chops-panel-format.ts` (up to 12 pixels a frame
  within 32 pixels of the edge, faster nearer it) and works out the drop
  place again, until the pointer leaves the edge or the list can scroll no
  further.
  The live region ends every other message with a no-break space, so the
  same words said again are heard again, and only the latest move's save
  failure is said, since a later save holds the earlier change.
  `ChopsShortcut` listens on the window in the capture phase and takes the
  key only when it acts (`takesChopsPanelKey`): with chops off, a dialog
  or the quit question open, or Timber not ready, the key goes on to the
  page, and a drawn terminal passes it to its program then too.
  `chopsEnabled` in `src/mainview/store/state.ts` is the one gate: the
  `useChops` preference and a ready Timber. The button, the panel, and
  every chop shortcut, the chop search's too, ask it. Everywhere else the
  window offers chops (the palette, the "+"
  menu and the empty pane's buttons, "Insert chop") reads them through
  `offeredChops`, which has none while `useChops` is off, and `runChop`
  and `insertChop` in the store do nothing then. The list is still read,
  so turning chops on shows it at once.
- **Chop search.** Ctrl+Shift+T (Cmd+Shift+T), or the key set in
  Settings, Shortcuts, opens a `{ kind: "run-chop" }` dialog, drawn by
  `RunChopDialog.tsx` on the palette's frame and classes, with the chops
  panel shown or hidden. `RunChopShortcut` listens on the window in the
  capture phase and takes the key only when it acts (`takesRunChopKey`):
  chops in use and no other dialog or the quit question open, or its own
  dialog open, which the key closes (`toggleRunChop` in the store). A drawn
  terminal passes the key to its program otherwise. What it lists is
  `runChopModel` in `src/mainview/run-chop-format.ts`, pure, over the
  chops the panel lists (`chopsPanelModel`'s `arranged`, favorites first in
  the panel's order), with the panel's empty, reading, and failed states.
  `findChops` ranks them: tiers by where the query matched (a name that
  has it as one piece, a name with its letters in order through the
  shared `fuzzy` (`src/mainview/fuzzy.ts`), the whole text that has it as one piece, the first
  line with its letters in order), then the repository's last chop, then
  favorites, then the match's score, then the panel's order. A long
  prompt is never matched letter by letter beyond its first line, which is
  what a row shows. The last chop is `lastChops` in the store, set by
  `runChop` for any path once chops are in use, by primary checkout, and
  kept until the app closes. Each row is blocked by its own kind
  (`chopBlockedReason` with `chopAction`). Enter calls `runChopIn`, the
  panel's and the palette's path; Ctrl+Enter or Cmd+Enter swaps the list
  for a text box with the chop's text, and Enter there passes the edited
  text, when it differs, to `runChop` as `text`. Escape is the dialog's
  `cancel`: back to the list from the text box, closed from the list. A
  key while an input method composes runs nothing. Tab and Shift+Tab move
  the kind chip through All, Commands, and Prompts, said in a live region.
- **Sidebar side.** The sidebar sits on the left or on the right, as chosen
  in Settings (see [preferences](#preferences-and-the-settings-dialog)). The
  window has no control for it. On the right the body is drawn workspace,
  edge, sidebar, in that order in the page itself, not by CSS, so Tab reaches
  the parts in the order they are seen. Each part keeps its key, so moving
  the sidebar keeps its React state, such as the filter. The browser still
  moves the parts in the page, which resets their scroll position, and
  would reload a frame inside one. On the right the edge
  follows the pointer the other way, and the arrow pointing at the workspace
  widens the sidebar (`sidebarWidthAfterKey` and `sidebarWidthAfterDrag` in
  `shell.ts`). Home and End still mean the narrowest and the widest. In the
  narrow layout, where the parts are stacked, a sidebar on the right goes
  below the workspace.
- **Long names.** The breadcrumb, the group headers, and the workspace header
  cut a long name short and carry the whole name in their `title`.
- **The saved layout.** The sidebar width, the collapsed repositories, and the
  dismissed setup prompts (see [first-run setup](#first-run-setup)), each
  repository named by the path of its primary checkout, the folded
  repository groups (`collapsedGroups`, by group id, written only once one is
  folded), the open lists of agent worktrees (`openAgentLists`, by the
  parent worktree's path, written only once one is opened; never pruned, as
  with `uncommittedChanges`, so a worktree made again at the same path
  opens its list again), the pinned worktrees (`pinnedWorktrees`, by the
  path of each repository's primary checkout, each worktree by its path,
  written only once one is pinned; issue 848), the sidebar's Filters menu
  (`sidebarFilters`, written only while one is on), and whether the side panel shows, its width, and whether it shows
  the chops or the files (`chopsOpen`, `chopsWidth`, and `sidePanel`, each
  written only once it differs from its default), are
  the `layout` part of the
  settings file (`Layout` in `src/shared/layout.ts`). The interface never
  keeps them itself: it reads them once through `loadLayout` and hands the
  whole layout to `saveLayout`. A file without a `layout` part is valid and
  means the defaults. A `layout` part that cannot be read falls back to the
  defaults part by part and never makes the file count as damaged, so it
  cannot cost the repository list.
- **One holder of the file.** The repository list and the layout save through
  the same `SettingsHolder` (`src/bun/settings.ts`), one change at a time,
  each building on what the last one saved. Removing a repository also
  forgets its collapsed group and its dismissed setup prompt.
- **When it is saved.** Collapsing or opening a group, and showing or
  hiding the chops panel, save at once. A resize
  shows at once and saves when the drag ends or the key is let go, never
  while it moves. One save runs at a time, and saves asked for meanwhile share
  one follow-up save of whatever is on screen by then.
- **When saving fails.** The window stays as the person arranged it. One note
  at the bottom of the sidebar says that the layout could not be saved and
  why, until it is dismissed or the next save works. It is not a toast, and
  repeated failures do not add more notes.

## The saved window

The window opens where it was and as large as it was when the app last ran.
This is the main process alone: the interface has no part in it, so it is
not in the `Engine` contract.

- **Where.** The `window` part of the settings file (`SavedWindow` in
  `src/shared/window-frame.ts`): the frame of the window in its normal state
  and whether it was maximized. A file without it is valid and means the
  default window, 1280 by 820. A part that cannot be read, or a size below
  480 by 320, also means the default and never makes the file count as
  damaged.
- **When it is saved.** Electrobun reports every move and resize. The window
  is read once it has been still for 400 milliseconds, never while it is
  dragged, and again when the app quits (`src/bun/window-memory.ts`). It
  saves through the same `SettingsHolder` as everything else, and a save
  that fails is only a warning in the log.
- **Maximized and full screen.** Both report the frame they fill, so the
  frame from before is kept, and the window goes back to the chosen size
  when it leaves that state in a later run. Maximized is remembered and
  asked for again on start, once the window is shown: on Linux a window
  maximized while still hidden opens at its normal size while counting as
  maximized, so the maximize button had to be pressed twice. Full screen is
  not remembered.
- **Displays change.** Before the window opens, the saved frame is moved,
  and shrunk when it has to be, until it lies within the usable area of the
  display that shows most of it (`fitWindowFrame`). A window saved on a
  display that is gone opens on the primary one.
- **No creep.** A window can land a pixel or two away from the frame it was
  opened with, as it does through XWayland with a fractional scale. A change
  of two units or less in every part is not remembered, so the window does
  not move a little further with every run.
- **Tiling.** A tiling window manager sizes the window itself. The app then
  remembers that size, and asking for it on the next start changes nothing.

## Preferences and the Settings dialog

The app's own settings, such as the side of the sidebar, are chosen in the
Settings dialog and kept by the app. They are never Timber's configuration.

- **Where.** The `preferences` part of the same settings file
  (`Preferences` in `src/shared/preferences.ts`), saved through the same
  `SettingsHolder` as the repository list and the layout
  (`src/bun/preferences.ts`). A file without it is valid and means the
  defaults. A part that cannot be read falls back to its default and never
  makes the file count as damaged. The Fetching part keeps a readable
  "background fetching off" even when its interval cannot be read, so a
  file that says off never turns fetching on. The Pull part takes its
  default, asking everywhere, when any of it cannot be read, so a damaged
  file never skips the Pull dialog. A part this version does not know is left
  out, so it is lost on the next save, for example after going back to an
  older build.
- **One table.** Every preference is one entry in `PREFERENCE_PARTS`, which
  says how it is read, compared, and written. Reading the file, merging a
  change, comparing, and writing all go through it, so a new preference
  cannot be left out of one of them.
- **Kept apart from the layout.** The layout is saved whole and often,
  starting from the defaults when the person changes it before it was read.
  Preferences change only when a section is saved, so they are not part of it.
- **Saving.** `savePreferences` sends only the preferences one section
  changes. The main process merges them with what was saved last, in turn
  with every other change to the file, so one section's Save never undoes
  another's. The answer carries every preference as saved, and the store
  shows what the engine answered, never what it asked for. A change with a
  part that cannot be read saves nothing and is a failure that names it. A
  failed save changes nothing on screen. Each save is a latest read until a
  newer answer is shown (`src/mainview/store/latest-read.ts`), so an older
  answer that arrives last never replaces a newer one.
- **The dialog.** `src/mainview/components/SettingsDialog.tsx`, opened by the
  cog with `{ kind: "settings" }`, or at one section with `section`. The
  sections are listed down the side, in the order of `SETTINGS_SECTIONS`
  (`src/mainview/store/state.ts`), named in `SETTINGS_SECTION_LABELS`
  (`shell.ts`), and each is one entry in `SECTION_VIEWS`. Focus starts on the
  section that shows. Every section stays mounted and only the chosen one
  shows, so what was typed in one is still there after looking at another.
  Each section is a `SettingsSection` with a Save of its own, as the design
  asks. Save is marked unavailable, not disabled, until something differs
  from what is saved, so focus stays on it after a save. What is applied
  changes when the save worked, without a restart. While a section saves,
  Close, Escape, and the other sections do nothing, so its answer is never
  lost. A failure stays in the section with the reason and what was chosen,
  ready to save again. Saved preferences that could not be read on start are
  reported at the top of the dialog. Nothing in the dialog runs Timber, so it
  has no command footer.
- **The search.** The field at the top of the list (issue 660) searches
  `SETTINGS_SEARCH_ITEMS` in `src/mainview/settings-search-format.ts`: what
  each section shows, a setting's label or a group's heading, each with the
  heading of the group it is in. An item may also carry `keywords`, other
  words it is found by but that are not shown or marked, as Agent status is
  found by "needs you" and "working" (issue 783). A new setting adds its label there;
  `tests/settings-search-browser.test.ts` fails on a heading, label, or
  switch a section shows over the mock engine that the list leaves out,
  and on a listed label no section shows, apart from those it names as
  shown only in another state. `settingsSearch` matches by the words of
  `wordsOf` (`src/shared/issue-search.ts`), case ignored, every word found,
  and answers null while nothing is typed. The dialog's part is in
  `SettingsDialog.tsx` (`useDialogSearch`) and
  `components/settings/SettingsSearch.tsx`; a picked result is found in its
  section's panel by `src/mainview/settings-search-target.ts`, by its group's
  heading first, then its label's own text, so a label two groups share is
  found in the right one, and it gives the keyboard to the label's control,
  a choice's chosen option, or the first control in the group. While only
  its group shows, such as while Timber reads, a `MutationObserver` waits
  for the label until a key or the pointer is pressed in the dialog.
  Ctrl+F is heard by a window listener in the capture phase, so it works
  while a saving section's fields are disabled; `takesSearchFocusKey`
  leaves it to a shortcut field and to a dialog shown over Settings.
  Escape in the field with text typed is kept from the dialog by the
  field's key handler, which prevents the key's default, the dialog's
  cancel; the dialog closes only through the shared rule
  (`useDialogDismiss`), as every dialog does. A link from one section to another (`SettingsLinks`)
  clears the search, so the full list is back and the section's entry can
  take the keyboard. The pure parts (`applySearchKey`,
  `takesSearchFocusKey`, `searchKeyPlace`, `followPick`) are unit tested,
  since the browser test's coverage does not reach Fallow.
- **Sections today.** Layout: the side of the sidebar, left by default,
  the side of the side panel and the order of its buttons (`sidePanelOrder`,
  issue 832), both saved at once,
  where the title bar's agent status shows (`agentChipsPlace`, `"right"`
  by default, issues 783 and 887; `TitleBar` draws the waiting button and
  `WorkingAgents` after the breadcrumb in both; for `"after-name"` the
  breadcrumb fits its text (`.breadcrumb-fit`, a grid whose columns share
  the room evenly when the names do not fit) and `.titlebar-space`
  after the chips takes the free space, so they sit right after the
  branch; a saved `"left"`, the old Top left, is salvaged as
  `"after-name"`), where the plan limits show, "Show ignored files" (`showIgnoredFiles`, on
  by default; see [the file explorer](#the-file-explorer)), the zoom
  (see [interface zoom](#interface-zoom)), "Review text size"
  (`reviewTextSize`, issue 663; see "The Review tab" under
  [pull requests](#pull-requests)), "Show the new worktree after
  Start work" (`focusAfterStartWork`, on by default, issue 701; see
  Start work's Afterwards under the issues board), "Copy text when it is
  selected" (`copyOnSelect`, on by default, issue 415), and under it "Copy
  text when it is selected in file tabs" (`copyOnSelectInFiles`, off by
  default, issue 997, disabled while `copyOnSelect` is off; see "Copy,
  paste, links"). Theme: the colors (see
  [themes](#themes)).
  Editor: the editor that "Open in editor" starts (see
  [opening a worktree in an editor](#opening-a-worktree-in-an-editor)),
  and "Show who last changed the cursor's line" (`showLineBlame`, on by
  default, issue 856, saved at once by `LineBlameGroup`; see "Who last
  changed a line" under the file viewer).
  Agents: the coding agents the "+" menu starts (see
  [agent sessions](#agent-sessions)), and the Agent reviews group (issue
  775, `agentReviews`): "Agents write reviews as Timber reviews", on by
  default, and "Publish agent reviews without asking", off by default and
  disabled while the first is off, each saved as soon as it changes
  (`AgentReviewsGroup.tsx`). They are app-wide, so they sit here rather
  than in Repository's Reviews group; new sessions get them as variables
  (see "How agents review" under Timber in sessions and the agent skill),
  and a saved value that cannot be read whole takes the defaults.
  Chops: "Use chops" (`useChops`, on by
  default), "Play each chop's sound" (`playChopSounds`, on by default), and
  the person's saved commands and prompts (see [chops](#chops)); each
  switch saves with the section's Save, on its own
  while the rows are as saved (`chopsSectionChange`), so it never waits on
  rows nobody touched; with a changed row that cannot be saved, nothing is
  saved until the row is fixed or removed. Shortcuts: every app shortcut
  (`shortcuts`, by id, only a key that differs from the default, as
  "Ctrl+Shift+L" or "Ctrl+T"; see `src/shared/shortcuts.ts`): the palette, the next
  session, the session chips, the files, the changes, the two chop
  shortcuts, which `ShortcutsSection.tsx` leaves out while "Use chops" is
  off, and New worktree, a new terminal session, a new agent session, and
  Settings (issue 446). A shortcut can have no default key
  (`DEFAULT_SHORTCUTS` null, the agent session's): `shortcutChord` and
  `shortcutKeys` then give null or undefined, overloaded so a shortcut
  with a default still gives a chord, and `resetShortcut` gives it none
  again. A chord can also be Ctrl and a comma, read by `event.key` without
  Shift. The four new keys live in `src/mainview/workspace-keys.ts`:
  `workspaceShortcutOf` says which a press is and whether the window takes
  it (no quit question, and no dialog open but the one the key opens), and
  `workspaceShortcutEntry` finds the palette row it runs, or none when it
  cannot run now, so the key does what the row does through
  `runPaletteEntry`. A key taken is always prevented, and
  `terminalLeavesToApp` keeps it from the program even when it can do
  nothing, since the state it reads may already say a session is starting
  or the dialog is open. The palette's session rows say a worktree Timber
  is removing cannot start one, as the Workspace tab does. Settings,
  Shortcuts is the only section that saves `shortcuts`, so two drafts never
  write over each other. The module is the one place that describes a
  chord, matches a press to it (`chordOf`, `matchesChord`, `isShortcut`,
  `shortcutOf`), and checks it, so a new shortcut is one entry in its
  tables and a listener. A chord is its saved text, "Ctrl+", "Shift+" or
  not, and a letter or a digit, or "Ctrl+," (`readChord`; Settings saved before, all
  Ctrl+Shift and a letter, read the same). A letter is read by
  `event.key`, a digit by `event.code`, so Shift and other layouts still
  match. With Shift, Ctrl or Cmd counts, as before; without Shift only the
  platform's own modifier does, so on macOS Cmd+T as set leaves Ctrl+T to
  a terminal program. The session chips' key follows the same rule, so with
  Shift it now takes Ctrl or Cmd on macOS too, as the other shortcuts
  always did. A keypad digit is not a digit key. Matching takes `mac` from the caller
  (`src/mainview/platform.ts`), so the module stays pure. A key is set by
  pressing it in its field (`ShortcutField`, `pressedShortcutProblem`); a
  key a terminal, the text editor, text fields, or zoom keep
  (`RESERVED_CHORDS`, each with what it does on Linux and Windows and on
  macOS, tied by a test to the terminal's keys and CodeMirror's keymaps)
  or another shortcut's as set is refused with the reason
  (`shortcutProblem`; a chop shortcut keeps its key with chops off), and
  never reaches the draft, so Save never holds a clash. The window hears
  every key first, in the capture phase, and a listener that takes a key
  prevents it, which CodeMirror then leaves alone, so a shortcut wins over
  the editor's own key; the editor's Ctrl+I, Ctrl+M, and Ctrl+U are left to
  a shortcut that takes them. Zoom (`ZoomKeys`) gives way to a key that is
  a shortcut's as set, since on some layouts a digit chord types a zoom
  key's character, and to a key pressed in a shortcut field, so the field
  can say why a zoom key is refused. Each place that matches or names a
  key reads it from `preferences.shortcuts` when the key arrives or the
  view draws: the window's listeners, a drawn terminal's
  (`terminalLeavesToApp` and `sessionKey`), the title bar's tooltips, and
  the palette's entries. `readShortcuts` refuses a clashing save in the
  main process and the mock engine too, as `applyPreferenceChange` checks
  every save, and a hand edit keeps what it can (`salvageShortcuts`). The
  Engine contract and `rpc.ts` need no new call: `shortcuts` is a
  preference like the rest. Turning chops off never touches
  `chops`, and turning sounds off keeps each chop's sound. The chops
  panel's order and favorites (`chopOrder`) and the sounds of
  `.timber/chops.json` chops (`fileChopSounds`) are preferences with no
  section: the panel saves them (see the chops panel above). Sounds kept
  for a repository that left the list stay, within the limits, as its
  order does. Fetching: whether the app fetches in
  the background and how often (see [fetching](#fetching)). Pull: "Ask
  before pulling", then a card per repository to skip its dialog in, disabled while Ask is off (see
  [sync actions](#sync-actions)). Under a
  "Timber" heading, Executable picks which Timber the app runs (see
  [finding Timber](#finding-timber)), and Machine and Repository edit
  Timber's own settings through Timber (see
  [Timber's settings](#timbers-settings-in-the-settings-dialog)).

In `bun run dev:web`, `timberMock.failPreferenceSaves("disk full")` makes
saving preferences fail (`null` again to undo).

### Settings that need a restart

Most preferences apply as soon as they are saved. A few are read only when
the app starts, today the DMA-BUF renderer and GPU compositing (see
[WebKitGTK's DMA-BUF renderer](#webkitgtks-dma-buf-renderer) and
[WebKitGTK's GPU compositing](#webkitgtks-gpu-compositing)). After saving
one of those, the section offers to restart the app.

- **One place.** A preference that needs a restart has `restart: true` in
  its entry of `PREFERENCE_PARTS` (`src/shared/preferences.ts`).
  `restartNeededFor` lists the marked ones that differ between two sets of
  preferences. Nothing else names them, so marking another preference is
  enough for its section to offer a restart.
- **Compared with the start.** The store keeps the preferences as first read
  (`preferencesAtStart`). A save offers a restart only when it left a marked
  preference that the section saved different from that, so saving the
  value the app started with offers nothing, as the Rendering hint says.
- **The offer.** Every section is a `SettingsSection`, and after such a save
  its foot shows `RestartPrompt`: "Restart now" and "Later". Later puts the
  offer away and changes nothing; the Rendering hint still says "Restart
  the app to use the saved choice." Restart now asks the main process
  whether this copy can restart (`Engine.restartPlan`). When it cannot, the
  reason shows instead. While terminals run it asks first, says how many
  end, and has focus on Cancel. The Settings dialog stays open while it
  checks and while the restart request waits. A lost answer that the
  window lives to see is a failure that says to quit and start the app by
  hand. A section can leave the offer out where a restart would change
  nothing (`offerRestart`): Rendering does on a system without WebKitGTK
  and while both `WEBKIT_DISABLE_DMABUF_RENDERER` and
  `WEBKIT_DISABLE_COMPOSITING_MODE` decide, since a restart keeps the same
  environment. The offer is for the section, not each setting: with only
  one variable set, saving just the setting it decides still offers a
  restart that changes nothing.
- **Restarting.** `Engine.restart` (`src/bun/restart.ts`) works as
  Electrobun's updater does, since Electrobun has no relaunch: it starts a
  small detached waiter first, then ends every terminal and quits through
  the quit guard, without asking again. When the app does not quit after
  all, the waiter is stopped, so no second app starts later. The waiter is
  a fixed `/bin/sh` script that waits until the launcher is gone and then
  starts it again. It gives up after 20 seconds rather than start a second
  app beside one that does not go.
- **The same app.** Electrobun's launcher starts the app and sets
  `ELECTROBUN_LAUNCHER_PID`. The main process reads that launcher from
  `/proc`: its arguments, its environment as it started, and its working
  folder, and starts `<install>/app/bin/launcher` again with them. A
  launcher that is not the installed one, such as a shell, is never started.
  The environment goes to the waiter as its own environment, never in its
  arguments, which every user of the machine can read.
- **Only an installed copy on Linux.** A copy started from source (`bun run
  dev`, `bun run start`, `bun run dev:hmr`) says it cannot restart itself:
  its watcher would lose track of an app started behind its back. Windows
  and macOS say that this is built for Linux only so far.
- **In the browser build** the mock engine can restart and acts it out
  without quitting. In the browser console, `timberMock.endRestarts("fails")`
  or `("unavailable")` acts out the other endings, and
  `timberMock.restartCount()` counts the restarts.

## Chops

A chop is a saved, named thing to run in a worktree: a **command** (shell
text) or a **prompt** (text for an agent). Names clash ignoring case,
compared without the machine's locale and after NFC normalization, so
every machine agrees. The rules are pure, in
`src/shared/chops.ts`.

- **Fields.** `name` is clean as a session name (`cleanSessionName`, at most
  40 characters), since it names the session it starts. `kind` is `command`
  or `prompt`. `text` is never blank and at most 10,000 characters.
  `description` is one line, at most 200 characters, or empty. `agent` is
  only for a prompt: an agent's name from Settings, Agents, or none for the
  default agent (the repository's, or the first saved agent found). A name no saved agent has is still a valid chop, since
  a shared file names agents other people may not have; running it must
  say so, never fall back to another agent.
- **Text is checked, not cleaned.** It may hold line breaks and tabs, and
  Windows line endings become `\n`, but no other control character (C0,
  DEL, C1), no invisible format character (`\p{Cf}`, such as bidirectional
  overrides, zero-width spaces, and tag characters) apart from the
  zero-width joiner in emoji, no line or paragraph separator, and no lone
  surrogate. The description follows the same rules and has no line
  breaks. The text is shown
  before it runs and sent to a terminal as a bracketed paste: an escape
  sequence such as `ESC [201~` could end the paste early, and an override
  could hide what it says. It is kept exactly as saved otherwise, so an
  approval of a repository chop's text stays valid until the text changes.
- **Personal chops** are the `chops` preference, in the app's settings file,
  each with `repository`: the primary checkout of a repository in the list,
  or none for every repository. Names are unique, ignoring case, among the
  chops for the same repository, and among those for every repository. A
  save is taken whole or not at all. Reading the settings file keeps every
  readable entry and drops the rest (`salvagePersonalChops`), so a hand edit
  does not cost the others at the next save. A chop for a repository that
  left the list is kept, and Settings shows its path as "not in the list".
  Each may have a `sound` (a `SoundChoice` from
  `src/shared/sound-setting.ts`), written only when it has one; missing or
  null is none. A save with a sound that cannot be read is refused; reading
  the settings file plays the chime for it instead, as for an alert.
- **Sounds** (`src/shared/chop-sounds.ts`). A chop's sound plays when it
  starts. A personal chop keeps its own. A file chop's is the
  `fileChopSounds` preference: for each repository's primary checkout, a
  list of names and sounds, matched ignoring case, never in the repository
  file, whose `sound` key, if any, is passed over and is not part of the
  approval digest. Only chops with a sound are kept, so None takes the
  entry away; a name not listed now keeps its sound while there is room.
  At most 200 names a repository and 200 repositories, the ones changed
  longest ago dropped first (`withFileChopSound`), so a save never goes past
  what `readFileChopSounds` accepts. `playChopSounds` (on by default) is
  "Play each chop's sound" in Settings, Chops. `mergeChops` gives each
  listed chop its `sound`, so the panel shows it, and `runChop` in the
  main process plays it (`chopSoundToPlay`) once the chop started: its
  terminal or agent opened, or its prompt went to a running agent. Nothing
  plays for `needs-approval`, a failure, "Insert chop", or a copied prompt.
  The sound is read with the chop from the saved preferences, never from
  the window, and goes through the alerts' player (`src/bun/sounds.ts`)
  with the chime for a missing file of one's own, so its rules hold: one
  sound at a time, a chop's sound can make an alert's sound skip, and none
  longer than 4 seconds. A sound setting that cannot be read never stops a
  chop: it runs silent, with a warning.
- **Order and favorites** are the `chopOrder` preference: for each
  repository's primary checkout, the names of its favorites and of the
  rest, in the chops panel's order (`src/shared/chop-order.ts`). Any chop
  listed can be in it, a file chop too, and the repository is never
  written. A save is taken whole or not at all; reading the settings file
  keeps every readable name (`salvageChopArrangements`). At most 200 names
  for a repository and 200 repositories are kept: the order of a
  repository that left the list stays, and past 200 the one changed
  longest ago is dropped (`withChopArrangement` keeps them oldest first).
- **The repository file** is `.timber/chops.json`, committed with the code,
  and read from the repository's main checkout (its primary checkout) only,
  never from the active worktree, so every worktree of a repository shows
  the same list. A branch's change to the file shows once it reaches the
  main checkout. It is an optional extra a team can share; the person's own
  chops are the default source:

  ```json
  {
  	"version": 1,
  	"chops": [
  		{ "name": "Test", "kind": "command", "text": "bun test", "description": "Run every test" },
  		{ "name": "Review", "kind": "prompt", "text": "Review this branch against main.", "agent": "Claude Code" }
  	]
  }
  ```

  `description` and `agent` may be left out. Keys the app does not know are
  passed over. The app owns only `chops.json` in `.timber`: it reads the
  file and never writes it, and never creates the folder. `.timber.toml`
  stays Timber's own and holds no chops. The file is read whole or not at
  all, at most 100 chops: one entry that cannot be used makes it damaged,
  with a reason that names the entry by its number and cleaned name
  ("Chop 2 ("Lint"): ...") and otherwise never quotes the file.
- **Reading the file** (`src/bun/chops.ts`). The content comes from the
  repository, so `.timber` must be a folder and `chops.json` a regular
  file, checked with `lstat`: a symbolic link, a folder, or a device is
  damaged and never opened. It is then opened with `O_NOFOLLOW` and
  `O_NONBLOCK`, so a named pipe cannot hang the read and a link put in
  place of `chops.json` after the check is not followed, and checked again
  on what was opened. A `.timber` swapped for a link between the check and
  the open is still followed, and Windows has neither flag; the content is
  only ever parsed, so that needs a racing local process and reveals
  nothing beyond "damaged". It
  must be UTF-8 and at most 256 KB. A missing file, or a `.timber` that is
  not a folder, is simply no file.
- **Merging** (`mergeChops`). A personal chop for this repository wins over
  a personal chop for every repository with the same name, ignoring case,
  which is then left out. Either kind of personal chop wins over a file chop
  with the same name, which is listed in `overridden` with which one won.
  The order is personal for this repository, personal for every repository,
  then the file's, each in saved order.
- **`listChops`** takes a repository, the path of its primary checkout,
  which must be in the app's list with its folder there, and answers the
  merged list, the overridden file chops, the file's full path in the main
  checkout, and whether the file was read, missing, or damaged. The main
  process merges with the saved preferences, never with chops sent by the
  interface. The file is read on every call and never cached.
- **Watching the file** (`src/bun/chops-watcher.ts`). For each repository
  in the list, two watches, neither recursive and neither polling: the main
  checkout's own folder, where only events named `.timber` count, so the
  folder appearing or going is heard and a build writing beside it is not;
  and `.timber` while it is there, for `chops.json`. Nothing is read there.
  A burst becomes one `chopsChanged` message after 300 ms, and the window
  lists that repository's chops again if they are on screen. The watches
  follow the repository list with the Git metadata watches. The store also
  reads them again after every reload of the repository, as for a pull in
  the main checkout, and on "Read again".
- **In the window.** The store keeps one answer in `chops`: the selected
  worktree's repository's, the latest read winning. `ChopsKeeper` reads it
  when another repository is selected and when the saved chops change. The
  chops panel (see [the shell](#the-shell-and-the-saved-layout)) lists it
  in a Commands and a Prompts tab, with a filter, runs each through
  the palette's path, and makes, changes, and deletes personal chops. The
  Workspace "+" menu lists the chops after the agents, under "Chops",
  commands and prompts, a prompt marked "Prompt", or "Copy prompt" when no
  agent is saved in Settings, with the description, or the text's first
  line, as its description for assistive technology (no tooltip, which
  would cover the menu; see `chopTitle`); with no session yet the empty
  pane has a "Run", "Send", or "Copy" button for at most three, both
  kinds, in the chops panel's order for the repository, favorites first (`emptyPaneChops`, over
  `arrangeChops` and `listedChopArrangement`, so a star or a move shows
  there at once), and with more than three an "All chops" button that shows
  the chops panel, or gives it the keyboard when it shows already
  (`showSidePanel`), never hiding it. The "+" menu and the palette keep
  every chop, in listed order. The command palette has "Run chop:
  <name>" for a command and "Send prompt: <name>" or "Copy prompt: <name>"
  for a prompt (`chopAction`), found by name and description, for the
  active worktree, and lists them with the reason when they cannot run: no
  worktree selected, the folder missing or being removed, or, for a
  command, a session already starting there. The words, the menu entries,
  and the palette entries are pure (`src/mainview/chop-format.ts`,
  `src/mainview/agent-format.ts`, `src/mainview/palette.ts`).
- **Running a command chop** (`runChop`). The request names the
  repository, the worktree's registered path, the chop by name, and the
  pane's size, never the text, except `text` for a run the person edited
  in the chop search: it is typed or sent in place of the chop's text,
  once, and changes nothing else (the name, the agent, the sound, the
  approval). `textToRun` in `src/shared/chops.ts`, in the main process and
  the mock engine, refuses one that is not a string, blank, or longer than
  a chop's text can be, and makes its line endings `\n`. The main process lists the chops once, finds
  the chop by name, ignoring case, and uses the text from that same read. A
  command chop starts the person's shell in the
  worktree as a new session named after the chop (`defaultSessionName`, so
  a second run is "Test 2"), whatever Settings says about naming, as Setup
  is. The text is then typed in (`chopRunBytes` in
  `src/shared/terminal.ts`): as soon as the shell turns on bracketed paste
  (mode 2004, read from its output), as one bracketed paste and Enter, so
  the whole text is one command line. If it has not once its output was
  quiet for 300 ms, as at a prompt of dash or `/bin/sh`, which never turn it
  on, or after 5 seconds of no output at all, each line is typed with
  Enter, as a script runs. A text with a tab is not typed that way, since a shell takes a tab
  as completion; the session prints why instead. The timer ends with the
  session. The shell stays after the command ends, so its output can be
  read, and the shell's history runs it again. Only the main process can
  pass a chop to `TerminalSessions.open`; the `openTerminal` request
  cannot.
- **A typed command** (issue 950, `OpenTerminalRequest.command`). The one
  thing an `openTerminal` request may type into a shell: a command the
  person typed, such as `npm run dev`, from the phone's start sheet.
  `typedCommandChopOf` in `src/shared/open-request.ts`, which
  `checkOpenRequest` runs in the main process and the mock engine alike,
  turns it into a command chop named after it (`cleanSessionName`, else
  "Terminal"), typed in as above, so aliases and functions of the person's
  interactive shell work. It is never an executable the main process
  starts itself, as a phone may already type into a shell with
  `writeTerminal`. It is one line, with no tab or control character, of at
  most 1000 characters (`typedCommandProblem` in `src/shared/terminal.ts`),
  and is refused with anything else that starts in place of the shell, a
  chop, an editor, a review, `resume`, `restore`, or `name`. Restored after
  a restart, the session is a plain shell with that name, and the command
  does not run again.
- **Sending a prompt chop** (`runChop` too). A prompt always goes to an
  agent in the active worktree, as typed input: one paste, then Enter. The
  window picks where (`promptTarget` in `src/mainview/agent-sessions.ts`):
  with no agent running in the worktree, a new one; with one that does not
  wait on the person (`blocked`) and is not still waiting for a prompt of
  its own (`prompt` is `pending`), that one; otherwise the Send prompt
  dialog lists the running agents with their state, and "A new <agent>",
  with nothing picked, and warns when the picked agent waits on the
  person, since the Enter would answer it. The request then names the
  session in `session`, or leaves it out for a new agent. `runChop`
  refuses `session` for a command.
  - *To a running agent* (`TerminalSessions.sendPrompt`): only a running
    session of kind `agent` in that worktree of that repository takes it,
    at once, also while it is busy, which is how the agent would get it from
    the keyboard. One still waiting for a prompt of its own takes no other
    (`not-ready`), since it may be on a first-run screen. The
    answer is `sent` with the session, or why nothing was written, as for
    a paste (`gone`, `not-agent`, `not-ready`, `refused`). A session that
    ended meanwhile is `gone`; no agent starts in its place.
  - *To a new agent*: the agent is the one the chop names, or the first
    saved one, from the saved Settings, never from the request. A chop that
    names an agent not saved starts nothing (`not-configured`), never
    another agent or a shell. It starts as any agent does, with nothing
    added to its command line, so the prompt is never on a command line.
    `TerminalSessions.open` takes the prompt only with an agent from
    Settings, and refuses it for a shell, setup, a workflow, or an arena
    attempt, so Enter can never run it in a shell. The session's `prompt`
    is `pending`, then `sent`, or `not-sent` with the reason, told through
    the usual session change; the window shows a toast for either.
  - *When a new agent is ready* (`isReadyForPrompt` in
    `src/shared/agent-prompt.ts`). An agent that probed for the Program
    Status Protocol gets the prompt once its root record is `idle`: Claude
    Code 2.1 reports `idle` at its input, and `blocked` with "trust this
    folder" on its first-run question in a folder it does not trust, where
    the prompt waits. An agent that never probed, such as Codex, gets it
    once it turned bracketed paste on and its output stayed quiet for 500
    ms, or, if it keeps redrawing, once bracketed paste was on for 5
    seconds. The app never reads what an agent prints, so it cannot tell that
    first prompt from a first-run screen that also takes Enter, such as a
    sign-in or GitHub Copilot CLI's folder trust question (see
    [agent status](#agent-status)). A prompt with a line break also waits for bracketed paste. An
    agent not ready after two minutes, or that ended first, gets nothing,
    and `prompt` says why.
  - *The bytes* (`promptBytes` in `src/shared/terminal.ts`): the paste as
    `pasteBytes` builds it, so a text with a line break goes only as one
    bracketed paste, then Enter written 100 ms later, once the agent read
    the paste whole. Reviews and prompts both write through one function
    in `src/bun/terminals.ts` (`deliver`); a review sends no Enter.
  - *No agent saved*: the window offers "Copy prompt", which puts the
    listed chop's text on the clipboard as it is (`writeClipboard`) and
    sends nothing, also when an agent of a workflow or an arena runs.
- **Approving a repository chop.** A chop from the file is code from the
  repository. It runs only once its text was approved for that repository:
  otherwise `runChop` starts nothing and answers `needs-approval` with the
  chop as read and the file's path, and the window shows the exact text and
  where it comes from, with Cancel first; Run asks again with `approve` set
  to the text shown, which approves it only if it is still the chop's text,
  so a file changed meanwhile asks again. A phone sends `shown` instead, the
  kind, text, and agent its sheet showed (issue 916): any chop, the person's
  own too, runs only while it is still that, otherwise the answer is `changed`
  with the chop as it is now, and the text shown counts as approved. A run with edited `text` asks
  the same, for the file's own text: the `approve-chop` dialog carries the
  edited text, shows it under the file's as what runs once approved, and
  Run passes both. The `send-prompt` dialog carries it too. The question never replaces a
  dialog the person opened meanwhile: a toast asks them to run it again.
  A run after Run that cannot start, such as while another session starts
  there, says why in a toast. Approvals are kept app-side in
  the settings file under `chopApprovals`, by primary checkout, as
  SHA-256 digests of the kind and the text, and a prompt's agent
  (`chopDigestInput`), at most 200
  per repository, newest kept. A changed text has another digest and asks
  again; a rename does not. A save that fails still runs that once, and
  the next run asks again. Personal chops run straight away. A prompt asks
  the same way, its dialog says "Send" and where it goes, and the dialog
  keeps the target picked before, so a confirmed prompt goes there, and
  names the agent a new session would start. The digest covers the kind, so
  an approved prompt never runs as a command, and for a prompt the agent it
  names, so a changed agent asks again.
  The mock keeps approvals in memory.
- **Insert chop.** Right-clicking a session's chip, or Shift+F10 or the
  context menu key on it, opens its menu: "Insert chop: <name>" for each
  command chop of its repository, disabled with the reason once the session
  ended. It types the text into the session with `pasteTerminal`, with no
  Enter, so it can be edited first: as one bracketed paste when the program
  asked for one, so line breaks do not run it early; a text of one line as
  typed when it did not; and a text with a line break is refused then, with
  a toast. No approval is asked: nothing runs until the person presses
  Enter. `pasteTerminal` takes any running session now, not only an
  agent's; the review still goes only to an agent, which the store checks.
- **Windows.** Untested. The shell is PowerShell, which may not turn on
  bracketed paste, so a chop is typed line by line once its prompt is
  quiet. Whether
  ConPTY passes `ESC [?2004h` and a bracketed paste through is not known
  (see [review notes](#review-notes)).

In `bun run dev:web`, the sample Timber repository's main checkout shares
three chops and the API server has a damaged file.
`timberMock.setChopsFile(repository, text)` changes a repository's file
(`null` for none) and is heard as the watch would hear it.
`timberMock.chopApprovals()` shows what was approved.

## Interface zoom

How large everything in the window is drawn, as the `zoom` preference
(`src/shared/zoom.ts`): 1 is the size the window system gives, and it is the
default. The zoom keys (`zoomKey`, `ZoomKeys` in `App.tsx`) give way to a
key that is a shortcut's chord as set and can act (a chop shortcut does not
while "Use chops" is off), since on some layouts a digit chord types a zoom
key's character, as Ctrl and the 6 key types Ctrl+- on AZERTY, and to a key
pressed in a field of Settings, Shortcuts, so the field can say why a zoom
key cannot be a shortcut.

- **Why.** The window is an X11 window (see
  [display server on Linux](#display-server-on-linux)). On Wayland, where a
  compositor leaves the scaling of X11 windows to the app, as Hyprland does
  with `xwayland:force_zero_scaling`, the only scale the app is told is
  `GDK_SCALE`, a whole number. At a monitor scale of 1.6 that is 1 or 2,
  never 1.6, and the interface is drawn too small or too large. The app
  cannot read the real scale from inside XWayland, so the person sets it.
- **Choosing.** Settings, Layout has a Zoom list from 75% to 300%, with
  160% among them. The preference itself takes any number from 0.5 to 3, to
  two decimals. A saved zoom that is not in the list, as after editing the
  file by hand, is offered too. One that cannot be read means 100%.
- **Keys.** Ctrl and plus (or equals, on the same key) zooms in, Ctrl and
  minus zooms out, and Ctrl and 0 goes back to 100%; on macOS Cmd instead of
  Ctrl (`src/mainview/zoom-keys.ts`). A step is the next zoom of the
  Settings list either way (`stepZoom`), so the keys and the list agree, and
  a zoom between two of them goes to the nearest one that way. Each press
  saves the preference as Settings does, and a toast says the new zoom; at
  either end the zoom stays and the toast still says it. Quick presses add
  up before their saves answer. A failed save changes nothing. The window
  hears the keys before anything in it, so they zoom from inside a terminal
  too and never reach its program; Ctrl+Shift+minus types an underscore and
  still reaches it, for programs that read it as undo. The webview has no
  zoom keys of its own, as a browser does. They zoom with Settings open
  too: Settings, Layout keeps only the choices the person changed as its
  draft (`useDraftSection` over a partial draft) and saves only those, so
  its Save never puts back a zoom the keys saved.
- **Applying.** The main process sets the page zoom of the window's webview
  (`setPageZoom`) on start and after every save of the preferences, so a
  change shows as soon as it is saved. The window keeps its size: at a
  higher zoom less fits in it.
- **Not zoomed.** What the system draws for the page: the open list of a
  select and tooltips keep their own size.
- **The mock engine** saves the zoom like any preference and draws nothing
  differently, because a browser has its own zoom. In `bun run dev:web` the
  zoom keys save and show the toast, and the browser may zoom as well.
- **Without the setting.** Starting the app with `GDK_DPI_SCALE=1.6` in its
  environment has the same effect, and the two multiply.
- **The Review tab's text.** "Review text size" scales only the Review
  tab, in the page, and the zoom applies on top of it (see "The Review
  tab" under [pull requests](#pull-requests)).

For the Done dialog, with a worktree's path:
`timberMock.setChanges(path, { modified: ["a.ts"], untracked: ["b.ts"], ignored: ["dist/"] })`
makes a dirty worktree, and called while the dialog is open it is a change
between preview and Remove, which the removal refuses;
`timberMock.expirePreviewsAfter(5000)` makes previews expire after that many
milliseconds (`null` for ten minutes again);
`timberMock.failBranchDeletion(true)` acts out a partial failure, in which
the worktree leaves the list and the branch is not deleted; and
`timberMock.setDoneDelay(3000)` sets how long a removal takes, long enough
to close the dialog, look at the row, and start a second removal.

## Themes

Every color of the window, the terminals included, comes from a theme, and
the `theme` preference says which.

- **A theme is data.** `Theme` in `src/shared/theme.ts`: an id, a name, an
  appearance (dark or light), the interface's colors (`UI_COLOR_PROPERTIES`,
  each with the CSS custom property the stylesheet uses for it), and the
  terminal's (`TERMINAL_COLORS`, named as xterm.js names them: background,
  text, cursor, selection, scrollbar, and the sixteen ANSI colors; the text
  and the sixteen are also custom properties, `TERMINAL_COLOR_PROPERTIES`,
  which a file tab's editor colors code with). A color
  is hex or `rgb()`/`rgba()` text (`src/shared/color.ts`). `readTheme` never
  fails: a part that is missing or cannot be read comes from Timber Dark or
  Timber Light, by the theme's appearance, and is named in `replaced`, for
  an import to refuse the file.
- **Built in.** `src/shared/builtin-themes.ts`: Timber Dark (the colors the
  app was designed in, and the default), Timber Light, Catppuccin Mocha,
  Gruvbox Dark, Nord, Solarized Dark, and Solarized Light. A palette gives
  the surfaces, text, and meaning colors and the sixteen ANSI colors; the
  see-through fills and shadows, the diff backgrounds and changed-word
  tints, and the terminal's selection follow from them. A theme saved
  before the changed-word tints (`diffAddedWord`, `diffRemovedWord`) gets
  them the same way, from its own added and error colors, so it still reads
  whole. A palette also gives the purple of merged pull requests (`merged`);
  a theme saved before it had one takes its own terminal magenta for it.
  Where a palette's own color was under the
  contrast minimum, a nearby shade is used. Their notices are in
  `licenses/theme-palettes.txt`.
- **The choice.** `ThemeChoice`: `{ mode: "fixed", theme }`, or
  `{ mode: "system", light, dark }` to follow the system's setting. It is the
  `theme` preference, saved like any other (see
  [preferences](#preferences-and-the-settings-dialog)), so the Engine
  contract did not change. An id that names no theme, as from a later
  version, is kept, and means Timber Dark or Timber Light for its slot.
- **On the page.** `themeStyleSheet` turns a choice into one stylesheet that
  sets every custom property and `color-scheme` on `:root`. Following the
  system is a `prefers-color-scheme` media query in it, so the page changes
  with the system by itself. It lives in one style element,
  `THEME_STYLE_ID`. `styles.css` sets only the fonts on `:root` and uses no
  color of its own; a test holds it to that and checks that every custom
  property it uses is defined.
- **Before the first paint.** The main process reads the saved preferences
  before it opens the window and gives the window a `preload` script
  (`src/bun/theme-preload.ts`) with the stylesheet in it. Electrobun runs it
  at the start of every page load, before the page's own stylesheet, so the
  first frame is already in the saved theme. In a browser, `main.tsx` reads
  the preferences and applies the theme before React renders.
- **Showing the window.** The window is made hidden. `main.tsx` renders the
  first time at once (`flushSync`), waits for the built-in fonts (at most
  half a second) and one task, and calls `windowReady` on the `Engine`,
  which shows the window (`src/bun/window-reveal.ts`). Until then nothing
  is on screen, so the webview's white background and the empty page are
  never seen. If the word never comes, as when the page failed to load, the
  window shows anyway after four seconds and the log says so. What is left
  is GTK's own window background for one or two frames as the window
  appears, before WebKit draws: Electrobun 2.0.6 sets neither a window's
  background color nor a webview's, apart from making them transparent.
  The mock engine counts the word; a browser shows the page itself.
- **Keeping it.** `src/mainview/theme-apply.ts` holds the saved choice and,
  while Settings shows one, an unsaved one, and writes the style element
  only when the one to show changes. `ThemeKeeper` in `App.tsx` applies the
  saved choice when it changes, but never the store's default from before
  it read the preferences, which would flash.
- **Terminals.** Their colors come from script, so `theme-apply` resolves
  the choice against `matchMedia("(prefers-color-scheme: dark)")`, and
  listens for it to change, and hands the colors to
  `src/mainview/terminal-colors.ts`. Each terminal view watches that and
  sets xterm's `options.theme`, which redraws at once and keeps the session,
  its screen, and its scrollback. It is a module of its own so that applying
  a theme does not load xterm, which loads only once a terminal shows.
- **Contrast.** `contrastWarnings` measures each text color and meaning
  color (focus included) on every surface (the four backgrounds, and
  `fillField`, which is also the tint of a repository's header row in the
  sidebar), the terminal's text on its
  background, and the interface's and the terminal's text on each
  changed-word tint laid over its line's tint and the diff's pane, as WCAG 2 does, laying see-through colors over the app's
  background first. The minimums are WCAG AA (text 4.5:1, meaning colors
  3:1) unless the maker asks for AAA (7:1 and 4.5:1). The sixteen ANSI
  colors are the programs' and are not checked: terminals raise any that
  are too faint as they draw them (see [terminal sessions](#terminal-sessions)). Timber
  Dark's greys are the interface's own, `text2` for white and `text3` for
  bright black, and need no raising. Every built-in theme passes
  AA.
- **Settings, Theme.** `src/mainview/components/settings/ThemeSection.tsx`:
  "One theme" or "Follow the system's light or dark setting", and a card per
  theme with a small picture of a sidebar, a diff, and terminal colors,
  drawn by setting the theme's custom properties on the picture itself.
  Following the system shows two sets of cards, the slot's own appearance
  first. Switching between the two keeps the theme in use
  (`src/mainview/theme-format.ts`). A choice shows at once; Save keeps it,
  and leaving Settings without saving goes back.
- **Custom themes.** The `customThemes` preference
  (`src/shared/custom-themes.ts`), up to 50, listed after the built-in
  ones. Each id starts with `custom-` and comes from the name, so it can
  never be a built-in one's, and stays the same through a rename. Names are
  kept apart, ignoring case. A save from the interface must hold every
  theme whole, or nothing is saved. In the settings file, a theme whose id,
  name, or appearance cannot be read is left out, and a color that cannot
  be read comes from Timber Dark or Timber Light. "Your themes" in the
  Theme section edits, exports, and deletes them; each of those saves at
  once, apart from the section's Save. Deleting a theme that is in use
  puts the app's own theme of that slot in its place, in the same save.
- **The maker.** `ThemeMaker.tsx`, in the Theme section's place, in a
  dialog widened to 1080 pixels. It holds a draft with each color as typed
  (`ThemeDraft`, `draftModel` in `theme-format.ts`), so a color can be
  half typed: the previews keep the color it started from until the text is
  a color, and Save waits. The color picker takes six hex digits, so a
  see-through color keeps its alpha when one is picked. The previews are
  `ThemeSamples.tsx`: the interface drawn with the draft's custom
  properties, and a real xterm.js terminal showing the mock shell's
  `sample` (`src/mainview/terminal-sample.ts`), loaded only once the maker
  shows (`terminal-sample-view.ts`), whose colors follow through
  `options.theme`. Contrast warnings never block a save.
- **Theme files.** `src/shared/theme-file.ts`: JSON with `"format":
  "timber-theme"`, `"version": 1`, the name, the appearance, and every
  color, but no id. Reading is strict: a file over 64 KB, one that is not
  JSON, of another format or a later version, or with any part missing or
  not a color is refused with the reason, and the reason names the colors.
  `exportTheme` and `importTheme` are on the `Engine` contract. The main
  process (`src/bun/theme-files.ts`) asks with the system's dialog,
  Electrobun's `openFileDialog`, which has no save dialog: Export picks a
  folder and writes a new file named after the theme, `-2` and up when the
  name is taken, opened with `wx` so nothing is ever written over. Import
  picks one file and only reads it. An imported theme gets a new id and,
  when its name is taken, "Name 2"; it is saved at once and shown, and Save
  makes it the theme in use. Neither saves the preferences by itself.
- **The mock engine** keeps the theme and custom themes like any
  preference, in memory (`src/mainview/engine/mock-theme-files.ts`).
  Export downloads the file in a browser, and Import opens the browser's
  file picker. `timberMock.setThemeImport(text)` gives the next Import a
  file's text (null for a closed picker), and `timberMock.exportedThemes()`
  lists what Export wrote.

## Timber's settings in the Settings dialog

Timber's own settings are read, saved, and checked in Settings through
Timber's settings commands for app consumers, `timber __app-config` (version
1, in `docs/ide-contract.md` of the Timber repository). The app never reads
or writes Timber's files or its credential stores itself, so validation,
change detection, atomic writing, the Git exclusion of `.timber.toml`, and
the private login stores stay Timber's.

- **Two scopes.** Machine is Timber's machine defaults (`--scope global`),
  run in the home folder. Repository is `.timber.toml` in the primary
  checkout of one repository from the list (`--scope repository`), run in
  that checkout and picked in the section, starting with the repository of
  the selected worktree. A repository not in the app's list is refused
  before anything runs. Each section names the file Timber reported.
- **The capabilities.** `readTimberSettings`, `saveTimberSettings`, and
  `checkTimberConnection` on the `Engine`, answered by
  `src/bun/timber-settings.ts`. The arguments, the shapes Timber answers
  with, and the checks on what the window sends live in
  `src/shared/timber-config.ts`, which is pure. A read or a check that takes
  longer than 30 seconds is stopped. A save has no time limit, because
  Timber may wait on its lock.
- **Groups, each with its own Save.** Editor, Coding assistant (Command,
  the executable alone, then its arguments as separate entries, whether
  Timber starts it by itself, Orca terminals, wait for setup), Branch and
  remote and folder, Scripts (setup and pre-done, each script one entry
  that may span lines), and Issue
  tracking (default tracker, Jira site and cloud ID, Jira and Linear
  logins, and where each tracker's current sprint comes from). The presets
  of `timber setup` fill the fields, which stay editable. A table can
  inherit, be off (`false`), or be set here. A group
  is held in the window as typed (`src/mainview/timber-settings-format.ts`)
  and saved as the whole scope: its own keys replaced in the settings as last
  read, every other key sent back as it was read. Inside a table the group
  sets, only the keys it draws are replaced: keys such as
  `[agent].resolve_handoff` stay as read. Settings, Agents' Rebase
  conflicts (`src/mainview/components/settings/RebaseConflictsGroup.tsx`,
  issue 779) is the one place that sets that key, through the same read
  (`useTimberRead`), save (`saveTimberSettings`), and form
  (`TimberGroupForm` with the group `rebase-conflicts`):
  `withResolveHandoff` changes it alone, and `handoffFieldOf` says when the
  scope has no `[agent]` of its own. A handoff that does not match the
  scope's own `[agent]` command gets a note at the field (`handoffMismatch`,
  issue 1004; see the Rebase dialog below). Timber takes `[agent]` whole from one
  scope, so a repository without its own table shows the machine's handoff
  and cannot set one.
- **Sprint source and tracker scope.** Issue tracking also draws
  `[jira].board` or `[jira].sprint_jql` (a "Current sprint from" choice of
  Not set, Scrum board, or JQL; only the chosen one is sent, so the app
  never saves both) and `[jira].project`, shown with the site when Jira is
  set here; `[github].project` and `[github].milestone`; and
  `[linear].team`. Values go to Timber as typed, trimmed only to tell blank
  from set: a board that is a whole number is sent as one, anything else as
  the text, so Timber refuses it at the field (`jira.board is invalid`).
  Timber names `jira.sprint_jql` when both are set, which shows at the
  board field while Board is chosen. Timber's scopes merge table by table,
  so a repository's `[jira]` replaces the machine's whole, site included:
  choosing "This site" in a repository with no site typed starts from the
  machine's site, sprint source, and project (`withJiraMode`). GitHub and
  Linear have no Off or Inherit choice: blank fields leave the table as
  read when it sets none of them (absent, `false`, or empty), a field typed
  writes the table, and clearing every field removes it, so the machine's
  applies again. A repository's GitHub and Linear fields show the machine's
  values as placeholders only while all of that table's fields are blank
  (`scopePlaceholder`). The setup wizard draws the same fields, returns to
  Issue tracking for Timber's messages about them, and lists them on its
  last step. The fields of each tracker are small pieces in
  `TimberSections.tsx` (what names the sprint, then the login and its
  check), put together twice: `TrackingFields`, one after another under a
  heading per tracker, for the wizard, and `TrackingCards`, the default
  tracker in a panel and a card per tracker, for Settings (issue 603).
  `GitFields` and `ScriptsFields` take `grouped` in Settings, where the
  group's line says what the wizard says among the fields; the wizard's
  markup is pinned by tests/setup-wizard-fields.test.tsx. Settings gives
  the keyboard back to what opened it when it closes, as the operation
  dialogs do (`returnFocusToOpener`), so Settings... in a repository's
  menu returns it to the repository's header. After a save, the Issues
  board shown, when the save could change it, reads its trackers and lists again (`refreshBoard`), so a
  sprint just set up shows; another board reads them when it opens. Arena
  presets are not edited, and named workflows only by the Workflows group
  below: every other save leaves them out of the draft (`PRESERVED_KEYS`
  and `keysLeftOut` in `src/shared/timber-config.ts`) and Timber carries
  them over from the file as it is at save time, so a change made to them
  outside the app is a conflict, not a refused field, and a Timber that
  cannot save workflows still saves every other group.
- **Workflows.** A group of Settings only, not of the setup wizard
  (`SETTINGS_GROUPS` in `src/mainview/timber-settings-format.ts`, beside the
  wizard's `TIMBER_GROUPS`), in both scopes. It lists the scope's own
  workflows in Timber's order, with what each does, and in a repository the
  machine's it does not set, marked as from the machine, taken from the
  machine read (from `effective` when that read failed). New workflow opens
  a form: Name, checked as it is typed with Timber's rule (`isWorkflowName`)
  and against the scope's other names, so a name Timber would refuse never
  leaves the form; Description; Setup commands (`post_create`, always
  written, as Timber reads a workflow without it as an empty list); and
  Editor and Agent, each inherit (the ordinary setting, "Use Timber's
  Editor setting"), off (`false`), or
  set, with the presets and no "by itself", as a workflow's launcher has no
  `enabled`. Edit and Remove are offered for each workflow the scope sets,
  and in a repository Hide (`<name> = false`) for a machine workflow and
  Show again for a hidden one; a repository's own workflow of a machine
  workflow's name takes its place, which the form says. A repository whose
  `workflows = false` hides them all says so, with a button that replaces it
  with an empty table. The group's draft is the `workflows` value itself
  (`src/mainview/workflow-settings-format.ts`), changed in place so an edit
  keeps its position and keys the form does not draw stay as read (inside
  the editor or agent, such as another `integration`, while it stays set);
  after a conflict and Read again, the person's changes are put back by
  name onto the newer read (`rebasedWorkflows`), so a workflow changed
  outside the app is not undone by the next save; a workflow in a shape the app does not
  know is listed, not editable, and goes back as it was. Save is held while
  the form is open. The save replaces only `workflows` in the values as last
  read and sets `saveWorkflows` on the request, so `settingsInput` keeps the
  key, and Timber replaces the scope's workflows whole with it.
  `checkSaveRequest` refuses `saveWorkflows` without a `workflows` key,
  which Timber would read as "keep the saved ones". Timber's messages about
  a workflow (`workflows.<name>.agent.command is invalid`) mark its row and
  show at the field once it is open; the rest, such as `workflows.<name> is
  invalid`, show for the group, and "workflows cannot be changed here", from
  a Timber 0.2.0, as a note that a newer Timber is needed. A workflow's
  arguments can hold tokens: they travel only in the private input file and
  are never logged. New worktree and Open read the workflows each time they
  open (see [named workflows](#named-workflows)), so a saved workflow is
  offered without a restart; neither the store nor `src/shared/rpc.ts`
  needed a change, since the request type flows through both.
- **The command first.** Every group shows the exact save command, and every
  "Test connection" its check command, before they run, with
  `<settings draft>` and `<temporary file>` for the private files.
- **Outcomes.** Saved reads the scope again and shows "Saved". Invalid puts
  each of Timber's `invalidFields` messages at the field it names (for
  example `hooks.post_create.1` at the second setup script), the rest at the
  group, and nothing is written. Conflict says the file changed outside the
  app and offers Read again; what was typed is kept. Refused and failed show
  Timber's diagnostic and what it printed, in a details area that starts
  closed.
- **A tracked file.** When Git tracks the repository's `.timber.toml`, the
  section says so and Save is held back until "Change the tracked file with
  the next save" is ticked. Then `--edit-tracked` is passed and shown. The
  box clears after every save, so each save asks again.
- **Logins.** A Jira email and token and a Linear key are typed only to save
  or check them. They go to the main process in the request and on to
  Timber only inside the private input file, never as arguments, and are
  never logged. The fields are never filled in and are cleared once a save
  went through. The token and the key are password fields; the email shows as
  it is typed. A Jira token that starts with `http://` or `https://`, or is
  the site address without its scheme, is refused at its field as it is typed
  (`jiraTokenProblem` in `src/mainview/timber-settings-format.ts`), since the
  field hides it and Timber 0.2.0 accepts it. The site is the one typed, or
  the machine's while the repository inherits it; with machine defaults that
  were not read, only the scheme tells. Until it is corrected, Jira's check
  and Save are held, in Settings and in the setup wizard, and
  `credentialsToSave` and `credentialsToCheck` answer a refusal, so nothing
  is sent. It is the one value the window refuses itself; Timber checks every
  other, an email included, so the forms switch the webview's own field checks
  off (`noValidate`). The section shows only what Timber
  reports: whether a login is saved, whether its store is unreadable, and
  whether an environment variable replaces it. A saved login can be removed.
  Timber stores no GitHub token: GitHub uses the GitHub CLI login or
  `GH_TOKEN`/`GITHUB_TOKEN`.
- **The Bitbucket login (issue 661).** Machine has a "Bitbucket login"
  group, drawn after Issue tracking (`scopeGroups` in
  `src/mainview/timber-settings-format.ts`), for the one login `timber pr`
  uses on bitbucket.org. A repository has none. The read's
  `credentials.bitbucket` says whether one is saved and whether
  `BITBUCKET_EMAIL`/`BITBUCKET_API_TOKEN` replaces it; it is null from a
  Timber that leaves it out (before 0.1.4), and the group is then a note to
  update Timber. `BitbucketLoginForm` in `TimberSections.tsx` keeps the
  email, token, and remove box itself, drawn by `BitbucketLoginFields`, apart from the other groups' drafts
  and the setup wizard, and the pure `src/mainview/bitbucket-login-format.ts`
  works out what it sends: `credentials.bitbucket` as typed (one field
  typed sends both, for Timber to refuse at the token), `null` to remove
  it, or nothing, which holds Save. A save sends the machine values as read,
  so only the login changes, but Timber writes the machine file with it, as
  `timber setup` does, and creates it when there is none; the group's line
  says so. A result record without `credentials.bitbucket` (before 0.1.4)
  reads as `unchanged`. Its Test connection runs `timber __app-config check
  bitbucket` with the login typed, or with none to check the saved one or the
  environment's. Once Timber says the save changed the login, the store reads
  the pull requests again of every listed repository not last read on
  GitHub. Reviewer suggestions that failed for the login are read again on
  their own, as before.
- **Test connection.** Runs `timber __app-config check` with the drafted
  settings, so a Jira site not yet saved is the one checked, and with a
  login typed but not saved when there is one. It reports success or
  Timber's safe diagnostic and saves nothing.
- **A file Timber cannot read.** Timber's diagnostic is shown, nothing can be
  changed, and Read again tries again. Fix such a file in an editor.

In `bun run dev:web` the machine sets an agent that starts by itself and the
editor off; timber has a tracked `.timber.toml` with scripts, three
workflows, and a Jira site; api-server has none. The mock's `listWorkflows`
reads its own settings' effective workflows (`effectiveWorkflows` in
`src/mainview/engine/mock-timber-config.ts`, merged by name as Timber does),
so a workflow saved in Settings is offered at once; `setWorkflows` still
chooses a list outright. `timberMock.setTimberConfig(file,
values)` acts out a change made outside the app, `timberMock.breakTimberConfig(file,
diagnostic)` a file Timber cannot read, and `timberMock.setConnection(ok)`
how a login check ends (`null` for the sample answers).

## Named workflows

The app knows which named workflows Timber offers for a repository, so that
New and Open can offer them, without parsing Timber's TOML for them.

- **Asking.** `listWorkflows` on the `Engine`, answered by
  `src/bun/workflows.ts`. For a repository in the app's list only, the main
  process runs `timber __app-config read --scope repository` in its primary
  checkout, as an executable plus an argument array, with standard input
  closed and a limit of ten seconds. Nothing runs while Timber is not ready.
- **Reading.** `readWorkflowList` in `src/shared/workflows.ts` is pure. It
  accepts one version 1 record for the repository scope from a Timber that
  exited with 0, and keeps only `effective.workflows`: so the machine
  defaults and `.timber.toml` are merged by name exactly as Timber merges
  them, a repository's `review = false` hides an inherited workflow, and
  `workflows = false` leaves none. Each workflow keeps its name, its
  description (made safe to show), and its agent: a command (executable and
  arguments), none (`agent = false`), or not set. Timber's order is kept.
  Everything else in the record, including whether credentials are saved,
  is dropped. Fields the app does not use are ignored.
- **Never an empty list by mistake.** A failing exit code, output that is
  not one such record, another schema version, or any workflow that cannot
  be read fails the whole list, with a message. A repository with no
  workflows is an empty list. On failure the message carries the last line
  Timber wrote to standard error, which names the file and the field but
  never a value; it is cleaned and cut at 300 characters, and never parsed
  for meaning. A Timber without `__app-config` answers "unknown command".
- **Private.** Unlike the Settings rows, an agent's arguments are passed on
  whole, because starting that agent needs them: the New worktree dialog
  starts a workflow's agent with them, shows them in its footer and the
  locked Agent field, and the session shows them in its tooltip. They can
  hold tokens, so neither the record, the list, Timber's diagnostic, nor
  the command of a workflow's agent is ever logged, and the interface must
  not show arguments without cleaning them.

- **The Workflows view** (issue 831). `src/mainview/components/WorkflowsPanel.tsx`
  draws the side panel's Workflows view from `workflowLists` in the store,
  by primary checkout, which `readWorkflowList` fills through the same
  `listWorkflows` as the dialogs; the latest read of a repository wins.
  The view reads it as it shows a repository and when Settings closes, as
  it may have saved a workflow, but not on file watching's reloads or as
  other dialogs close, as each read runs Timber. Its words and requests are pure in
  `src/mainview/workflows-panel-format.ts`. A row names its agent's program
  only, never the arguments; one that sets none names the default agent
  (`defaultAgentWords`, from `defaultAgent` and `whyNoDefaultAgent`). New worktree opens the `new-worktree` request
  with `workflow`, which seeds the Workflow field of New branch and
  Existing branch (`createNewBranchModel`, `createExistingBranchForm`);
  `chosenWorkflow` still drops a name the list does not have. Edit reads
  the repository scope with `readTimberSettings` and opens the `settings`
  request at the Repository section when its own `workflows` table names
  the workflow, else at Machine (`workflowScopeOf`), unless a dialog came
  up during the read (`opensNow`). It sets `group: "workflows"` and
  `workflow`, the name, and `TimberScopeSettings` opens that form
  once the scope is read (`askedWorkflowForm` in
  `src/mainview/workflow-settings-format.ts`), only for a workflow of the
  scope's own that the form can edit. Add a workflow opens no dialog:
  `src/mainview/components/NewWorkflowForm.tsx` reads the repository scope,
  draws Settings' `WorkflowFormFields`, and saves with `saveTimberSettings`.
  `newWorkflowSave` builds that save on the repository's own `workflows` as
  read, never the effective ones, as Timber replaces them whole, and builds
  none while `workflows = false`, which adding one would undo. What is open,
  and its save, are in `src/mainview/new-workflow.ts`, which knows nothing of
  the page. The form is kept there by repository, as the chops panel keeps its own, since
  the view is not drawn while the panel is hidden; the list is read again
  after a save.

In `bun run dev:web` timber has a workflow of each agent kind, api-server
has none, and billing's fails as its `.timber.toml` is malformed.
`timberMock.setWorkflows(path, list)` changes one (`null` for the sample).

## Issue trackers

The New worktree dialog's Tracker field needs to know which trackers a
repository has set up, without the app reading Timber's files or holding a
login.

- **Asking.** `readIssueTrackers` on the `Engine`, answered by
  `src/bun/issue-trackers.ts`. It reads the repository scope through the
  same service as Settings (`timber __app-config read --scope repository`,
  which checks that the repository is in the list and that Timber is ready),
  then runs one read-only `git -C <checkout> remote get-url --all -- <remote>`
  through `readGit`, with a limit of ten seconds. Git runs only after
  Timber's read worked.
- **Deciding.** `issueTrackersOf` in `src/shared/issue-trackers.ts` is pure,
  and mirrors Timber's rules. GitHub is set up when the remote Timber uses
  (its `remote` setting, or `origin`) has exactly one fetch URL, of one
  github.com repository in a form Timber accepts. Jira is set up when a site
  applies and its login is saved or given in the environment; Linear when
  its login is saved or given in the environment. The default is
  `effective.default_tracker`, and none for `none` or when no default is
  set, even with a Jira site, as Timber 0.1.4 then reads every bare name as
  a branch.
- **Private.** Only whether a login applies is used, never a login, and
  nothing read is logged. A failed read is a failure with Timber's
  diagnostic; the dialog then shows no field, and creating still works.
- **Linear** is listed when its login applies, but has not been tested
  against a real Linear workspace.

In `bun run dev:web` timber has GitHub and Jira, so the field shows, and
api-server has GitHub only, so it does not. The mock derives the trackers
from its Timber settings, so saving or removing a login in Settings changes
them. `timberMock.setGithubRemote(path, false)` takes GitHub away (`null` for
the sample).

## Pull requests

Each row shows its branch's pull request, read by Timber from GitHub or
Bitbucket Cloud, so there is one sign-in, Timber's, and the app holds no
token. The host follows the repository's remote, not its issue tracker: a
repository with Jira as its tracker and its code on bitbucket.org shows
its Bitbucket pull requests.

- **Asking.** `readPullRequests` on the `Engine`, answered by
  `src/bun/pull-requests.ts`. For a repository in the app's list only, and
  only while Timber is ready, the main process runs `timber __app-pr` in its
  primary checkout, as an executable plus an argument array, with standard
  input closed and a limit of thirty seconds. Timber stops its own network
  part after fifteen. One run answers for every worktree of the repository.
  On GitHub, Timber reads the login it uses for `timber new github:<n>`
  (`GH_TOKEN`, `GITHUB_TOKEN`, or the GitHub CLI's); on Bitbucket, the one
  `timber pr` uses (`BITBUCKET_EMAIL` and `BITBUCKET_API_TOKEN`, or the
  login saved by `timber setup` or in Settings, Machine, Bitbucket login).
  It never prompts, and changes no file or
  ref. This needs Timber 0.1.3, the first release with `__app-pr`, and
  Timber 0.1.4 for Bitbucket. An older one answers "unknown command".
- **Reading.** `readPullRequestList` in `src/shared/pull-requests.ts` is
  pure. It accepts one version 1 record from a Timber that exited with 0, or
  with 1 when a lookup failed, and only when the exit code agrees with the
  entries. Each entry is found, none, or failed with a reason (`offline`,
  `sign-in-needed`, `not-github`, `failed`) and Timber's diagnostic. A found
  one keeps its number, its `https` link, its title (made safe to show), its
  state, its base branch, the summary of its checks with how many runs pass,
  fail, and are pending, each run with its name, status, and link, its
  review decision, its reviewers, whether that list is complete, and its
  description. Whether it conflicts with its base (`mergeable`:
  `mergeable`, `conflicting`, or `unknown`, from the first Timber after
  0.5.4) is kept when it is one of those; null, a missing field, or any
  other value leaves it out and never makes the entry unreadable (issue
  1027). A run's link is kept only when it
  is `https`, since a commit status may point anywhere. The description
  keeps its line breaks and tabs and is otherwise made safe like any text
  from GitHub (`descriptionText`), cut at 20000 characters, and never
  rendered as markup. Each reviewer keeps its kind (user, team, or bot),
  its name (made safe to show), its state (requested, approved, changes
  requested, commented, or dismissed), and its link, kept only when it is
  `https`. A missing reviewer list, a missing or non-boolean
  `reviewersComplete`, or a reviewer of an unknown kind or state makes the
  entry unreadable, since every Timber with `__app-pr` reports them. Fields
  the app does not use are ignored. `not-github` means the remote is on
  neither github.com nor bitbucket.org. The answer keeps the host,
  `github` or `bitbucket`, from Timber's `pullRequestRepository`; with
  none, as for a remote on neither host or a Timber before 0.1.4, the
  words are GitHub's. A host the app does not know makes the answer
  unreadable, so it is never named as GitHub.
- **Never an empty answer by mistake.** Another exit code, output that is
  not one such record, another schema version, a repository Timber could
  not read (its `diagnostic`), or any entry that cannot be read fails the
  whole answer, with a message. Nothing Timber printed is logged.
- **When.** The interface (`src/mainview/store/store.ts`) reads a
  repository's pull requests when it is first listed, and again each time a
  fetch of it ends, worked or failed. So they follow the background fetch
  interval, wait while the window is hidden as background fetches do, and
  are read again after Fetch now and after the fetch that follows a push or
  an agent's turn (see [fetching](#fetching)), at most every 30 seconds per
  repository. With background fetching off, only Fetch now reads them
  again. A repository with nothing to fetch has no fetch that ends, so
  after it is first listed only a sync action reads them again, and the
  states of its linked issues, which are read when a fetch ends too, are
  not read again on the interval either. That is chosen: with no branch
  tracking a remote, a pull request is unlikely, and counting a fetch that
  never ran as one that worked is what issue 327 fixed. Reads of one
  repository never overlap, and a removed repository's answer is
  forgotten. Background fetches are at least a
  minute apart, so a Bitbucket repository is not read in the background
  more often than Timber asks (Bitbucket allows a user about 1,000
  requests an hour); a read that hit the limit fails every entry, shown
  as "PRs failed".
- **Showing.** `describeRowMarkers` takes the worktree's entry, found by its
  Git-registered path (`pullRequestOf`), and adds the pull request's markers
  from `src/mainview/pull-request-format.ts` after the row's state flags.
  A failure is shown once, as a quiet word on the repository's header, and
  in the workspace header of a selected worktree in it, never on every row
  and never as a dialog by itself. In the workspace header a Bitbucket
  sign-in failure (`bitbucketLogin` on the `PullRequestProblem`) is a
  link-styled button that opens Settings, Machine at its Bitbucket login,
  which takes the keyboard (issue 661); the repository's word sits inside
  its header button, so it stays a word. The pull request's number in the workspace header
  is a link that goes through `openLink`, which opens only `http` and
  `https` links. The words name the host the answer gives
  (`pullRequestHostName`): the link's "Open pull request #N on Bitbucket
  in the browser", "PRs need Bitbucket sign-in" with Settings, Machine,
  Bitbucket login, `timber setup`, or `BITBUCKET_EMAIL` and
  `BITBUCKET_API_TOKEN` in its tooltip, and
  "Bitbucket could not be reached". On Bitbucket, which has no review
  decision, "review required" says the reviewers have not approved yet
  rather than that the repository requires a review, and the checks are
  its build statuses.
- **The Pull request tab.** `PullRequestPanel` shows the selected
  worktree's entry from the same answer, with its words from the pure
  `describePullRequestTab` in `src/mainview/pull-request-tab-format.ts`:
  the pull request, "No pull request yet", "Not read yet" before the first
  answer, or why it could not be read. Under the review decision it lists
  each reviewer with its state, "team" or "bot" beside the name, and an
  Open link when it has one, then a quiet line when there are none or
  Timber's login could not read them all. It reads the store, so it
  changes whenever the pull requests are read again. Showing a pull request
  runs no command, and its controls open links through `openLink`. On
  Bitbucket, its review sentence follows Timber's rule (anyone asking for
  changes, then any approval, then any reviewer), a merged or closed pull
  request says Bitbucket's checks are read only while it is open, and an
  incomplete reviewer list says Bitbucket did not list them all. A
  worktree on a branch with none yet gets a form that runs `timber pr` (see
  [opening a pull request](#opening-a-pull-request)); on Bitbucket its
  Reviewers field offers only who `timber __app-reviewers` lists, since
  the pull requests' Bitbucket reviewers are display names without the
  account ID `--reviewer` takes there.
- **The Review tab (issue 662).** `readReview`, `decideReview`, and
  `syncReview` on the `Engine` run `timber __app-review read|decide|sync
  [--finding=<slug> --pick=<pick> --note=<text> | --question=<slug>
  --answer=<text>] -- <worktree>` in the repository's primary checkout,
  through `createReviewArtifacts` in `src/bun/review-artifacts.ts` (30
  seconds for a read, which uses no network; 5 minutes for a decision or a
  sync, which fetch and push). Values ride in `--option=value`, so a note
  that starts with a dash stays a value. `readReviewRecord` in
  `src/shared/review-artifact.ts` reads the version 1 record (found,
  none, saved, synced, or failed with refused, offline, sign-in-needed, or
  failed) and every review document, a single line through
  `displayText` and text of several lines through `blockText`, and refuses
  a document whose slugs repeat; a Timber without the command ("unknown command
  '__app-review'") is `unsupported`. `readReviewRound` and
  `readReviewShot` read an older round's `review.json` and a shot with
  `git cat-file` from the commit Timber named, after checking the commit,
  round, shot name, and that the repository is listed; nothing writes the
  ref but Timber. The store's part is `createReviewTabs` in
  `src/mainview/store/review-tabs.ts`: one `ReviewTab` per worktree in
  `AppState.reviewTabs`, only the latest read or sync shown, decisions
  queued one at a time per worktree with a newer one on the same slug
  replacing a waiting one, and `reviewUnsupported` until the Timber in use
  changes. Slug-keyed maps are read with `ownEntry`, so a slug such as
  `constructor` is never an inherited value. A tab is the review of one
  branch: a new branch starts a new tab and drops the decisions waiting
  for the old one, and a detached HEAD has none. The sync on a first look
  and the one after a fetch of the selected worktree's repository, review
  or not, run `timber __app-review sync` with no button, as a background
  fetch runs without one; it pushes decisions saved but not pushed, which
  the sync bar names. So does the sync when the Review tab opens (issue
  896): after every store update, `reviewShown` in `src/mainview/on-screen.ts`
  names the worktree whose Review tab draws, and when that changes to a
  worktree the store calls `reviewTabs.opened`, which syncs quietly unless
  a sync of it runs or one succeeded less than `OPEN_SYNC_FRESH_MS` (30
  seconds) ago. A `look` that follows `opened` waits for that running
  sync instead of taking a newer ticket and dropping its answer, and a
  dropped sync or a branch change clears the 30-second freshness window.
  A click on the tab, the new-round chip, and another
  worktree selected while the tab shows all reach it the same way. A decision's answer takes a ticket, so a read
  started before it is dropped. The login Timber names on a decision is kept in
  `Layout.reviewLogins` by repository. The words shown and the message
  sent come from `src/mainview/review-artifact-format.ts`; the panel is
  `ReviewPanel` and `ReviewFinding`. Send to agent reuses
  `SendReviewDialog` with `source="decisions"` as the `send-decisions`
  dialog. `openReviewLine` compares with the base and shows the line
  through `AppState.lineInView`, which the diff marks, opens the gap
  holding, and scrolls to. The mock engine acts out a review with two
  rounds, other viewers, and failed pushes in
  `src/mainview/engine/mock-review-artifacts.ts`.
  A note for Other or an answer is typed into `useTypedText`
  (`src/mainview/components/review-typed-text.ts`, issue 951): the text
  stays in the card, and `decisionOnLeave` decides what leaving the
  field's group runs, on a blur outside it, a press inside it that leaves
  focus outside it, or the card going away. While text is typed and not
  saved, the card holds it in the store with `holdReviewText`, counted in
  `AppState.reviewTextHeld`; `leaveText` saves every held text before
  `showRound` and when the main process asks about quitting. The quit
  question then says what is still being saved or was not saved, and
  quits by itself once nothing is left and no session would end.
  The `ReviewPanel` is keyed by worktree, so a card never carries text
  from one worktree's review to another's.
  The tab's text size (issue 663) is the `reviewTextSize` preference
  (`src/shared/review-text-size.ts`: 0.8 to 1.5, to two decimals, and 1
  for a saved value outside that or not a number). `ReportTab` in
  `ReviewPanel` sets it as `--review-text-size` on the tab's root, and
  the stylesheet multiplies the root's 13px by it, with every text inside
  in em, and the tab's buttons and empty text by it too. Page zoom is the
  main process's (`setPageZoom`) and scales CSS pixels, so the two
  multiply with nothing more to do; only the mock engine's browser test
  measures the tab, which has no page zoom of the app's.
- **Review links (issue 676).** `src/shared/review-link.ts` builds and
  reads `timber://review?remote=&branch=&round=` and matches remotes, all
  pure: `parseReviewLink` reads the text by hand rather than as a URL, as
  engines differ on a scheme they do not know, and refuses anything but
  the three parameters once each, a remote with a leading dash or a query,
  and any space, control, or format character (`\p{Cf}`, such as a
  right-to-left override) in the remote or the branch; `withoutCredentials`
  drops an http(s) URL's user and password, an ssh URL's password, and any
  URL's query and `#` part; `remoteKey` makes `host/path` from the
  scp-like (with a relative or absolute path), ssh, git, and http(s)
  forms, with the host in lower case, no port, and no `.git`, the path in
  lower case only on github.com, gitlab.com, and bitbucket.org, and is
  null for a folder or `file://`, so those match nothing. `listRemotes` on the `Engine` runs
  `git -C <repository> remote -v` (`src/bun/remotes.ts`, only for a listed
  repository, read-only) and `parseRemoteList` keeps one fetch URL per
  name with credentials taken out before the answer leaves the main
  process. Copy link takes the URL of `ReviewRecord.remote`. Where a link
  leads is `resolveReviewLink` in `src/mainview/review-link-format.ts`,
  each place naming the remotes that matched, and `openedText` compares
  them with the remote Timber named once the review is read;
  the store's part is `createReviewLinks` in
  `src/mainview/store/review-links.ts`, which keeps each repository's
  remotes for 30 seconds while links are worked out, and opening is
  `ReviewTabs.open`, which shows the tab once and picks the round asked
  for once, from whichever answer first has them (through the `showTab`
  dependency, only while the worktree is still selected), so later answers
  leave the person where they went; it waits for a sync already running
  rather than starting another, says its failure, and reads after it, and
  answers the rounds for the toast, which tells no review apart from a
  read that failed. `revealWorktree` in the store
  shares `layoutRevealing` with `revealSession`.
  - On macOS, `urlSchemes: ["timber"]` in `electrobun.config.ts` registers
    the scheme, and Electrobun reports a click as `open-url`, which
    `src/bun/index.ts` listens for right after its imports, as a click
    that starts the app can arrive before anything else is set up.
    `createReviewLinkInbox` (`src/bun/review-link-inbox.ts`) keeps the
    newest link `parseReviewLink` reads, dropping anything else, such as a
    file Finder opened, and nudges the window with the payload-free
    `reviewLinkArrived` message once the bridge exists, bringing a shown
    window forward. The window takes the link with `takeReviewLink`, once,
    when nudged and once after its first listing, so a link from before the
    window loaded, or across a reload, is not lost. Linux and Windows have
    no click-to-open, as Electrobun registers schemes on macOS only.
  - The `open-review-link` dialog request carries the link; with none, the
    store fills in a link that arrived while another dialog showed. The
    `new-worktree` request's `selector` fills in Existing branch's field.
    The mock engine's remotes, with `setRemotes` and `arriveReviewLink`,
    are in `src/mainview/engine/mock-remotes.ts`.

In `bun run dev:web`, timber has an approved pull request and one with
failing checks and requested changes, api-server a merged one, and billing
a draft and a closed one on Bitbucket, beside its Jira issue, with
descriptions and check runs that show
every status, a run without a link, and none at all. Their reviewers show
every state, a team, a bot, none at all, and a list Timber could not read
in full (the draft, on Bitbucket). docs-site, once
added, is on neither GitHub nor Bitbucket.
`timberMock.setPullRequests(path, list)` changes one (`null` for the
sample).

## Opening a pull request

The Pull request tab of a worktree on a branch with no pull request yet is a
form that runs `timber pr --result-file`. Timber publishes the branch with the
rules of `timber publish` and opens the pull request on github.com, or
since Timber 0.1.4 on bitbucket.org, with its own login; the form's note
names the host the pull requests were read from. The app never pushes and
never calls GitHub or Bitbucket. The release the app requires, 0.5.0, has
`timber pr --reviewer` with the record's `reviewers` field
(Coding-M8s/timber#174), takes a Bitbucket account ID there, and has
`timber __app-reviewers` (Coding-M8s/timber#240), so none of this has a
version gate of its own.

- **The form.** `PullRequestFormView` in
  `src/mainview/components/PullRequestPanel.tsx`, shown when the worktree's
  entry from `timber __app-pr` is none and it has a branch. Its state lives in
  the store, `pullRequestForms` by worktree id, so leaving the tab or the
  worktree while Timber runs keeps what was typed and the run, and cannot
  start a second one. The tab calls `startPullRequestForm` each time it
  shows the worktree. The first call starts the form: Title as the branch,
  then the last commit's subject once `readHeadSubject` answers, unless
  something was typed first. `defaultPullRequestTitle` in
  `src/mainview/pull-request-create-format.ts` puts the key of a saved Jira
  or Linear link (`titleKeyOf`) first, as `PROJ-123: subject`, unless the
  title already starts with that key in any case, maybe after one `[` or
  `(`. A GitHub link, no link, or invalid metadata adds nothing, and the
  app never guesses a key from the branch name. A later call whose worktree
  has a new head reads the subject again, under the same condition, so a
  form started before the branch had a commit of its own does not keep the
  base's subject. A subject read for an older head is dropped, and a read
  that answers null leaves the title as it is. A later call whose link
  gives another key than the form's `titleKey`, because a link was
  attached, changed, or removed, makes the title again at once from the
  form's last read `subject`, under the same condition, without reading.
  A read that answers later uses the form's key as it is then. A form
  whose worktree left the list is forgotten when the list is read again,
  so one made again at that path starts afresh. Base as `initialPullRequestBase` of the
  saved base, which gives `<remote>/<branch>` for a saved
  `refs/remotes/<remote>/<branch>` and nothing for a saved local branch, a
  commit, none, or invalid metadata, since `timber pr --base` takes only a
  branch on a remote. Empty Base passes no `--base`, and Timber takes the
  saved base and
  says what it needs. The app checks no title, length, or base itself:
  Title is always passed, even empty, and Timber refuses it.
- **Reviewers.** `ReviewersField` in
  `src/mainview/components/ReviewersField.tsx`, a multiselect list in the
  form, and in the one-click dialog, which edits the same form (issue 616).
  The form keeps the reviewers chosen as text of ids separated by commas:
  GitHub logins or `org/team`, or Bitbucket account IDs.
  `pullRequestReviewersFromText` in `src/shared/timber-pr.ts` splits them,
  leaves out empty ones, and keeps each once whatever its case, the first
  kept, so the command shown and the one run list each reviewer once, in
  the order chosen. Timber trims, deduplicates, and refuses a value that is
  not a login or `org/team` on GitHub or not an account ID on Bitbucket,
  more than 15, and a team outside the base repository's owner, all before
  it reads a login or pushes, so the app checks none of that. The field
  writes only ids it listed (`withReviewerToggled`, `withoutReviewerAt` in
  `src/mainview/pull-request-create-format.ts`); the text typed in the box
  is the component's own state and only narrows the list, so it never
  becomes a `--reviewer`.
  Focus or a click on the box opens the list, a `listbox` with
  `aria-multiselectable`, over the fields below, so opening and closing it
  moves nothing. `matchReviewers` lists the suggestions whose name contains
  the text typed (on GitHub the id is the name; a Bitbucket account ID is
  opaque and not matched), every one with nothing typed, chosen ones
  included, at most `SHOWN_REVIEWERS` (100) at once with "N more. Type to
  narrow the list." after them. Each option has a drawn checkbox and
  `aria-selected` for whether it is chosen. `reviewerKeyAction` says what a
  key does, and `reviewerKeyStep` what follows from it (whether the list
  shows, the mark, and the field's value), both pure, so the unit tests
  cover the keys that only a browser can press: the arrows open the list, then move the mark; Space and Enter
  check or uncheck the marked one, so a space can be typed in a name while
  none is marked; Enter with the list open or text typed, and none marked,
  marks the first match and never submits, since submitting publishes the
  branch; only with the list closed and the box empty does Enter submit
  the form; Escape closes the list, and only the next Escape is the
  dialog's; Backspace in the empty box takes out the last chip, but a held
  one does not go on past the text. The mark is kept by id, so it stays on
  the same person when Timber's answer changes the list. A press anywhere
  on the list keeps the focus in the box, so the list stays open, and when
  it opens it is scrolled into view, so a short dialog shows it. The box's
  `aria-expanded` follows whether the list shows. A quiet line beside the
  list, outside it (`reviewerListNote`), says that Timber still reads who
  can review (`reviewerFieldOf` gives `reading` until Timber's first
  answer), that nobody is offered, or that nobody matches; a status region
  mounted from the start carries the same words for screen readers. While
  Timber runs, nothing is offered, the box is read-only with
  `aria-disabled`, and the list closes. Nothing is ever
  checked for the person, Bitbucket default reviewers and code owners
  included.
  `reviewerSuggestions` offers who Timber lists (see
  [who can review](#who-can-review)), in Timber's order except that on
  Bitbucket the default reviewers come first, each once by id whatever its
  case, with a quiet word beside the name: "team", "code owner", "default
  reviewer", or, for two Bitbucket people of one display name, the end of
  each account ID. On GitHub the people and teams the repository's last
  `timber __app-pr` answer lists as reviewers follow, by name, without
  bots, which `--reviewer` does not take, and without the ones Timber
  listed. On Bitbucket those are display names without the account ID
  `--reviewer` takes, so they are not offered. Until Timber answers, and
  when it could not, the field offers what it offered before: the pull
  requests' reviewers on GitHub, nobody on Bitbucket. Since only listed
  entries can be chosen, a reviewer cannot be typed by hand then.
  The host the field works for (`reviewersHostOf`) is the one Timber says
  the pull request opens on, once read, which can differ from the one
  `__app-pr` read with forks, and otherwise the one the pull requests were
  read from. The chosen ones show above the box as chips
  (`reviewerChips`), on both hosts, each with a button that takes it out:
  the id on GitHub, the display name on Bitbucket, with the end of the
  account ID when two people share the name. One no longer offered, after
  a read that failed or left it out, stays chosen and shows by its id on
  GitHub, or by the end of its account ID on Bitbucket. A reviewer Timber
  could not request is named on Bitbucket by the display name
  (`reviewerNamesOf`), since Timber names it by the account ID.
  Quiet lines under the field (`reviewerNotes`), each named by the box's
  `aria-describedby`: on GitHub, the code owners GitHub asks for a review
  anyway, at most ten by name and the rest counted, which are not added as
  `--reviewer`, and "maybe others" when
  Timber could not read that list whole; the lists Timber could not read
  whole, with Timber's reasons, each once; that the person may be offered
  themselves when Timber could not tell their account; and, when Timber
  could not answer, why, and what is offered instead.
- **The last commit's subject.** `readHeadSubject` on the `Engine`, answered
  by `WorktreeCommands.headSubject` in `src/bun/worktree-commands.ts`: for a
  worktree Timber lists in a repository from the list (`findListedWorktree`)
  it runs `git -C <worktree> log -1 --format=%s HEAD --` without optional
  locks (`readHeadSubject` in `src/bun/git-engine.ts`), and answers null for
  anything else, a branch with no commit, an empty subject, or when Git
  could not answer. It changes nothing.
- **One source for the command.** `prResultArguments` in
  `src/shared/timber-pr.ts` builds `pr --title <text> [--body <text>]
  [--base <ref>] [--draft] [--reviewer <name>]... --result-file <path> --
  <registered path>`, one `--reviewer` for each reviewer, in the order
  typed. Each value is its own argument after its option, so a title or a
  description that starts with a dash stays text, which Timber 0.1.3 was
  checked to accept, and a reviewer that starts with a dash stays a value,
  which Timber refuses as no login. The footer words it from that function with `<temporary file>`
  (`pullRequestCommandFor` in `src/mainview/pull-request-create-format.ts`),
  and it follows every keystroke.
- **Running and checks.** `createPullRequest` on the `Engine`, answered by
  `WorktreeCommands.pullRequest`, in the same per-repository turn as `timber
  new`, `open`, and `rebase`. Before it runs anything it checks that the
  request is complete (only text becomes an argument, `draft` is a
  boolean, and `reviewers` is a list of text that is not empty), that the repository is in the list, that Timber lists the
  worktree there with its folder, and that Timber is ready. Each refusal is
  a failure with `ran: false` that ends "Nothing was run." The desktop
  engine asks with no time limit: Timber stops each GitHub request after ten
  seconds, but a push takes as long as it takes.
- **Reading the record.** `readTimberResult` has checked the common fields.
  `readPrResult` then checks the `pr` object: a known `result`, a positive
  whole `number` or null, text or null for `url` and `base`, a boolean
  `published`, and a `reviewers` list, required even empty, whose every
  entry has a `name` that is not blank, a `kind` of `user` or `team`, a
  `result` of `requested` or `failed`, and a `diagnostic` that is text that
  is not blank exactly when it failed and null otherwise. Names and
  diagnostics are made safe to show (`displayText`). Reviewers are listed
  only for created and exists. The app does not compare the list with what
  was asked for, since Timber trims and deduplicates. Created and exists must have succeeded and refused and failed
  must have failed; `number` and `url` are there exactly for created and
  exists; `url` must be an `https://github.com` or `https://bitbucket.org`
  link; a refusal never
  published; and a record that names another worktree is not used. Anything
  else is a failure whose effect is unknown (`published: null`), since the
  branch may have been pushed.
- **Outcomes.** `presentPullRequestCreation` maps each answer. Created: a
  toast, "Pull request #N opened", with "1 reviewer could not be
  requested." (or the count) after it when some failed. Exists: a quiet line above that pull
  request saying it was already open and Timber opened no other. Both stay
  as `reported` in the form until the next read of the repository's pull
  requests after the run. Until then, while GitHub does not list it yet,
  the tab shows its number with "Open in browser". That read shows it, or,
  if it still says none, the form again. Refused: Timber's
  diagnostic, and that nothing was pushed. Failed: Timber's diagnostic, and
  whether this run published the branch, or that it is unknown, never that
  nothing changed. Running it again reports one that was opened as already
  open. Each failure keeps Timber's output in `TimberFailureDetails`, closed
  at first, and stays until a field changes or the next run. A reviewer
  that could not be requested, on created or exists, is a line in
  `reviewerFailures` of the form, "Review could not be requested from
  <name>." with Timber's diagnostic. It shows below the note that names the
  reported pull request, and, once the pull requests read list it, above
  that pull request in the tab, so it never takes the place of what was
  created. Unlike `reported`, a read keeps it: it lasts until "Dismiss"
  (`dismissReviewerFailures`), the next run, or the form is forgotten.
  While a read still lists no pull request, or the pull requests cannot be
  read, it shows above the form or the note in the tab's place.
- **Afterwards.** After every outcome that ran, even a failure, the store
  reads the repository and its pull requests again before it says how it
  ended, so a created pull request shows as soon as the host lists it,
  and the note until then names that host.
- **In the browser.** The mock engine acts out `timber pr`
  (`src/mainview/engine/mock-pr.ts`) and writes the record Timber would,
  read by the same code. Created and exists add the pull request to the
  repository's next answer, and request each reviewer, trimmed and each
  once as Timber takes them, so that pull request lists the requested ones
  with `requested`. A reviewer Timber would refuse is refused whatever the
  ending. `timberMock.endPullRequestResults` chooses the
  ending, and `timberMock.setHeadSubject(path, subject)` the last commit's
  subject (see [reporting outcomes](#reporting-outcomes)).
- **Tests.** `tests/fixtures/timber-pr` holds two refusals recorded from
  Timber 0.1.3 (a remote that is not on github.com, and no title), each
  with the empty `reviewers` list that later Timber writes. Created,
  exists, and two failures are written by hand from the recorded one in the
  form Timber's `docs/ide-contract.md` gives, because recording them would
  open a real pull request. `tests/timber-pr-parse.test.ts` maps each one.
  With the installed Timber, `tests/worktree-pr.test.ts` checks that a
  refusal against a remote on disk changes no file or ref in the worktree,
  the primary checkout, or the remote, with no GitHub login in reach,
  including refused reviewers, one of them starting with a dash, and that
  reading the subject changes nothing. The refusal test checks Timber's
  outcomes only with a Timber whose `timber pr --help` lists `--reviewer`;
  with an older one it still checks that nothing changed.
  `tests/pull-request-create.test.tsx` covers the form, the store, and the
  mock endings.

## Deleting a review

Settings, Repository, Reviews (issue 688) lists a repository's reviews on
its review remote and deletes one, for the pull request's author only. Two
Engine capabilities, both answered by `src/bun/reviews.ts` for a repository
in the list and a ready Timber, run in the primary checkout as an
executable plus an argument array with standard input closed, stopped
after two minutes, nothing printed logged, and never retried:

- **`listReviews`** runs `timber review list --json`. Timber lists
  `refs/timber/reviews/*` on the review remote, fetches them into a private
  namespace to count rounds, deletes that namespace, and reads every
  branch's pull request in one lookup on GitHub or Bitbucket.
  `readReviewList` in `src/shared/timber-reviews.ts` reads version 1 as a
  whole: exit code 0,
  each review's branch, ref, rounds, pull request and `viewerIsAuthor`, and
  whether the pull requests were read; a review remote it could not read is
  Timber's line from standard error. The interface lists only
  `viewerIsAuthor: true`, and reads the list only when asked, since it
  fetches every review.
- **`deleteReview`** runs `timber review delete --branch <branch> --yes
  --json` after the interface asked the person, showing that command.
  `--yes` skips Timber's own question, never its author check: it refuses
  anyone but the pull request's author, with a reason. A branch that starts
  with a dash is refused before Timber runs. `readReviewDelete` reads the
  record whatever the exit code, which must agree with the outcome (0 for
  deleted, absent, cancelled; 1 for refused, failed, or a local review ref
  left behind). One stopped at the time limit says the deletion may have
  landed. The list is read again after every outcome.

The mock (`src/mainview/engine/mock-reviews.ts`) prints what Timber would
and reads it with the same parsers, with controls for unread authorship, an
unreadable remote, and each deletion ending. It answers by host: billing's
pull requests are on Bitbucket, with Bitbucket's links and diagnostics,
`failed` there being a token without the `read:user:bitbucket` scope; any
other repository's are on GitHub. While authorship is unread, a deletion of
a review with a pull request is refused with the same reason and words, as
Timber refuses it (issue 727).

## Who can review

The Reviewers field suggests who can be asked for a review of the worktree's
pull request from one hidden, read-only Timber command, `timber
__app-reviewers -- <registered path>`, run in the primary checkout with
Timber's own GitHub or Bitbucket login. The app never calls GitHub or
Bitbucket and holds no token.

- **The engine.** `readReviewers` on the `Engine`, answered by
  `src/bun/reviewers.ts`: only for a repository in the list, a full
  worktree path, and a ready Timber, run as an executable plus an argument
  array with the path after `--` and standard input closed, stopped after
  30 seconds (Timber stops its network part after 10 and reading code
  owners after another 10), with a record of at most 2 MiB. Nothing Timber
  printed is logged.
- **The record.** `readReviewersRecord` in `src/shared/reviewers.ts` reads
  version 1 (Timber 0.3.0's `docs/ide-contract.md`, "Reviewers for app
  consumers"): found with exit code 0, even with lists incomplete, or
  failed with exit code 1, `not-supported` for a remote on neither
  github.com nor bitbucket.org, about the worktree asked about. Each
  candidate has a kind (`user` or `team`), the id `timber pr --reviewer`
  takes (one word of printable text), a name made safe to show (the id
  when empty), and whether it is a code owner (GitHub) or a default
  reviewer (Bitbucket); at most 3,000. Each incomplete list keeps Timber's
  reason and diagnostic. Anything that does not agree is a failure with a
  message, never a guess.
- **When it is read.** In the background, so the form never waits:
  `startPullRequestForm` starts a read when it makes a worktree's form, and
  again when the worktree has a new commit, since code owners follow the
  files the branch changed. An answer that may read better later
  (`reviewersWorthReadingAgain`: Timber could not be run or read, failed
  for a reason other than the remote, or a list was cut short for any
  reason but a missing saved base, so a login fixed meanwhile is read) is
  read again when the tab shows the form a minute or more
  after it came. Never two reads at once for one form; the last answer
  stays while a new one runs, and only the latest read's answer is kept
  (`suggested.reading` numbers it), so a form forgotten and made again
  drops an older read's answer. The answer lives on the form
  (`suggested`), since it is about one worktree's saved base and commits.
  Timber reads the saved base, not the Base field: a base on another remote
  typed there gives suggestions for the saved base's repository.
- **Tests.** `tests/fixtures/timber-app-reviewers` holds records recorded
  from Timber 0.3.0 (GitHub offline, Bitbucket without a login, a remote on
  gitlab.com, a path that is no worktree) and two found ones written by
  hand in the contract's form, since a found list needs a real login.
  `tests/reviewers.test.ts` reads each, runs a stand-in Timber, and, with
  the installed Timber, reads a real repository with a GitHub remote and a
  CODEOWNERS file offline (code owners listed, collaborators incomplete)
  and with a remote on gitlab.com, checking that no file or ref changes.
  `tests/reviewer-suggestions.test.tsx` covers what is offered, the chips,
  the quiet lines, the background read, and the mock's samples;
  `tests/reviewers-field-browser.test.ts` opens the list on focus, filters,
  checks and unchecks with the keys and a click, takes chips out, tells two
  Bitbucket people of one name apart, and shows the line while Timber reads
  and a failed read on both hosts, in a real browser.

## Linked issues

A worktree made from a Jira, Linear, or GitHub issue shows that issue and
where it stands, read by Timber with its own logins, so the app never reads
a tracker login.

- **The link.** `Worktree.issue` comes from `timber ls --json` (see
  [the worktree list](#the-worktree-list)). Only a linked worktree is read.
- **Asking.** `readIssue` on the `Engine`, answered by `src/bun/issues.ts`,
  with a repository in the list and the worktree's Git-registered path. Only
  while Timber is ready, and only for an absolute path, the main process
  runs `timber __app-issue -- <path>` in the repository's primary checkout,
  as an executable plus an argument array, the path after `--`, with
  standard input closed and a limit of thirty seconds. Timber stops its own
  network part after fifteen, never prompts, and changes no file, ref, or
  issue. It refuses a path that is no registered worktree. This needs a
  Timber with `__app-issue`, which is on Timber's main branch and in no
  release yet. An older one answers "unknown command".
- **Reading.** `readIssueRecord` in `src/shared/issues.ts` is pure. It
  accepts one version 1 record whose outcome agrees with its fields and its
  exit code (0 for found or none, 1 for failed) and whose worktree is the
  one asked about. Found keeps the key, the `https` address, the title, the
  tracker's status name (cut at 40 characters), its category (open, in
  progress, closed), and the assignee, all made safe to show. Failed keeps
  the reason (`offline`, `sign-in-needed`, `not-found`, `forbidden`,
  `failed`) and Timber's diagnostic. Anything else is a failure with a
  message. Nothing Timber printed is logged.
- **When.** The store reads each linked worktree when it is first listed
  with its link or the link changes, and every linked worktree of a
  repository again each time a fetch of it ends, as for pull requests. The
  reads of one repository run one after another, so a fetch never starts a
  tracker request per worktree at once. An answer for a link that changed
  meanwhile is dropped and the new link is read next, a found issue whose
  tracker or key differs from the saved link is a failure, and a worktree no
  longer linked keeps nothing. Answers live in `state.issues` by worktree
  id. Since reads are one at a time and Timber allows a tracker fifteen
  seconds, a tracker that hangs makes a repository with many linked
  worktrees take minutes to go round; the earlier answers stay on screen
  meanwhile.
- **Showing.** `describeIssue` in `src/mainview/issue-format.ts` is pure and
  gives the short form ("PROJ-123 · In Review", "#153 · Open"), a sentence
  for the tooltip, the quiet word when the status could not be read, and
  the link. The row's tooltip adds the short form after the base
  (`describeRowTitle`). The workspace header shows it as a link that opens
  the saved address through `openLink`. The Pull request tab shows an Issue
  section above the pull request in every state (`IssueSection` in
  `src/mainview/components/IssueSummary.tsx`). A failure is a quiet word and
  a tooltip, never a dialog.

In `bun run dev:web`, timber has a GitHub issue that is open and a Jira
issue in review, api-server a Linear issue that is done, and billing a Jira
issue that is offline, a Linear issue that needs sign-in, and link metadata
Timber cannot use. docs-site, once added, has a GitHub issue that is not
found. `timberMock.setIssue(worktreePath, lookup)` changes one
(`null` for the sample).

### Issue suggestions

The app reads the selected repository's open issues that are mine or
unassigned ahead of the New worktree dialog, so it opens with them, lists
them while the Name is empty, filters them
as a Name is typed, and asks Timber's search, with its own logins, only when
those issues may miss a match.

- **Asking.** `searchIssues` on the `Engine`, answered by
  `src/bun/issue-search.ts`, with a repository in the list, a tracker, and
  the typed text (1 to 200 characters). Only while Timber is ready, the main
  process runs `timber __app-issues search --tracker <tracker> --limit 10 --
  <text>` in the repository's primary checkout, as an executable plus an
  argument array, the text after `--`, with standard input closed and a
  limit of thirty seconds. Timber stops its own network part after fifteen,
  never prompts, and changes no file, ref, or issue. It does not take the
  repository's turn, so it never waits behind a command that changes the
  repository. Timber matches key prefixes and title words: Jira through its
  issue picker, GitHub against the 300 most recently updated open issues,
  locally. `__app-issues` is on Timber's main branch and in no release yet.
- **Reading.** `readIssueSearchRecord` in `src/shared/issue-search.ts` is
  pure. It accepts one version 1 search record for the tracker asked about,
  whose outcome agrees with its fields and its exit code, with every issue
  readable (as `readIssueValue` in `src/shared/issues.ts`), and keeps the
  worktree Timber says is linked to each issue. `none` reads as an empty
  list. A Timber without the command (exit 1, nothing printed, "unknown
  command '__app-issues'") is `unsupported`, never confused with a crash.
- **Preloading.** Given a `preload` read, `createIssueSuggestions` in
  `src/mainview/components/worktree-modes/issue-suggestions.ts` reads three
  of the board's lists of a tracker at the same time the first time the
  tracker is wanted, whatever the Name holds: `open` and `assigned`
  (`timber __app-issues open|assigned --tracker <tracker> --limit 50`) and
  `my-sprint` (`sprint --tracker <tracker> --assigned`; a Timber without
  `--assigned` takes up to three runs, joined by `intersectMySprint`, so
  `assigned` runs twice then). `useNameSuggestions` in
  `src/mainview/components/worktree-modes/name-suggestions.ts`, the hook
  New branch and Arena (Beta) share, passes `store.listIssues`
  through `preloadedList`, which keeps only issues a pick can name here
  (`listedHere`): a GitHub project's sprint can hold issues of other
  repositories, and `github:42` names issue 42 of this one. Each list is
  read at most once per tracker and per mode for the dialog's life (each
  mode has its own controller), a failure included,
  only while New branch is the mode shown at its form (`suggestingTracker`),
  or Arena (Beta) is shown and the Timber found makes arenas
  (`arenaSuggestingTracker`), and once the trackers are known. `preloadedIssues` in
  `src/mainview/components/worktree-modes/issue-preload.ts`, pure, makes
  the suggestions from what was read: open issues, and my sprint's issues
  that are not closed, once each, leaving out every issue `otherAssignee`
  (`src/mainview/start-work-format.ts`, the rule Start work uses) names as
  someone else's, and keeping one whose `assignedToMe` is null. My sprint's
  come first, then mine (`assignedToMe` or in `assigned`), then the rest,
  each in the order the lists gave. `assigned` keeps my issues when `open`
  is capped at 50; `my-sprint` only orders them, and its failures are never
  told.
- **Reading ahead.** The store keeps what the suggestions are made from
  in `createIssueSuggestionCache` (`src/mainview/store/issue-suggestion-cache.ts`):
  per repository its trackers, and per tracker the three lists. Once the
  selection or Timber has settled for a second, and then every minute,
  `prefetch` reads for the selected repository whatever was not read, nor
  tried, in the last five minutes: the trackers, then the lists of the
  tracker the dialog would use with nothing picked
  (`defaultSuggestionTracker`). So moving through the sidebar runs nothing
  for each repository passed, and a repository left selected costs at most four
  Timber runs every five minutes, offline included (six with a Timber
  without `sprint --assigned`). Only a running store reads ahead: a store
  stopped or not yet started reads nothing. Only answers that do not change by themselves are kept (a list,
  an empty one, a setting that is missing, a refused login, a Timber
  without the command); an offline or failed read answers with what was
  kept, so a passing failure never empties a list read before. Two reads of
  the same list at once share one run; tracker reads are never shared, and
  an older one that answers last is not kept, so a read after a settings
  change never takes an older answer. A saved setting drops what was kept
  for that repository (or every one, for machine defaults), and reads
  begun before the save keep nothing, so the dialog never shows issues of
  a tracker the save changed. The store's
  `readIssueTrackers` goes through it too. When New branch opens,
  `createNewBranchModel` starts from the kept trackers, the controller
  starts each list from the kept one (the `kept` option, filtered by
  `listedHere` as the reads are), and `useNewBranchMode` tells it the empty
  Name in a layout effect, so the list is in the dialog's first paint. The
  three lists are still read again behind it, and fill in as above.
- **Empty Name.** `preloadNote` gives the list as soon as one read has an
  issue to list, under `describeSuggestionList` of the board's words
  ("Open issues in GitHub, yours or unassigned, 23 issues", "23+" when
  `open` was capped, ", may be incomplete" when `open` failed). As the other
  lists answer, the list is rebuilt keeping whether it is open and the
  highlighted issue, found again by tracker and key. With nothing to list,
  "Reading open issues" stays until `open` and `assigned` answered, then the quiet
  line names `open`'s failure, else `assigned`'s, else says no open issue
  is mine or unassigned. Escape with nothing highlighted is left to the
  dialog. The list, for an empty Name or typed text, opens by itself only
  while Name has the keyboard, so a late answer or a tracker picked below
  never covers the fields.
- **Typing.** Typed text filters the preloaded issues at once, in the same
  call, on `issueMatch` (`src/shared/issue-search.ts`, also the mock
  engine's search): a key that starts with the text, or a title holding
  every word of it, case ignored. Timber's search is asked only when no
  preloaded issue matches, or `open` was capped, failed, or is still read
  (`settlesText`), so a failed or slow read leaves typing as it was. That
  search starts once typing pauses for 250 ms, at most one runs at a time,
  and only the latest text waits behind it. A read that answers while a
  search waits, and settles the text, drops that search. The search's
  issues go under the local matches (`mergeUnder`), never someone else's
  and never twice, so they never move a local match, and arrows and Enter
  work on the local matches while it runs. Answers are kept by tracker and
  text for the dialog's life, so typing back to earlier text shows its list
  at once. An answer for text no longer in the field is kept but not shown.
  The tracker is the one picked in the Tracker field, else Timber's default,
  else the only one set up; another tracker's issues never show. A Name
  that already names a tracker (`jira:ENG-4`) is not searched. Sign-in
  needed, not configured, not found, forbidden, and a Timber without the
  command stop the searches of that tracker (or of all, for the last, which
  also stops the reads) until the dialog opens again, and show at once for
  newer text too; offline and failed
  ask again on the next text. Each shows a quiet hint under Name, beside
  any local matches, never a dialog.
- **Arena.** The arena's Name or ticket field (issue 529) is the same
  `NameField` and controller. Its form reads the trackers once, the first
  time the mode shows, and has no Tracker field, so it suggests from
  Timber's default tracker, else the only one set up. `timber arena new`
  takes a plain name or a ticket key such as `ENG-12`, never `github:42`,
  so the controller's `pickedName` option is `issueArenaName`
  (`worktree-modes/arena-form.ts`): `GH-<n>` for GitHub, as Timber names a
  GitHub issue's ticket, and the key in capitals for Jira and Linear. Such a
  name reads as text, so the controller remembers what a pick filled in and
  lists and searches nothing until it is edited. A pick also stops what the
  controller waited for, as a name that is the text typed, such as `TIM-88`,
  changes nothing the field would tell it. `ArenaForm.pickIssue` sets
  the name and fills the task with the issue's title and link
  (`issueArenaTask`), unless the person wrote the task: only an empty task, or
  one the last pick filled, is replaced. The arena's fields are drawn again
  when the mode shows, and the keyboard goes to the field only when the
  switch is clicked, so `useArenaMode` tells the controller the field lost
  the keyboard while the mode is hidden, and the list waits for the field's
  focus. While the command runs, nothing can be picked, as in New branch.
- **Showing.** `NameField` in
  `src/mainview/components/worktree-modes/name-field.tsx` draws the list
  over the fields below Name. Nothing is highlighted at first, so Enter on
  typed text still creates. Arrow keys move the highlight, Enter or a click
  fills Name with `github:42` or `jira:ENG-42` (the arena's with `GH-42` or
  `ENG-42`, see above), and Escape closes the list
  without closing the dialog (on the opening list, only with an issue
  highlighted). Leaving Name closes it too, so it never covers
  the fields below; another tracker's list is dropped at once. Each row shows the key, the title, the
  tracker's status name, and "Has a worktree" for an issue already linked
  to one. The opening list has its caption as a first row that cannot be
  picked, and as the listbox's label. The quiet note under Name is a
  status region, so it is read out when it changes.

In `bun run dev:web`, the samples' trackers hold a few GitHub, Jira, and
Linear issues (`sampleIssueSearch` in `src/mainview/engine/mock-issues.ts`);
TIM-88 and #41 have worktrees. `timberMock.setIssueSearch(result)` makes
every search answer `result` (`null` for the samples).

### Issues board

Each repository's board lists issues that Timber reads with its own logins.

- **Asking.** `listIssues` on the `Engine`, answered by
  `src/bun/issue-lists.ts`, with a repository in the list, a list, and a
  tracker. The board's two toggles, Current sprint and Assigned to me, make
  four lists (`listOf` and `togglesOf` in `src/shared/issue-lists.ts`):
  `open` (neither), `sprint`, `assigned`, and `my-sprint` (both). Only while
  Timber is ready, the main process runs `timber __app-issues <list>
  --tracker <tracker>` (with `--limit 50` for `assigned` and `open`, and
  `sprint --assigned` for `my-sprint`) in the
  repository's primary checkout, as an executable plus an argument array,
  with standard input closed and a limit of thirty seconds. It reads up to 8
  MB of record: a 500-issue sprint is far less. It changes no file, ref, or
  issue and does not take the repository's turn. The tracker is always
  named, so the board never depends on a default it did not see; with no
  default and none named, Timber answers not configured. A Timber older
  than `--assigned` (0.1.4 and before) exits 1 with "unknown option
  '--assigned'" and prints nothing (`isAssignedOptionUnknown`). Then the
  main process reads `sprint`, and, only when some issue does not say
  whether it is the person's (`assignedToMe` null, as from 0.1.4), also
  `assigned`, and joins them with `intersectMySprint`: it keeps the
  sprint's issues by `assignedToMe`, else by address in the assigned list
  (an address, since a GitHub project can hold issues of several
  repositories). That join is lossy, so its result is `partial`. Only the
  sprint's own `not-configured` passes through as `not-configured`, so the
  assigned list can never hide the sprint. Any other failure, a crash
  included, is read as usual and never falls back.
- **Reading.** `readIssueListRecord` in `src/shared/issue-lists.ts` is pure.
  It accepts one version 1 record of the list and tracker asked about, whose
  outcome agrees with its fields and its exit code, reading each issue as a
  search does (`readListedIssue`). A found sprint must say its sprint and
  source; other lists must not. `my-sprint` reads a record whose `query`
  is `sprint`, and every issue in it must have `assignedToMe` true, since
  nothing else shows that Timber applied the filter; otherwise the record
  is refused. An empty list is `found` with no issues.
  A Timber without the command is `unsupported`. Each issue's
  `pullRequests` (the open pull requests the tracker links to it: number,
  address, head branch, `fromFork`, `draft`) and `blockedBy` (the open
  issues the tracker links as blocking it: key, title, address) are read
  leniently: Timber never fails a list over its links and an older Timber
  leaves the fields out, so a field that is missing, null, or cannot be
  read makes that issue's field null and leaves the rest of the list as
  read. `assignedToMe` and `blocked` are read the same way: anything but a
  boolean is null, unknown.
  Within the field it is strict: one entry that cannot be read (a number
  that is not a positive whole number, an address that is not `https`, an
  empty branch, one with a control character or over 255 characters, or a
  flag that is not true, false, or null) makes the whole field null, never
  a partial list. A blocker needs a key that is not empty, a title that is
  text, and an `https` address. The head branch is kept exactly as the tracker gave it.
  `labels` (issue 629) are read the same way: a list of names that are
  text and not blank, each made safe with `displayText` and cut at 100
  characters, else null. `projectStatus` is a name read so, else null:
  Timber sets it only on a GitHub sprint read from a Project iteration.
- **Board or List (issue 629).** The layout's `issueViews` keeps the
  view chosen per repository (`chooseIssueView`, written to the settings
  file only once one is chosen). `shownIssueView` in
  `src/mainview/issue-view-format.ts` gives it, else a List for GitHub
  without a Project and a Board for the rest. `IssueTrackers` carries
  `githubProject`, the effective `[github].project` (`issueTrackersOf`, so
  the main process and the mock agree); `[github]` turned off is none.
  `src/mainview/components/IssueViews.tsx` draws both views with the same
  per-issue actions; `IssueParts.tsx` holds the label chip (`labelColor`,
  a hash of the lowercased name into the five theme tag colors) and the
  initials (`initialsOf`), with nothing of the board, for later use in an
  issue's details. `LabelChips` shows the first `CARD_LABEL_LIMIT` (3) of
  a card's labels or `ROW_LABEL_LIMIT` (4) of a row's, both beside
  `shownLabels`, and a "+N more" button (`moreLabelsName`) for the rest,
  issue 765. Whether the rest is shown is that component's own state,
  so each card and row has its own and nothing is saved. The rest goes
  in a `.label-chips-rest` box with the button last, so the button is one
  element open and closed and keeps the keyboard; in a List row that box
  takes the cell's width (`width: 0; min-width: 100%`) and wraps below the
  first labels, which keep one line (`min-width: max-content`), so opening
  one row neither widens the Labels column nor squeezes it below the first
  labels; it gives up at most the button's width. `issueStatusShown` colors a Project Status by its option's
  category once the options are read, else by the issue's open or
  closed. The sprint bar counts closed issues of those listed
  (`sprintProgress`), by their option's category when laid out by a
  Project, so it agrees with the columns; Timber's record has no sprint
  dates.
- **A Project's Status columns (issue 629).** `readIssueStatuses` on the
  `Engine`, answered by `src/bun/issue-statuses.ts` (60 seconds for the
  bridge), runs `timber __app-issue <key> --details --tracker <tracker>`
  the same way as a list: argument array, standard input closed, thirty
  seconds, read only, never the repository's turn, for a repository in
  the list while Timber is ready. The key must have the whole shape of
  the tracker's issue (`isIssueKeyOf`), so it never reads as an option.
  `readIssueStatusesRecord` in `src/shared/issue-statuses.ts` keeps only
  `allowedStatuses` of a version 1 record of that key (a Jira or Linear
  key compared in upper case, as Timber checks it) and tracker whose
  outcome, fields, and exit code agree; at most 100, each a name that is
  not blank and a known category. A Timber without `--details` (0.4.0)
  exits 1 with "unknown option '--details'" and no record: `unsupported`.
  The store reads them after a list is read (`statusesOnBoard`), only for
  GitHub with `githubProject` set, a found list, and an issue of the
  selected remote's repository with a Project Status (`projectIssueKey`,
  since Timber looks a number up there); once, until a Refresh marks them
  stale (`statusesFresh`). `withStatuses` keeps the last options found
  across a failed read. `projectStatusesFor` lays a list out by them only
  when some issue has a Project Status, and `projectColumns` makes a
  column per option in order, empty ones too, with "No status" first for
  the rest, matched without case. Otherwise, on GitHub, `boardColumns`
  applies, through `statusGroupColumns`, so every column carries the
  category its dot shows (none for No status), and
  `describeStatusesNotRead` says why on a Board; Jira and Linear have a
  column per status (`trackerColumns`, issue 631, below). The whole record is read
  for the details panel (issue 632, next).
- **An issue's details (issue 632).** `readIssueDetails` on the `Engine`,
  answered by `src/bun/issue-details.ts` (60 seconds for the bridge), runs
  the same command as `readIssueStatuses`, the same way, through the shared
  `runIssueDetails` and `checkedDetailsRequest` of
  `src/bun/issue-statuses.ts`. Both reads open the record with
  `openIssueDetailsRecord` in `src/shared/issue-statuses.ts` (key, tracker,
  outcome, fields, and exit code agree; a Timber without `--details` is
  `unsupported`, each read with its own message).
  `readIssueDetailsRecord` in `src/shared/issue-details.ts` then needs the
  whole issue: the `Issue` part as `readIssueValue` reads it, a
  description that is text or null, a priority name or null, the allowed
  statuses, `moreComments`, and at most 100 comments, each with an id, a
  body, an author that is null or an id and a name (kept as the name), and
  a time that is null or text (kept only when it is an ISO time). Any part
  that cannot be read fails the read. Markdown keeps its line breaks:
  `detailsText` turns other control characters into U+FFFD and ends a text
  past 65,536 characters, where `displayText` would turn a line break into
  a mark. The panel's state is the board's `details`
  (`src/mainview/store/issue-details.ts`): the issue shown by tracker and
  key (`showsIssue`, a Jira or Linear key without case; `showsListed` also
  matches a GitHub card's address), the latest answer, the last details
  found, kept across a failed read, and how the last comment went. Each
  read is numbered (`read`), and only the newest one's answer lands, so
  Refresh and the read after a comment cannot land out of order, and an
  answer about another issue lands nowhere. `detailsHere` opens a GitHub
  issue in the panel only when its address is in the selected remote's
  repository (`githubRepository`), titles and blockers alike, since
  Timber reads a bare number there; any other opens in the browser, and a
  found record whose address names another repository is refused
  (`checkedAnswer`). The store's
  `openIssueDetails` reads it, `refreshBoard` reads it again with the
  lists, and `closeIssueDetails` drops it. `postIssueComment` runs the
  existing `updateIssue` with `{ tracker, comment }` once, never retried,
  and `commentOutcome` calls it posted only when Timber says the comment
  was added; a run stopped, offline, or unreadable may have added it. The
  details are read again after any outcome. `IssueDetailsPanel.tsx` draws
  the panel, `issue-details-format.ts` its words, chips (`detailChips`),
  and the command shown (`commentCommand`, through `issueUpdateCommand`, so
  the comment is left out). `MarkdownView` takes `onOpenFile` as optional:
  without it, as for tracker text, a path is shown and not followed.
- **Assigning (issue 633).** `listIssuePeople` on the `Engine` runs
  `timber __app-issues people --tracker <tracker>` the same way as the
  custom filters (`listIssuePeople` in `src/bun/issue-lists.ts`, the
  lister's `people`, 60 seconds for the bridge), read by
  `readIssuePeopleRecord` in `src/shared/issue-people.ts`: each person's
  `id` (what `--assignee` takes: a GitHub login, a Jira account ID, a
  Linear user ID), name (cut to 100 characters; a blank one shows the ID),
  and `me` (true, false, or null when Timber could not read the account),
  each once, and `truncated`. A Timber without the query (0.4.0) answers
  `query: null`, read as `unsupported`. Assigning is the existing
  `updateIssue`: `IssueUpdate` takes `assignee` (`me`, `none`, or an `id`),
  passed and shown as `--assignee=<value>` before the `--` and the key; the
  record's `assignee` part (`set`, `unknown-person`, `not-asked`,
  `not-attempted`, and the `id`) is read by `readUpdateDetail`, and a
  record without it, from an older Timber or a bot's update, is
  `not-asked`. `readIssueUpdate` reads Commander's "unknown option
  '--assignee" as `unsupported` with `UNSUPPORTED_ASSIGNEE_MESSAGE`, which
  says nothing was changed, since Commander refuses before any request.
  The board keeps the people by tracker (`people` in
  `src/mainview/store/issue-board.ts`, `withPeople`, a failed read keeping
  a list found before) and the issues being assigned (`assigning`, by
  `assignKey`). The store's `readIssuePeople` reads a tracker's people the
  first time a menu opens, and `refreshBoard` reads those read before again;
  `assignIssue` runs one update of an issue at a time, never retried, says
  how it went in a toast (`describeAssigned`), and then reads the board's
  lists and, when it shows the issue, the panel again, whatever happened.
  `assigneeMenu` in `src/mainview/issue-assign-format.ts` makes the menu:
  each person, then Unassigned, the current assignee checked when exactly
  one person has the board's name for them (without case), "Me" first when
  no one is marked as the account, and only Me and Unassigned, with why,
  when there is no list. `AssigneeMenu.tsx` draws the button and the menu
  for the List and the panel's Assignee chip (`AssigneeControl` in
  `IssueViews.tsx`), its keys decided by `assigneeMenuKey`, and a card's
  Assign to me; `assignActions` in
  `IssuesBoard.tsx` offers them only where `detailsHere` is true, so a
  GitHub issue of another repository is never assigned by its number here.
  Start work (`src/mainview/start-work-format.ts`) no longer refuses an
  issue someone else has: `initialQuestion` names them in `others`, and
  `assignOption` passes `--assign` when nobody else has it, `--reassign`
  once the person ticked "Assign to me, replacing ...", and no option
  otherwise. `NewWorktreeRequest.assign` takes `reassign`, which the main
  process lets through beside an issue selector only. When Timber refuses
  `--assign` because someone took the issue since the board read it, the
  model fills `others` from Timber's `previous` and asks.
- **Priority, sprint, milestone, and labels (issue 634).** Setting them
  is the existing `updateIssue`: `IssueUpdate` takes `priority` (a name),
  `sprint` (`current` or `none`, `SPRINT_CHANGES`), and `milestone` (an ID
  from `listMilestones`, or `none`), passed and shown after `--assignee`
  as `--priority=`, `--sprint=`, and `--milestone=`, in the order Timber
  writes them (`boardOptions` in `src/shared/bots.ts`); labels are the
  existing `addLabels` and `removeLabels`. `isIssueUpdate` refuses an
  empty or NUL-bearing value and any other `sprint`. The record's
  `priority`, `sprint`, and `milestone` parts are read by
  `readBoardParts`, each `not-asked` when a record has none (an older
  Timber, or a bot's update), and `FIELD_PARTS_NOT_ASKED` builds them for
  updates that ask for none. `readIssueUpdate` reads Commander's "unknown
  option '--priority" (or `--sprint`, `--milestone`) as `unsupported`
  with `UNSUPPORTED_FIELDS_MESSAGE`. Listed issues carry `priority`
  (`readListedPriority` in `src/shared/issue-search.ts`), kept exactly as
  Timber named it, since `--priority` matches the name, and left out when
  the record has none. `src/mainview/issue-fields-format.ts` makes each
  field's menu (`priorityMenu`, `sprintMenu`, `milestoneFieldMenu`,
  `labelsMenu`), the change an entry makes (`changeOf`, `fieldUpdate`),
  the command shown, and the toast (`describeFieldChanged`); Timber lists
  no tracker's priorities or labels, so those menus hold what the board's
  lists hold, plus Linear's fixed priorities and Jira's defaults
  (`KNOWN_PRIORITIES`). `priorityMark` turns a priority name into a level
  and filled bars for `PriorityMark` (`IssueParts.tsx`), drawn on each card
  and in the List's Priority column. `fieldActions` in
  `IssuesBoard.tsx` builds the menus only where `detailsHere` is true,
  with `sprintStateOf` saying where the issue is (in the sprint on a
  sprint list, else unknown) and `sprintNotSettable` keeping a sprint read
  from a GitHub milestone or a saved Jira query as text.
  `FieldMenu.tsx` draws a chip's button and menu, sharing
  `useChoiceMenu` (`ChoiceMenu.tsx`) with Assign to, so the keys and focus
  are one implementation. The board keeps the fields being set
  (`changing`, by `fieldKey`: issue and field), and the store's
  `changeIssueField` runs one change of a field of an issue at a time,
  never retried, says how it went, and reads the lists and the panel
  again. The mock engine acts the changes out in
  `src/mainview/engine/mock-issue-fields.ts`: Jira's default and Linear's
  priorities, the sample milestones, a sprint taken out of the sprint
  list, and labels on the next read, a value it does not have refused with
  nothing written, and `setMilestoneOption(false)` refusing the options as
  0.4.0 does.
- **Moving an issue (issue 631).** `IssueUpdate` gains `anyDirection`,
  added as `--any-direction` after `--status` (and `--close`); bots'
  events never set it. `readMoveSupport` on the `Engine`, answered by
  `src/bun/issue-moves.ts` (15 seconds, 30 for the bridge), runs `timber
  __app-issue-update --tracker=<tracker> --any-direction -- <key>`, which
  Timber's contract refuses with a failed record before reading a login,
  since there is no `--status`; `readMoveSupport` in
  `src/shared/issue-moves.ts` reads any record as `any-direction`,
  Commander's unknown option as `forward-only` (0.4.0), and its unknown
  command as `unsupported` (0.2.0). `moveUpdate` makes the update of one
  move, always stating `anyDirection` (false from a forward-only Timber,
  which adds nothing to the command), `moveCommand` the command shown,
  and `readMove` reads the result: `moved` or `already-there` went
  through, `already-further` did not, and a failure keeps Timber's words.
  `readIssueUpdate` reads the unknown option as `unsupported` with the
  board's words. A Jira or Linear Board has a column per status:
  `trackerStatuses` in `src/mainview/issue-view-format.ts` orders the
  statuses the board learned (`BoardMoves.trackerStatuses`) with those
  listed now by category, and `trackerColumns` lays them out, ids
  `status:<name>`; `projectColumns` does the same for a Project's options
  through the shared `columnsByStatus`. `learnStatuses` adds only new
  names after those known. `withStatusesSeen` learns a list's statuses;
  `withStatusesRead` learns those Timber said an issue can move to, the
  first read giving the order (Linear's workflow order) ahead of those
  only listed, later ones appending. Refresh keeps them, so after a move
  and its read every column stays where it was.
  `src/mainview/issue-move-format.ts` works out `moveChoices` for one
  issue: reading, none with the reason (support unread or unsupported,
  GitHub without a Project or another repository's issue, no statuses
  known), or targets, the Board's statuses (`boardStatuses`: the
  Project's options, or those of the Jira or Linear board) but the one
  the issue is in, each with its command, disabled with the reason when a
  forward-only Timber cannot reach it (`RANK` of the category on Jira and
  Linear, a closed issue on GitHub) or when the statuses read for the
  issue leave it out (`workflowBlock`; only a read that found them). A
  column is one status, so `targetIn` finds a column's target by name.
  The board keeps `BoardMoves` (`src/mainview/store/issue-moves.ts`):
  `moveSupport`, read once per board; `moveStatuses` by tracker and key,
  dropped on Refresh, along with `moveSupport` unless it moves both ways
  (`withMovesForgotten`), so a newer Timber is noticed without a restart;
  `trackerStatuses`; `moving`, the cards whose move runs, which
  `withMovesShown` draws in their new place; and `moveNote`, the line
  about the last move or a refused drop (`withMoveRefused`). The store's
  `movesOnBoard` runs after each list read: it learns the list's
  statuses and reads which moves Timber makes and, until a read gave the
  board's statuses, where the first issue listed can move, so a card
  dragged at once can drop. `prepareMove` reads what is missing as a card
  is pressed, and `moveIssue` runs `updateIssue` once, puts the card back
  at once on a failure, reads the board again after any outcome, and only
  then takes a moved card off `moving`, so it never flickers back. Those
  reads go one after another (`readAfterMove`): a read already running
  when a second move wrote could hold the issue as it was, and the board
  skips a read asked for while one runs. On GitHub with a Project set but
  its options not read (another list, or a failed read), `prepareMove`
  reads the issue's own (`needsOwnStatuses`). `refuseMove` puts why a
  drop moved nothing in the note.
  `src/mainview/card-drag.ts` decides, without a window, when a press
  drags (`draggingCard`, with the repository drag's threshold, in any
  direction), whether a release drops (`droppedPress`), what the column
  under the pointer says (`columnVerdict`: move with the command, why
  not, or here), what a drop does (`dropVerdict`, `settleDrop`), and that
  only the columns there when a drag began show until it ends
  (`steadyColumns`). `BoardDrag.tsx` holds the pointer drag (`useCardDrag`,
  pointer capture, and `elementFromPoint` for the column under the
  pointer, read from `data-column-id`), the column's line (`ColumnHint`),
  and the ghost. `MoveMenu.tsx` is the keyboard's menu, drawn over the
  page in a portal, since a card's column scrolls and
  `content-visibility` clips it.
- **Holding.** `src/mainview/store/issue-board.ts` keeps each answer by
  tracker and list, and the latest good one apart, so an answer that comes
  late lands on its own list and a failed read leaves the last good list on
  screen. `boardView` derives what shows: the tracker (picked, else Timber's
  default, else the first set up), the lists not set up (`hiddenLists`:
  whose latest answer is `not-configured`; `sprint` and `my-sprint` need the
  same setting, so both are not set up when the newer of their two answers
  says so), and the list shown (`shownList`: the one remembered in the
  layout's `issueLists`, else the first set up of `sprint`, `assigned`,
  `open`, `my-sprint`). The layout keeps the list, so the toggles need no
  new field and a list remembered before the toggles maps to them as is.
  `boardToggles` says, for each toggle, whether it is on and which list not
  set up flipping it would show; such a toggle is disabled and points at
  that list's hint. A read whose list turns out not to be set up shows the
  next list; when a toggle was turned to it, the list shown before comes
  back and is remembered again. Whenever the list shown changes, it is read
  if it never was or its own answer still says not set up, so both toggles
  remembered come back with a fresh read once the sprint is set up. Opening the board and Refresh read the trackers
  (`readIssueTrackers`), the list shown, and each list not set up, so one
  set up since comes back; a sprint not set up is asked about once, as
  `sprint`, never as `my-sprint` too. That read contacts nothing when the
  setting is still missing. Nothing reads on a timer.
- **Board custom filters (issue 628).** `listBoardFilters` on the `Engine`
  runs `timber __app-issues board-filters --tracker jira` the same way
  (`listBoardFilters` in `src/bun/issue-lists.ts`, 60 seconds for the
  bridge), read by `readBoardFiltersRecord` in
  `src/shared/board-filters.ts`: each filter's ID (Timber's rule, a whole
  number of 1 to 18 digits not starting with 0, `isFilterId`), name, and
  description (cut to 300 characters, blank as null), in board order, each
  once. A Timber without the query (0.4.0 and before) answers a failed
  record whose `query` is null, with no tracker; that is checked first and
  read as `unsupported`. GitHub, Linear, and Jira without `[jira].board`
  answer `not-configured`. The ticked filters narrow a list of the board:
  `listIssues` takes their IDs as `boardFilters`, which the lister checks
  with `requestedBoardFilters` (a list of valid IDs, each once, at most
  `BOARD_FILTER_LIMIT`, 20, as Timber takes) before running anything, and
  `issueListArguments` adds a `--board-filter <id>` per ID to the list's
  own arguments; a narrowed `my-sprint` never falls back to two runs.
  `readIssueListRecord` then wants a found record's `boardFilters` to name
  exactly the IDs asked for, read in board order onto the result; without
  filters asked for, the field is not read, since an older Timber prints
  none. The Saved filter select of issue 538, its `src/shared/saved-filters.ts`,
  and `listSavedFilters` went with Timber's `filters` and `filter <id>`
  queries; all three came back in a new shape with issue 664, below.
  The board keeps each narrowed list's answers under `boardKey(tracker,
  list, ids)`, the IDs sorted, so a late answer of other ticks never shows
  and the same ticks in another order share answers. Each tick starts its
  own read; answers land under their own keys, so rapid ticks are correct
  without a debounce, at the cost of one kept answer per set visited.
  Under custom filters only the sprint can be not set up
  (`hiddenLists(..., true)`): the board stands in for the Jira project Open
  issues needs. Every sprint-list answer of a tracker, plain or narrowed,
  counts for the sprint family. `boardView` takes the ticked filters (the
  layout's `issueFilters`, by repository, a list of `{ id, name }` in board
  order) and applies them only on a Jira board once its filters were read
  in this run, unless that read said unsupported or not set up
  (`shownFilters`), named as the latest read names them. So a Timber
  without `--board-filter` is never sent one, and `readBoardLists` awaits
  the filters read before the lists when the board opens with ticks
  remembered and no filters read yet, then skips a list that read already
  read once the ticks applied, so it is read once. `filterMenu` says what the menu
  offers: the filters found, else the ticked ones alone while reading or
  after a failed read, so they can be unticked; the last filters found
  stay while a later read fails. `toggleBoardFilter` computes the new ticks
  in the store from the layout (`toggledFilters`: board order, at most 20),
  never from what a render saw. Only ticked filters not among a found read
  (`goneFilters`) are unticked, and their names are kept on the board for
  the hint (`goneFilters`, replaced by a later read, cleared by the next
  tick); the list is then read without them. A narrowed list's `not-found`
  never unticks: Timber answers that for an unknown filter, a wrong board,
  or a wrong site alike. A renamed filter is remembered by its new name,
  from either answer. The filter hints (gone, or not read with Timber's
  reason) are drawn apart from the lists' hints, so they never offer Issue
  tracking settings, which cannot add a filter. The menu is
  `CustomFiltersMenu` in `src/mainview/components/CustomFiltersMenu.tsx`:
  a button with `aria-haspopup="dialog"` and a non-modal `role="dialog"`
  under it with a search box, native checkboxes, and a `role="status"`
  line from `filterMenuNote`. The layout reads `issueFilters` leniently: a
  value that is not a list, as the single saved filter issue 538 wrote, is
  none, and an older app reading a list skips it as an unreadable filter.
  When `[jira].board` gives way to `sprint_jql` during a run, a narrowed
  sprint's not-configured answer can stay the sprint family's newest until
  Refresh, hiding Current sprint with that answer's words.
- **Saved filters (issue 664).** `listSavedFilters` on the `Engine` runs
  `timber __app-issues filters --tracker jira` the same way
  (`listSavedFilters` in `src/bun/issue-lists.ts`, 60 seconds for the
  bridge), read by `readSavedFiltersRecord` in `src/shared/saved-filters.ts`:
  each filter's ID (`isFilterId`), name, owner (cut to 100 characters,
  blank as null), `mine`, and `starred`, in Timber's order (starred, owned,
  shared), each once, with the record's `truncated` (Timber stops at 200).
  Two older Timbers are unsupported: one between board custom filters and
  this list (a200a62) answers the unknown-query record (`query: null`),
  and 0.4.0 knows `filters` in its older shape, told apart by the missing
  `boardFilters` field every later Timber prints, found or failed. GitHub
  and Linear answer `not-configured`. The ticked ones narrow a list:
  `IssueListRequest.savedFilters`, checked by the lister with
  `requestedSavedFilters` (whole-number IDs, each once, at most
  `SAVED_FILTER_LIMIT`, 20) before anything runs, and `issueListArguments`
  adds a `--filter <id>` per ID after any `--board-filter`; a narrowed
  `my-sprint` never falls back to two runs. `readIssueListRecord` wants a
  found record's `filters` to name exactly the saved IDs asked for (read
  by `readAllApplied` beside `boardFilters`) onto `savedFilters`; without
  saved filters asked for, the field is not read. The store carries both
  kinds as one `ListFilters` value (`{ board, saved }`) through
  `boardKey` (`filters:<ids>` then `saved:<ids>`, each sorted),
  `labelKey`, `BoardListRead`, `listsToRead`, and `listOnBoard`, so no
  call site can drop one kind; `viewFilters` makes it from a `BoardView`,
  whose `savedFilters` are `shownSavedFilters`: the layout's
  `savedIssueFilters` (by repository, `{ id, name }` in the order ticked,
  kept apart from `issueFilters` because an older app reads every entry
  there as a board filter), applied on Jira once the saved filters were
  read in this run unless that read said unsupported or not set up. Under
  saved filters only the sprint can be not set up, as under custom
  filters: Timber's `open --filter` needs no `[jira].project`.
  `readBoardLists` awaits both filter reads before the lists when either
  kind has ticks and was never read, and then neither read follows a
  changed view itself (`follow` false): the lists are read after both, so
  the list is read once, with every option. `savedFiltersOnBoard` reads
  them beside `filtersOnBoard`; after an unsupported answer it first awaits
  this round's custom filters read and is skipped when that one is
  unsupported too (0.4.0, whose `filters` asks Jira for its older list), so
  a Timber updated meanwhile is read on that same Refresh. A Timber with
  custom filters only is asked again on Refresh, since its unknown query
  contacts nothing.
  `goneSavedFilters` unticks only against a found list that is not
  `truncated`; a list's `not-found` never unticks. `filterMenu` now
  answers two `FilterGroup`s, `board` and `saved`, each hidden, reading,
  failed, or found, and hides the menu only when both are hidden, so a Jira
  board without `[jira].board` shows the saved filters alone.
  `toggleSavedFilter` keeps the order ticked (`toggledSavedFilters`), since
  `AND` does not depend on it and Jira's order changes with a star.
  `CustomFiltersMenu` draws each group under an `h3` in a `role="group"`
  labelled by it, the saved marks from `describeSavedMarks`, one
  `role="status"` line from `describeFilterMenuNote` (the whole matrix of
  both groups' states, the search, each group's cap with its own words,
  and saved filters cut off at 200 (`savedFiltersCut`), in
  `src/mainview/issue-board-format.ts`), and a `<code>` foot from
  `describeListCommand`, built with `issueListArguments` and
  `describeCommandLine` from the view's applied filters, never the
  layout's ticks, so it never shows an option that is not sent. The board's
  summary names custom then saved filters and says "on the Jira board"
  only with a custom filter (`describeListSummary`), and an empty narrowed
  list with a saved filter says it may cover other projects
  (`EMPTY_SAVED_FILTERED`). The mock lists four sample saved filters
  (starred own, starred shared, own, shared), narrows lists by them with
  `sampleFilteredList(list, tracker, { board, saved })`, and acts out older
  Timbers with `setSavedFilters`.
- **Quick filters (issue 630).** Search, Label, Blocked, and people
  narrow the list already read, in the app: `src/shared/quick-filters.ts`
  holds `QuickFilters` (`text`, `label`, `blocked`, and `people`, with
  null for Unassigned), `matchesQuickFilters` (search by `matchesSearch`:
  any part of the key, or the title's words by `issueMatch`, as
  suggestions match; a label without case; `blocked === true`; any one of
  the people; every kind set must match), the choices (`labelChoices`,
  `personChoices`, each keeping a chosen value the list no longer has),
  and `readQuickFilters`, which reads the layout leniently. The layout's
  `quickFilters` keeps them per repository, written to the settings file
  only once one is set, and `chooseQuickFilters` forgets a repository's
  entry when nothing is set. The store's `setQuickFilters` remembers them
  and saves the layout; it reads nothing, except for a label on Open
  issues that were cut off (`truncated`): `askedLabel` then names the
  label, when Timber takes the name (`isLabelName`: 1 to 100 code points,
  not only spaces, no control characters or line breaks) and, on GitHub,
  it has no comma, which GitHub reads as several labels (`canAskForLabel`).
  `listIssues` takes it as `label`, only with `list: "open"`, checked by
  the lister before anything runs, and `issueListArguments` adds it as one
  argument, `--label=<name>`, so a name starting with `-` is never read as
  an option, beside any `--board-filter`. Its answer is kept under its own
  `labelKey` (the list's key plus ` label:<name>`), so it never replaces
  the list's, and `labelOnBoard` reads it once after any list read, so a
  label chosen first is asked about once the board reaches a cut-off Open
  list, again on Refresh (by a flag, not a time), and not on each
  keystroke of the search. The bar's choices are of the list and that
  answer together. `shownIssues` shows
  its issues in place of the list's once it answered (none answering shows
  nothing), still under the other filters, and the list's issues before
  that or when it failed. A Timber without `--label` (0.2.0 and before)
  exits 1 with "error: unknown option '--label=<name>'" and no record;
  `isLabelOptionUnknown` reads that as `unsupported` with
  `UNSUPPORTED_LABEL_MESSAGE`, which, under its own key, leaves the board
  as it was and only shows `describeLabelRead`'s line. The record of a
  labelled list does not name the label, so its answer is read as any
  `open` record. The sprint progress and a Project's Status columns are
  of the whole list, never of the filtered one. `QuickFiltersBar` in
  `src/mainview/components/QuickFiltersBar.tsx` draws native controls in
  a `role="group"`, so Tab reaches each; Clear filters gives the keyboard
  to the search box, since it leaves once nothing is set. The mock engine
  matches a label without case and answers none when no issue has it,
  records the label among its reads, and `setLabelOption(false)` acts out
  a Timber without `--label`.
- **Milestones (issue 636).** One idea of a milestone across trackers: a
  GitHub milestone, a Jira fix version, or a Linear project.
  `listMilestones` on the `Engine` runs `timber __app-issues milestones
  --tracker <t>` (`listMilestones` in `src/bun/issue-lists.ts`, the lister's
  `milestones`, the same way as the people) and `readMilestonesRecord` in
  `src/shared/issue-milestones.ts` reads `{ id, name, dueOn, openIssues }`
  each once, in Timber's order, with `truncated`; a Timber without the query
  (0.4.0) answers a record with `query: null`, read as unsupported with
  `UNSUPPORTED_MILESTONES_MESSAGE`. Each listed issue carries `milestone`,
  read leniently by `readIssueMilestone` (`src/shared/issue-milestone.ts`):
  `{ id, name }`, `"none"` for Timber's null, and null, unknown, when an
  older Timber leaves the field out or sends a shape the app cannot read;
  the app never filters on it, since a Jira issue can be in several fix
  versions and names only one. `IssueListRequest.milestone`, an ID or
  `none`, adds `--milestone <id>` last (`issueListArguments`) on every
  list; the lister checks it with `isMilestoneFilter` against the tracker's
  shape, as Timber does (GitHub 1 to 10 digits, Jira 1 to 18, Linear a
  lowercase UUID), before anything runs, and `my-sprint` narrowed by one
  never falls back to joining two lists. A narrowed list with no issue is
  `found` and empty. The layout's `issueMilestones` keeps the pick per
  repository as `{ tracker, id, name }` (`chooseIssueMilestone`, written to
  the settings file only once one is picked). The board keeps each
  tracker's latest answer in `milestones` and the last found list in
  `foundMilestones` (`withMilestones`, reading key `milestones:<tracker>`).
  `shownMilestone` applies the pick only on its tracker, once that
  tracker's milestones were read this run, and not when they are
  unsupported or not set up, so a Timber without `--milestone` is never sent
  it; the milestone is part of `ListFilters` and so of `boardKey`, which
  adds `milestone:<id>`, the label's key, and `narrowedBy`. `readBoardLists`
  reads the milestones with the custom and saved filters, and when a pick
  is remembered for the tracker and its milestones were never read, waits
  for them, so the list is read once, with `--milestone`.
  `milestonesOnBoard` drops a pick that `isMilestoneGone` says is gone (a
  found list that is not cut off and leaves it out; `none` never is), names
  it in `goneMilestone` for the hint until another is picked, and reads the
  shown list again without it; it also keeps the pick's name as the
  tracker names it now. `milestoneMenu` is what the select offers:
  `unsupported`, `not-set-up` with Timber's reason, or the choices found,
  less those with no open issue (`openIssues` 0) other than the pick, and
  with the pick when they do not list it, and whether they are found,
  being read, or failed. `pickBoardMilestone` remembers a pick, or null for
  All milestones, and reads the list shown. `MilestoneSelect` draws it in
  `QuickFiltersBar`'s slot after Label, whose Clear filters also clears
  the milestone; the words are in `src/mainview/milestone-format.ts`. A
  card and the List's Milestone column draw it with `IssueMilestone`
  (`IssueParts.tsx`).
- **Showing.** `IssuesBoard` and `IssuesRow` in
  `src/mainview/components/IssuesBoard.tsx`; `state.main` holds `{ kind:
  "board", repository }` for the repository whose board replaces the
  workspace (`onScreen` reads it, `boardShown` from that), and `select` clears it. An arena's
  dashboard uses the same field (see Arenas).
  A list not set up (its hint under the toggles, or the board's own line
  when no list is), and a first read that failed because Timber cannot
  find the list's board, project, milestone, or team, or has no usable
  login (all three in `offersTrackingSettings`), offer "Open Issue
  tracking settings", as does a repository with no tracker set up
  (`NO_TRACKER`). Their text names `TRACKING_SETTINGS_PLACE` first; only a
  GitHub sign-in adds a command, `gh auth login`, since Settings can test
  that login but not make it, and the New worktree dialog's
  `suggestionHint` says the same. Saving in Settings reads the open board
  again, but a test of a login or a read already running does not, so the
  text still ends with Refresh. The settings dialog request names the section
  (`repository`), the board's repository, and the group (`tracking`), so
  Settings opens on that repository, not the selected worktree's, and
  Issue tracking scrolls into view and takes the focus once read.
  What the body holds (the columns, or why there is nothing to show) and the
  hints are decided in `src/mainview/issue-board-body.ts`, which is pure and
  which the phone's board uses too (issue 919).
  Columns come from `boardColumns` in `src/mainview/issue-board-format.ts`,
  which never drops an issue. Cards are keyed by address, since a GitHub
  project can hold issues of several repositories. Cards use
  `content-visibility: auto`, so a long column draws only what is in view.
- **Checking out a pull request.** `checkOutChoice` in
  `src/mainview/check-out-format.ts` decides, purely, whether a card offers
  Check out PR: no worktree here, not done, links read and not empty, and a
  key `issueLinkSelector` (`src/shared/issue-trackers.ts`) can name to
  Timber whole (`github:<n>`, `jira:<KEY>`, `linear:<KEY>`; never a bare key,
  which Timber would read with its default tracker). It also refuses, with
  the reason, a pull request whose `fromFork` is true, a github.com pull
  request of another repository (any, when this repository has no
  github.com remote), and every pull request of a GitHub issue of another
  repository, because `timber open` resolves a bare branch name
  in this repository only and `github:<n>` names issue n of this
  repository. This repository's github.com "owner/name" comes from
  `readIssueTrackers` (`githubRepository`, read from the same
  `git remote get-url --all` as before). `CheckOutPullRequestDialog`
  (DialogRequest `check-out-pull-request`) shows the exact command from
  `openWorktreeArguments`, then `runCheckOut` calls `openWorktree` once with
  the head branch as the selector and `issue`, which adds `--issue
  <selector>` among the options. The main process accepts `issue` only when
  `isIssueLinkSelector` says it is whole. The store reads the repository
  again and selects the worktree Timber reported; setup Timber left starts
  in a session (`startSessionsIn`), and then the Pull request tab shows.
  When that read does not list the worktree, nothing starts and the toast
  says what did not (`describeUnlisted`). A failure, also one where Timber kept a
  worktree, stays in the dialog with Timber's reason.
  The dialog reads the workflows through the New worktree dialog's
  controller (`readWorkflows`, again after a failed run) and shows
  `WorkflowField`; `checkOutRequest` passes the chosen one as
  `OpenWorktreeRequest.workflow`, so the footer and the run share it.
  `checkOutPlan` plans the agent with the pick always None
  (`plannedAgent`), so only a workflow that sets a command starts one, and
  `startingAgent` names it; then the locked `AgentField` shows it.
  `runCheckOut` starts setup (with the workflow) and that agent through one
  `startSessionsIn`, the agent only in a worktree it created, then shows
  the Pull request tab. A failure that left a worktree is reported as a
  `KeptWorktree` with its workflow (`onKept`), and the dialog keeps the
  agent that run planned beside it (`KeptCheckOut`); the next run passes
  that workflow (`checkOutWorkflow`) and agent (`checkOutAgent`), also when
  the list read after the failure cannot say what the workflow sets, and,
  by `finishesCreation`, treats the worktree as created, so its setup runs
  and the agent starts. Picking
  another pull request or workflow forgets it. If no branch has the
  exact name, Timber may open one by its ticket prefix; the toast names the
  branch it opened (`describeCheckedOut`).
  Opening the board again reads it, and Timber's `worktree` field, from the
  link `--issue` saved, gives the card its pill.
- **Starting work.** A card with a worktree here offers Open worktree, which
  selects it. Every other card offers Start work, beside Check out PR when
  that shows. `startWorkChoice` in `src/mainview/start-work-format.ts`
  decides, purely: the selector `issueLinkSelector` makes, or a reason the
  button is off (a key Timber cannot be given whole, a GitHub issue of
  another repository, then a block). A block lifts once the tracker
  changes and the board is read again. An issue someone else has keeps
  Start work, which asks first (issue 633). A card is blocked only when Timber's
  `blocked` is true; `null`, also from a Timber older than the field,
  keeps Start work. `describeBlock` gives the words for the card's Blocked
  mark and the button: the open blockers' keys from `blockedBy` (the first
  five, then "and N more"; a GitHub blocker in another repository as
  `owner/name#n`, from its address); with the links read and none open,
  the `blocked` label; with the links unknown (`blockedBy` null), both the
  label and blockers, since Timber then means the label but a blocker this
  app could not read also leaves them unknown. A blocked card with a worktree keeps Open
  worktree, and Check out PR stays, since reviewing is not starting work.
  It opens `StartWorkDialog`
  (`src/mainview/components/StartWorkDialog.tsx`, DialogRequest
  `start-work`), which reuses the New worktree dialog's frame and
  controller, so the Agent field, workflows, setup, and the agent that
  starts afterwards are the same. Its one mode
  (`worktree-modes/start-work-model.ts`) runs `timber new` with the
  issue's selector as the name, so the worktree is always linked to it, and
  shows the command first (`startWorkRequest`):
  - **Branch.** Empty passes nothing, and Timber names the branch. The app
    does not show the name Timber would generate: Timber's contract says
    not to duplicate its branch resolution, and nothing in it reports the
    name before creation. A typed name passes `--branch <name>`; the hint
    names the prefix Timber requires (`branchPrefix`), and Timber checks it.
  - **Assignee.** `--assign` when the card says nobody else has the
    issue. On a card someone else has (`assignedToMe` false with an
    assignee, `otherAssignee`), `initialQuestion` names them in `others`
    and the dialog shows "Assign to me, replacing <names>", unticked:
    unticked passes no assign option, so they keep it, and ticked passes
    `--reassign` (`assignOption`, `model.setReassign`); the command in the
    footer follows the box. When the card could not tell (`assignedToMe`
    null), or someone took the issue since the board read it, Timber
    refuses `--assign` on someone else's issue with
    `assignment.result: "not-attempted"` and their names.
    `assigneeRefusal` finds that, the dialog's failure says, in the app's
    words (`describeAssigneeRefusal`), "<key> is assigned to <names> in
    <tracker>. Nothing was created or assigned. Choose whether to replace
    them, then start work again.", and the model puts those names in
    `others`, so the box shows, unticked. Timber's own words offer a
    command line, so they are replaced; the Details still show what Timber
    printed. It counts only a
    run that created nothing and whose assignees, as Timber read them, are
    all others, and never names the signed-in account, because Timber also
    reports `not-attempted` when a later step failed. It does not ask the
    card's `assignedToMe`, which may be stale. Timber's record
    names assignees by display name only, so a Jira or Linear assignee who
    shares the person's display name is not named.
  - **A closed issue** asks first, in a box under the issue, and passes
    `-c`. An issue closed since the board read it fails with Timber's
    reason.
  - **Afterwards.** As for New branch. The toast adds what Timber did about
    the assignee (`describeAssignment`, from the record's `assignment`),
    marked as a problem when the write failed: Timber keeps the worktree
    then; with no assign option, it says who keeps the issue. When Timber
    stopped before setup, the "Run setup" step says the issue was not
    assigned if Timber had not written it yet and one was asked for.
  - **In the background** (issue 701). While the `focusAfterStartWork`
    preference is off, `createStartWorkModel`'s `stay` answers true as a
    run starts, and the run passes `StayOption` to `newWorktree` and
    returns `stay` in its `ModeRun`, also from "Run setup". `runAndStart`
    then passes it to `startSessionsIn`. With it, `runWorktreeCommand`
    selects nothing and reads the open board again (`refreshBoard`), and
    `startSessionsIn` skips `wantTerminalFocus`, the Workspace tab, and
    `select`; a setup or agent session that does not start gets a problem
    toast (`describeNotStartedInBackground`), and the success toast names
    the agent (`backgroundAgentToast`). StartWorkDialog then gives the
    keyboard to the issue's title (`focusIssueTitle`), which outlives the
    card's Start work button. No other caller passes `stay`.
  - **An older Timber** answers "unknown option" without a record; the
    dialog says Start work needs a Timber with `--branch` and `--assign`
    (`unknownStartWorkOption`). `--reassign` came with `--assign`.

In `bun run dev:web`, the samples' trackers have a GitHub milestone and a
Jira board sprint; Linear has no team, so its sprint and open issues are not
set up (`src/mainview/engine/mock-issue-lists.ts`). The lists follow the
mock's Timber settings after inheritance: a Linear team saved in Settings
sets up Linear's cycle and open issues, and a Jira site with neither a board
nor sprint JQL has no sprint. Jira's board has five custom filters
(`sampleBoardFilters`): To Do, In Progress, I am a Stakeholder, Needs my
attention, and Bugs, each matching some sample issues
(`sampleFilteredList`); TIM-95 is on no column of the board, so a narrowed
list leaves it out, and an unknown ID is not found. Jira without
`[jira].board` has none set up. `setBoardFilters` replaces the filters'
answer, for an unsupported Timber or an empty, failed, or renamed read; a
narrowed sample list takes its filters' names from that answer. Each sample issue has labels (`sampleLabels`,
`blocked` on those labeled so); a `[github].project` saved in Settings
makes the GitHub sprint a Project iteration, "Iteration 3", whose issues
carry a Project Status, and `readIssueStatuses` answers the sample
Project's options, Todo, In progress, In review, and Done
(`src/mainview/engine/mock-issue-statuses.ts`), or Open and Closed
without one. `setIssueStatuses` replaces that answer, and
`setDetailsOption(false)` acts out a Timber without `--details`, for the
details panel's read too. `readIssueDetails`
(`src/mainview/engine/mock-issue-details.ts`) answers a sample issue with
its description, priority, and comments, and any other key as not found;
`setIssueDetails` replaces that answer. `listIssuePeople` answers each
tracker's sample people (`samplePeople`, the signed-in one marked), and
`updateIssue` with `assignee` changes who the next list and details read
show (`me` and `none` too); someone not among the sample people is
`unknown-person` and changes nothing. `setIssuePeople` replaces the
people, and `setPeopleOption(false)` acts out a Timber without `people`
and `--assignee` for both. `listMilestones` answers each tracker's
sample milestones (`src/mainview/engine/mock-issue-milestones.ts`): GitHub
v0.3 (41, 42, 44, and the closed 7) and v0.4 (46), Jira fix versions 1.2
and 1.3, and Linear projects only once a team is saved; each counts its
open sample issues. A list with `milestone` keeps the issues in it, or in
none, and an unknown ID is not found (`inMilestone`). `setMilestones`
replaces the answer, and `setMilestoneOption(false)` acts out a Timber
without milestones, which refuses `--milestone`. `readMoveSupport`
(`src/mainview/engine/mock-issue-moves.ts`) answers `any-direction`;
`setMoveSupport` acts out a forward-only or unsupported Timber, or a
failed read. An `updateIssue` that states `anyDirection`, as the board's
always does, is a move acted out as Timber would make it, with the
statuses `readIssueStatuses` answers: `moved`, `already-there`,
`already-further` backward without the option, `no-transition` for a
status the tracker lacks, and a forward-only Timber rejects the option.
A moved issue is listed in its new status by the next read, a GitHub one
by its Project Status (reopened when it was closed), and an open list
leaves out one moved to a closed status. `setMoveResult` replaces the
answer and `setMoveDelay` slows it; `issueMoves` and `moveSupportReads`
list the calls. A bot's update never states `anyDirection`, so it keeps
the bots' answers. A comment `updateIssue` took,
which now answers `comment: "added"` and the tracker asked for, is listed
last by the next read of that issue; an
older Timber's lists (`setAssignedOption(false)`) have no labels or
Project status. The GitHub sprint has
one issue with a pull request, one with two (one from a fork), one with a
worktree and a pull request, and a done one with a pull request; Jira's
TIM-80 has one, and two issues' links could not be read. Each tracker has
a link-blocked and a label-blocked open issue (`sampleBlocks`): GitHub's 46
waits on 42 and 45 has the label, Jira's TIM-96 waits on TIM-91 and TIM-95
has the label, and Linear's API-22 waits on API-19 and API-23 has the
label. 45 and TIM-95 are the issues whose links could not be read, so their
cards name both the label and blockers. Their head branches
are remote branches of the sample repository, and the mock's `timber open
--issue` saves the link. The mock's `timber new` with an issue selector
saves the link too, takes `--branch` only with the issue's prefix, refuses
a closed issue without `-c`, and refuses `--assign` on an issue assigned to
someone other than the sample tracker's login (`sampleLogin`) as Timber
does; Jira's TIM-90 and GitHub's 44 are someone else's.
`timberMock.setIssueList(result, list?)` makes every list, or one, answer
`result` (`null` for the samples), `timberMock.setIssueListDelay(ms)` slows
them, and `timberMock.sampleBigSprint(n)` builds a sprint of `n` issues.
`timberMock.setAssignedOption(false)` acts out a Timber without `sprint
--assigned`, such as 0.1.4: no issue says whose it is or whether it is
blocked, and both toggles on
join the sprint and the assigned list as the main process does, so GitHub's
done issue 7 drops out and the board says the list may be incomplete
(`true` undoes it).

### Orchestration board

A repository's workers on one screen (issue 1090; docs/design.md,
Orchestration board). It adds no `Engine` request or event: everything it
shows is state the window already holds, so it has no contract suite case.

- **The preference.** `showOrchestration` in `Preferences`
  (`src/shared/preferences.ts`), false by default and for a file saved
  before it, and `orchestrationPlace`, `"below"` by default or `"beside"`
  (`ORCHESTRATION_PLACES`). `boardRows` in `RepositorySection.tsx` draws the
  Issues and Orchestration rows as two list items, or as one
  `li.board-rows` holding both buttons on one line. Settings, Orchestration
  (`components/settings/OrchestrationSection.tsx`, after Agents in
  `SETTINGS_SECTIONS` and the Workflow group of `SETTINGS_NAV_GROUPS`) saves
  both with the section's Save; its words are `ORCHESTRATION_SETTINGS_TEXT` in
  `src/mainview/orchestration-format.ts`, which the Settings search lists.
- **Showing it.** `state.main` is `{ kind: "orchestration", repository }`,
  set by `store.openOrchestration` from the Orchestration row
  (`OrchestrationRow`), which does nothing while the preference is off or
  for a repository not in the list. `onScreen` gives it only while the
  preference is on (`mainShown` in `src/mainview/on-screen.ts`), so turning
  it off shows the selected worktree at once with no store step, as a gone
  arena does; `state.main` keeps it until something else is chosen, so
  turning it on again before then shows the board again. The row sits in
  `RepositorySection`'s first slot after the Issues row, in its own `<li>`,
  and `focusFirstWorktree` skips both rows.
- **Workers and groups.** `workersOf` in `src/mainview/orchestration-format.ts`
  (pure) takes a repository's worktrees with `issue.kind === "linked"`, the
  primary checkout too, from `groupArenaRows(...).plain`, so an arena's
  attempts are left out exactly as the sidebar matches them. Each tile's
  session is the newest agent session (`newestAgent` from
  `arena-dashboard-format.ts`), its status `alertStatus`, so a subagent that
  needs you counts as the sidebar and the title bar count it, and an agent's
  sleeping chip makes it "Asleep" (`sleepsAnAgent`). The issue's title is
  the window's linked-issue read (`state.issues`) while it answers for the
  same link; otherwise the key shows alone. The pull request is
  `pullRequestOf(state.pullRequests[repository])`, in
  `describePullRequestMarkers`'s flags, the sidebar row's own, so GitHub and
  Bitbucket read the same as there; a failed list leaves it null. Changes
  are `describeBaseCounts(...).flag` and `describeChanges`. The group is
  `workerGroup` in `src/shared/worker-groups.ts`, shared so the phone (issue
  1093) and a Queued group (issue 1092) use the same rule, with
  `WORKER_GROUP_ORDER` and `describeWorkerSummary`. The row's count is
  `needsYouCount` of the same tiles, so it is the number of tiles in Needs
  you.
- **The tile.** `ScreenTile` and `SessionScreen` in
  `components/ScreenTile.tsx` (rules in `ScreenTile.css`, classes
  `.screen-tile*`) are the arena dashboard's tile, taken out of
  `ArenaDashboard.tsx` unchanged so both boards draw the same part.
  `SessionScreen`'s preview draws only while an `IntersectionObserver` sees
  the tile, which counts the board's scrolling groups clipping it, so a
  tile scrolled out of view draws no screen. `OrchestrationBoard.tsx` draws
  the board; only `.orchestration-groups` scrolls, `position: relative`.
- **The mock.** `bun run dev:web` lists `browserTimberRepository`, the
  timber sample with spike/new-idea linked to issue 51 and two worktrees
  more at its end, fix/sidebar-search (idle, its issue's title unread) and
  fix/stale-fetch (merged #57), so every group shows. Tests that use
  `sampleRepositories` see the timber sample as before.

## Recovery backups

Timber can keep a private backup of a worktree: its commit, pinned by a ref
under `refs/timber/backups/`, and a copy of its files, ignored ones such as
`.env` included, in the repository's Git directory. People make one with
`timber backup create` in a terminal; Timber does not make them during a
rebase yet. The sidebar lists them under each repository's worktrees, and
restores or deletes one through Timber. Which backups are usable, which are
protected, and whether one may be restored or deleted are Timber's rules,
checked again by Timber right before it acts. The app repeats none of them.

- **Asking.** `readBackups` on the `Engine`, answered by
  `src/bun/backups.ts`. For a repository in the app's list only, and only
  while Timber is ready, the main process runs `timber backup list --json` in
  its primary checkout, as an executable plus an argument array, with
  standard input closed and a limit of thirty seconds. It changes no file or
  ref.
- **Reading.** `readBackupList` in `src/shared/backups.ts` is pure. It
  accepts one version 1 record whose exit code is the process's, with every
  entry readable, and keeps the usable backups (ID, branch or detached,
  commit, creation time as recorded, size, entry count, the worktree it came
  from, the digest of its record, and whether Timber protects it, with the
  reason), the unfinished deletions, and the entries that are not usable,
  each with Timber's reason. Values are kept exactly: IDs and digests become
  arguments, and paths are shown whole. `expiry` and fields the app does not
  use are ignored. A failed record, another schema version, or anything that
  cannot be read is a failure with a message, never an empty list.
- **A Timber without the list.** Released Timber 0.1.2 has `backup create`
  and `restore` but no list, and a build of Timber's main branch with the
  list still calls itself 0.1.2, so the version cannot tell them apart. The
  answer is `unsupported` only when Timber exited with 1, printed nothing,
  and its standard error says `unknown command 'list'` or `unknown option
  '--json'`, the words of the command line library Timber is built on. This
  is the one place the app reads Timber's human output. A Timber with the
  list always prints a record and leaves standard error empty, so a crash is
  never taken for "no support". Replace this with a version check once a
  Timber release has the list.
- **When.** The interface (`src/mainview/store/store.ts`) reads a
  repository's backups when it is first listed, on Refresh, when another
  Timber is found, and right after the app restored or deleted one. Making
  or deleting a backup changes a ref under `refs/timber/backups/`, which the
  watcher reports as a change of the repository (see
  [watching for changes](#watching-for-changes)), so they are read again
  then too, at most once in 15 seconds per repository
  (`BACKUP_READ_SPACING_MS`), with one more read at the end of that time
  when a change came meanwhile: an agent at work changes a repository often,
  and each list reads every backup's manifest. Changes inside backup storage
  that touch no ref, such as an interrupted deletion, show at the next read.
  A Timber without the list is asked again only on Refresh or when another
  Timber is found. Reads of one repository never overlap, an answer from a
  Timber that was replaced meanwhile is dropped and asked again, and a
  removed repository's answer is forgotten.
- **Showing.** `BackupsSection` in `src/mainview/components`, with its words
  from the pure `src/mainview/backup-format.ts`, sits below an open
  repository's rows. Each usable backup shows its branch, how long ago it
  was made, and its size, with the rest in its tooltip, and Restore and
  Delete. A protected one shows "protected" and Timber's reason, and has no
  Delete. Unfinished deletions and entries that are not usable show
  Timber's reason and point to `timber backup list` and `timber backup
  done` in a terminal; the app offers nothing for them. The section says
  that backups can hold copies of ignored files, as Timber asks. There is no
  section when a repository has no backups, when they were not read yet,
  when its Timber has no list, or while the worktree filter has text. A
  list that could not be read is a quiet grey word on the repository's
  header, "backups unknown", with the reason in its tooltip.
- **Restore.** The Restore dialog (`src/mainview/components/BackupDialogs.tsx`)
  shows the backup and a folder for the new worktree, by default beside the
  primary checkout as `<name>-recovery-<id>` (`defaultRestoreFolder`), which
  the person can change. It must be a whole path: Timber reads a relative one
  from the primary checkout and would restore inside it. The dialog and the
  main process both refuse one that is not; the main process also by its
  own system's rules, so `C:\x` is refused on Linux. `timber backup restore
  --result-file <path> -- <id> <folder>` (`backupRestoreArguments`) runs
  through the result-file helper above, in the same turn as new, open, and
  rebase of that repository (`src/bun/repository-turns.ts`). Timber makes
  branch `recovery/<id>` in the new folder, never changes the backup or the
  worktree it came from, and runs no hook, setup, editor, or agent. The
  record (`readBackupRestoreResult`) says restored, refused, or partial; it
  must be for the backup asked for. After every outcome the repository is
  read again, and a restored worktree is selected. A partial restore can
  leave an incomplete worktree in the list: the dialog says not to use it
  and shows Timber's cleanup commands as text. The app never runs them, and
  never selects that worktree.
- **Delete.** The Delete dialog is destructive (Keep has the focus) and
  shows the backup as the person chose it in the sidebar. That choice is
  kept in the dialog request, so a later read cannot change what is asked
  about. `timber __app-backup delete --id <id> --record-sha256 <digest>
  --result-file <path>` (`backupDeleteArguments`), in the repository's
  turn as for a restore, passes the digest of the
  backup's record from that same list. Timber deletes only that backup, and
  only when its record still has that digest and it is not protected;
  otherwise it refuses and changes nothing. When the list read meanwhile no
  longer has the backup as it was, before the dialog ran anything, it says
  so and offers only Close. Once it ran the command, Timber's answer is
  shown instead, whatever the list says, since Timber checks again on
  every run. A partial deletion leaves the backup unrestorable: the dialog shows
  what is left, Timber's manual commands as text, and "Delete again", which
  runs the same command, as Timber's contract asks, and finishes it with
  Timber's checks. The backups are read again after every outcome.
- **Not here yet.** Comparing a worktree against a backup in the Changes
  tab, and making a backup from the app.

In `bun run dev:web`, timber has a usable backup, a protected one, one of a
detached HEAD, an unfinished deletion, and an entry that is not usable;
api-server has none; and billing acts out a Timber without the list.
`timberMock.setBackups(path, list)` changes one (`null` for the sample),
and `timberMock.endBackupCommands("refused")`, `("partial")`, or
`("no-result")` chooses how a restore or delete ends.

## Arenas

An arena gives two or more agents the same task from the same commit, each
in its own worktree, and keeps one (Coding-M8s/timber-app#172). Timber's
arena commands are beta, and so is everything the app offers for them.
Timber owns every rule: which attempt is ready, what its agent runs, what
counts as work, and what pick may remove. The app repeats none of them. It
uses Timber's arena records for apps ("Arenas for app consumers" in Timber's
`docs/ide-contract.md`), read in `src/shared/arenas.ts`, which is pure, and
run from `src/bun/arenas.ts`.

- **Listing.** `listArenas` runs `timber __app-arena list` in the primary
  checkout, as an executable plus an argument array, with standard input
  closed and a limit of thirty seconds. Exit 1 with a record still lists:
  only a record with a top-level diagnostic is a failure, and an arena
  Timber could not read is a failed entry beside the others. Another schema
  version, an attempt that cannot be read, or exit 1 with nothing failed is
  a failure with a message, never an empty list. Unknown fields are
  ignored. The arena sessions module (see "The arena sessions module")
  reads arenas as the store reads backups: when a repository is first
  listed, on Refresh, right after a create or pick, and after a change of
  the repository, at most once in `ARENA_READ_SPACING_MS`.
- **A Timber without arenas.** Released 0.1.3 has no `__app-arena`, and a
  build of Timber's main branch with it still calls itself 0.1.3. As for
  backups, the answer is `unsupported` only when Timber exited with 1,
  printed nothing, and its standard error says `unknown command
  '__app-arena'`. The app then offers no arena: the New worktree dialog's
  Arena mode and the palette's New arena are disabled with the reason. Replace this with a version check once a release has
  arenas.
- **The sidebar.** `groupArenaRows` in `src/mainview/arena-format.ts` puts a
  listed worktree under its arena only when an attempt of an arena read whole
  has its exact path and `git: "ok"`. Branch and folder names are never
  read.
- **Which tools a group offers.** `listArenaTools` runs `timber __app-arena
  tools` in the primary checkout (read-only, like the presets read, which
  the dialog does not show either), and `readArenaTools` keeps each tool's
  `--tool` value, whether Timber can ask it for an effort, and whether it
  stays open after its task (`interactive`, true when the record leaves it
  out). Exit 0 is the list. Any other exit with nothing on standard output
  is an older Timber, as Timber's contract says to read it, which runs
  `codex`, `claude`, and `cursor` only: the released 0.2.0 answers `error:
  Unknown __app-arena action. Use list or launch.` with exit 1, and its text
  is never read. So a newer Timber that fails this way for another reason,
  such as a broken install, also reads as older, and the dialog offers the
  three without a word. A run that was stopped, or a record that cannot be read, is
  a failure. `offeredArenaTools` offers, in Timber's order, each agent of the
  registry whose `arenaTool` the list has, and a tool Timber lists without a
  row is not offered. Timber 0.5.2 lists `antigravity` last, with effort,
  and the bundled Timber (0.5.0) does not, so Antigravity CLI is offered
  only with a newer Timber picked in Settings, Timber, Executable. One that
  ends after its task (`interactive: false`, Amp in Timber 0.5.0 to 0.5.2)
  is offered too, as "Amp (one turn, no replies)",
  since its session goes on as a shell with its output: an agent that ends
  by itself always does, its mark kept through `endedAgent`, and Compare
  then offers no Start agent, since the shell counts as running. Once
  that shell is closed, Compare (`ArenaCompareDialog`) and the arena's
  dashboard ask before Start agent runs such a tool's task again (issues
  774 and 940; the dashboard below): Compare reads
  `listArenaTools` once as it opens, and Start agent cannot be clicked
  until it answers; `oneTurnAgentOf` in `src/mainview/arena-format.ts` names the agent
  when the list has the attempt's tool with `interactive: false`, and null
  for any other tool and for a list that is older or could not be read, so
  those start at once. The dialog holds one question at a time (`mode`,
  keep or start), and drops the start question when its row no longer
  passes `offersAttemptAgent`. An older
  Timber, and a list that could not be read, offer the three every Timber
  with arenas for apps runs, and the dialog says why for a failure. The
  Arena mode reads the tools and the presets together, once, when it first
  shows (`readChoices` in `worktree-modes/arena-form.ts`), and until then
  offers the three; a group whose tool is not offered then takes the first
  one offered, without the model typed for the other. `newArenaProblem` checks only that a tool is one of the
  registry's or `manual`: which ones the Timber found runs, and which take an
  effort, stay Timber's to say, so a request it would refuse gets Timber's
  own diagnostic. The Timber version cannot tell them apart: Timber's main
  branch, which has the action, still calls itself 0.2.0.
- **Which models a group suggests.** `listArenaModels` runs `timber
  __app-arena models <tool>` in the primary checkout, only for a tool of
  the registry (never `manual`, `wrapper`, or other text from the bridge),
  and `readArenaModels` keeps each model's `value` and `label`, in Timber's
  order, and its `warning`, which is advice and not a failure. Timber may
  run `cursor-agent models` or `claude --help` for up to 8 seconds to
  answer, never starts a task, and writes nothing. Exit 0 is the list for
  the tool asked about; a record about another tool, another schema
  version, or a model without a value is a failure. Any other exit with
  nothing on standard output is `none`, as Timber's contract says to read
  an older Timber (0.2.0 answers `Unknown __app-arena action`) and a tool
  it does not know, so no message is shown for it. The Arena mode's form
  (`readModels` in `worktree-modes/arena-form.ts`) asks once a dialog for
  each tool a group shows, after the tools are read, and never asks a
  Timber that answered `tools` as older. `ModelField` in
  `worktree-modes/model-field.tsx` is the field; what it shows and what a
  key does are pure (`modelListView`, `modelKeyAction`, and `matchModels`
  over `fuzzy` in `src/mainview/arena-models-format.ts`). The list is in the
  group's flow, after its fields (`order: 1`), so the dialog's scrolling
  body never cuts it off, and it scrolls into view as it opens. A press
  outside the field blurs it before the press ends, so a list that closed
  on blur would move what is below before the release and lose that click:
  while the list shows, `usePressed` notes whether a pointer is down, and a
  blur during a press closes the list only after the pointer is released.
  The mock
  lists sample models for Codex, Claude Code, and Cursor CLI, none for the
  other tools, and `none` for a Timber without tools.
- **Creating.** `newArena` runs `timber arena new` with each group's flags in
  order (a model, effort, or runs count belongs to the tool or preset before
  it), `--base`, `--prompt-file <task file>`, `--no-editor --no-agent
  --result-file <temporary file>`, and the name after `--`. Every value the
  person typed is joined to its option with `=`, so none can read as an
  option. The task is written to a new file that only this user can read,
  in the same private folder as the result file, which is removed after
  Timber ends; it is never an argument, never logged, and never in a record.
  Timber names the arena (a ticket key becomes lowercase), so the app takes
  the name from the record. A failure after Timber reserved the arena keeps
  that report: the name stays taken, and the app never creates it again.
- **Starting an attempt's agent.** `openTerminal` with `arenaAttempt` asks
  `timber __app-arena launch <arena> --attempt <label>` in the attempt's
  worktree, before anything else, since nothing may wait between finding the
  worktree and keeping the session. It starts exactly the program, arguments,
  folder, and environment Timber gives (`environment` set on top of the
  app's, `unset` removed), the program found on the PATH unless it is a
  whole path, as an agent session named after the label. Timber's folder
  must be the worktree asked for. A manual attempt starts nothing. After a
  create in which every attempt is ready, `newArena` answers at once and the
  arena sessions module starts one session per attempt with an agent in
  the background (`startArenaAgents`), one after another; after a failure
  it starts none.
  Whether they start follows the repository's `[agent] enabled` (issue 781):
  `agentStartsByItself` (src/shared/setup-wait.ts) reads Timber's effective
  settings, read through `readEffectiveWith` beside `timber arena new` so
  the answer waits for at most that read, and kept in `AppState.agentStarts`. `enabled = false` or `agent =
  false` starts none, and each attempt offers Start agent; no `[agent]`, or
  settings that cannot be read, start them as before. `readSetupWait` keeps
  the same answer in `AppState.agentStarts` for the dialog's footer, and a
  read that fails forgets it, so the footer says both ways. Each attempt is
  looked at in its turn (`terminalTurn`): one that already has a running
  agent session, as after Start agent meanwhile, or that is gone or being
  removed, is passed over. Those whose start answers no session are named
  in one toast (`describeArenaAgentsNotStarted`), as their panes may not be
  on screen and `terminalProblem` keeps only the last reason. The session's agent,
  and so its chip's mark, is the one its program is by name
  (`agentByExecutable`), as for any agent that was not picked in Settings:
  Timber starts `grok`, `opencode`, `copilot`, and Cursor's
  `cursor-agent`, never the shared `agent`. A `gemini` run, which Timber
  still lists but the app does not offer (issue 1061), has no agent: the
  chip shows letters.
- **The dashboard** (issue 782). `state.main` names what the main pane
  shows in place of the selected worktree: null for the worktree, `{ kind:
  "board", repository }`, `{ kind: "orchestration", repository }` (issue
  1090, see Orchestration board), or `{ kind: "arena", repository, arena }`,
  set by `store.showArena` from the arena's header. Every choice of a worktree,
  session, tab, or file writes `main: null`, so the board and the dashboard
  never show together, and the compiler finds every place that must. Read
  what shows through `onScreen` in `src/mainview/on-screen.ts`, which drops a
  repository that left the list and an arena that `groupArenaRows` no
  longer gives a header, as after a pick whose winner took the arena's
  name, so no store step has to clear it when the arenas are read again.
  A pick made while the arena's dashboard showed, which left it no header,
  selects the winner (`showWinnerAfterDashboard`), so the dashboard never
  comes back unasked and a removed loser never shows. While the arenas are
  read again after Timber changed, the dashboard gives way to the selected
  worktree until they are back.
  `onScreen` gives the board or the dashboard, never a session, while one
  shows, so a
  session behind one is not marked seen and gets its unseen mark (the
  board did neither before). `ArenaDashboard` in
  `src/mainview/components/ArenaDashboard.tsx` draws it; its tiles' words
  are pure, in `src/mainview/arena-dashboard-format.ts` (`arenaTiles`,
  `describeArenaSummary`), which match attempts to worktrees by path as
  the sidebar does and keep a tile for an attempt with none. A tile's
  status is `shownStatus` of the attempt's newest agent session, as the
  sidebar's; a session is an agent's by `isAgentSession` in
  `src/mainview/arena-format.ts`, which Compare uses too: started as an
  agent (an attempt's agent started again after a restart is one), ended
  leaving a shell (`endedAgent`), or typed into a Terminal chip by the
  person (`typed`, issue 791). Both read `sleepsAnAgent` from
  `src/mainview/store/state.ts`: with nothing running, a sleeping chip of
  an agent in the attempt makes `describeAttemptSession` say "Agent
  asleep" and count as running, so `offersAttemptAgent` does not offer
  Start agent beside it; with no agent session, the tile is "Asleep"
  (bucket `asleep`).
  The changes are `inspectArena`'s counts, read when the
  dashboard opens, when Compare closes, and 1.5 seconds after an attempt's
  head or changed files in the list change; only the newest answer is
  kept. Open is `revealSession`, or `select` and the Workspace tab for an
  attempt with no session. As Compare does, the dashboard reads
  `listArenaTools` once as it opens (`useArenaTools` in
  `src/mainview/components/use-arena-tools.ts`, which Compare uses too),
  and Start agent cannot be clicked until it answers. `arenaTiles` takes
  the list and gives each tile `oneTurnAgent`, `oneTurnAgentOf`'s name
  when the tile offers Start agent, else null; a tile with one asks on
  itself first (issue 940), with `startAgainNote` and `arenaLaunchCommand`.
  `useTileStart` in `ArenaDashboard.tsx` holds the one tile that asks
  (`starting`), drops it when that tile no longer has a `oneTurnAgent`,
  and after Cancel gives the keyboard back to the tile's Start agent.
  Start agent is `startAttemptAgent` with `stay`:
  the session starts at 80 by 24 and nothing else changes, as for the
  attempts of a new arena after the first, until its worktree shows and its
  pane fits it.
  A tile's screen is `createTerminalPreview` in
  `src/mainview/terminal-preview.ts`, loaded only in a window as the
  session terminals are: an xterm of its own beside the session's, with no
  input and no `onData`, every part drawn muted (`createDrawWriter` with
  replay), no scrollback, drawn with elements so it takes no WebGL
  context, and fed by `store.watchTerminal`, which counts each watcher and
  whose acknowledgements are up to a part and may repeat, so the engine
  never waits on it. It draws only while its tile is on screen
  (`createShownDraws` with an `IntersectionObserver`). It is never fitted,
  since fitting would resize the session: `readTerminal` answers the size
  the session's pseudo terminal has now with what it kept
  (`TerminalReading`), `watchTerminal`'s `sized` hands it over before the
  first draw, and the tile shrinks the screen to its width with a
  transform in a clipping box of fixed height.
- **Comparing.** `inspectArena` runs `timber arena pick <arena> --inspect
  --json`, which changes nothing, and the Compare dialog shows its counts as
  they are: committed and uncommitted apart, untracked as a count. "Open in
  Changes" shows the attempt's changes in the side panel as for any worktree
  (`showSidePanel`). Timber saves
  no base for an attempt (`timber ls` reports it unassigned), so for a
  worktree with none saved `src/bun/file-changes.ts` asks `attemptBase` in
  `src/bun/arenas.ts`, which answers the commit the arena pinned, for an
  attempt Timber lists at that exact path and Git still has (issue 920). It
  uses what was last read of the repository's arenas, and asks Timber
  only when nothing was. Base then works for an attempt in the Changes
  view and on a phone. A pull request is never described from it.
- **Picking.** `pickArena` runs `timber arena pick <arena> --winner <label>
  --result-file`, in the repository's turn. Timber refuses only attempts it
  recorded as running, and it never sees the app's sessions, so the main
  process first reads the list again, checks that the winner is one of the
  attempts, and ends every session of the app (agents and shells) in the
  other attempts' folders, which pick removes. The winner's sessions keep
  running. When a session does not end, nothing is picked. The record says what
  happened to each attempt: the winner, removed, archived under a
  `refs/timber/arena/...` ref, already removed, or kept or partly removed
  with Timber's reason, which makes the pick a failure to fix and run again.
  The repository and its arenas are read again after every outcome. The
  store refuses a second pick of an arena while one runs.
- **Picking from a phone** (issue 920). A phone's `pickArena` goes to the
  window, so the winner's sessions sleep, move, and wake by the same code:
  `createWindowPick` in `src/bun/window-pick.ts` sends the `askPick` request
  (`src/shared/rpc.ts`), and the store answers it through
  `Engine.onPickAsked` with `pickAsked`, which is its own `pickArena` after a
  look for text that is not saved (`unsavedPickRefusal` in
  `src/shared/arenas.ts`). The request carries a number (`phonePick`), and the
  window sends it back with the pick, so right before it ends a session and
  runs Timber the main process knows it again (`whyNot`): it stops when the
  phone is gone, its request has ended, or the attempts Timber lists then hold
  unsaved text. It asks that again right before Timber starts, once the other
  attempts' sessions have ended, and a refusal then names them. A pick made in the window carries none and is not stopped.
  With no listener nothing runs. A window that does not answer in 10 minutes, or fails, is told as a
  pick whose result is unknown, never as one that did not run. A refusal says
  "Nothing was run" (`NOTHING_RUN`) only when nothing was done: once the
  winner's sessions slept, `withSleptTold` says that instead, and whether they
  started again. The sentences
  shown before a pick come from `describePick` in
  `src/mainview/arena-format.ts`, for the dialog and the phone's sheet alike.
- **One kept attempt** (issue 920). Timber itself lets a second pick name
  another winner, and then removes the first. So `pick` in `src/bun/arenas.ts`
  refuses one for another attempt than the arena's winner
  (`otherKeptRefusal`), right after it read the list and before a session
  ends, whether the dialog or a phone asks.
- **Where an agent sleeps** (issue 920). `listSleepingAgents` answers the
  worktrees with a saved agent not started again yet, from
  `sleepingAgents` in `src/bun/session-layout.ts`. The window knows its own
  sleeping chips; a phone hears `sleepingChanged` when the set changes.
- **The winner takes the arena's name** (issue 530). With a Timber whose
  `timber arena pick --help` lists `--take-name` (Coding-M8s/timber#262;
  Timber 0.3.0 has none, and a build since may still say 0.3.0, so the
  help is what tells), `inspectArena` says so in `takesName`, and Keep runs
  `timber arena pick <arena> --winner <label> --take-name --result-file`,
  the command the dialog shows. Once the others are removed, Timber renames
  the winner's branch to the arena's name and moves its folder to the one
  `timber new <arena>` would use; the record's `rename` holds the old and
  new branch and path, and `renameReason` why it was not done. The app
  never renames or moves a worktree itself. With an older Timber, Keep runs
  the pick as before and says the winner keeps its attempt branch. Timber
  cannot see the app's sessions in the winner and moves its folder, so the
  arena sessions module first puts every one of them to sleep at once
  (`sleepSessions` with `snooze` and `attempts`; none sleeps unless all can, else nothing runs and
  the dialog says which and why), and the main process runs the pick only
  when none of its sessions still runs in the winner and the help lists the
  option. After the pick the list and the arenas are read again, and the
  winner's sleeping chips start again where Timber's list now says it is.
  From the sleep until then they are held (`holdChips` in the terminal
  sessions module), so a reload meanwhile does not drop them; the handle's
  `moveTo` takes them, the chosen chip, the snooze, the pane layout, and the
  selection from the old worktree id to the new one (`moveSavedSessions`,
  `moveLayout`, `withWorktreeMoved`), and `wakeWorktree` starts them in the
  new folder. When the arenas cannot be read again, the
  record's `rename.toPath` says where it went. When the name was taken, the
  rename was not done (the dialog adds Timber's `renameReason`), or the pick
  did not run, they start where they were. A winner whose branch is now the
  arena's name is a plain worktree in the sidebar, with no arena header,
  and Timber's `__app-arena launch` starts no agent for it.
- **Its sessions in the new folder.** A shell starts as a new shell there. An
  agent from Settings goes back to its conversation as after a restart. The
  agent Timber started for the attempt has no row in Settings and no
  conversation the app knows, so with `attempts` the session layout reads
  it as typed into a Terminal chip by its own name (`typedAgent` on its own
  process, which must be the agent Timber named and run in the attempt's
  folder), and finds its conversation as for a typed agent: by its process
  (Claude Code), else by the search, which trusts it although its arguments
  hold the task, because Timber starts an attempt's agent in a new
  conversation. It comes back by the agent's own name in that conversation,
  without Timber's arguments, so not with the attempt's model or other
  options. One whose conversation is not found keeps the pick from running.
  Asleep it keeps no name, as any typed agent (`RunningSession.label` is
  used only at quit, issue 791), so the moved chip does not keep the
  attempt's label. One that came back from a restart is a chip saved
  under its label, which it keeps as a name the person gave, so it keeps
  the label through a later Keep.
  Finding it reads /proc, so on macOS and Windows an attempt's agent still
  running in the winner keeps Keep from running until it is closed.
  Checked on 2026-12-04 by moving a folder and going back by id from the
  new one: Claude Code 2.1.336 (`-p --resume`), Codex CLI 0.173.0-alpha.4.1
  (`exec resume`), and Cursor CLI 2026.12.02-5c6ebdc (`-p --resume`) all
  went back to the conversation, and interactive Claude Code first asks
  whether to trust the new folder. Grok Build and Pi were not checked; Pi's
  `--session-id` uses the session of the current folder, so it may start a
  new conversation there.
- **Tests.** `tests/arenas-parse.test.ts` reads records recorded from
  Timber's main branch (`tests/fixtures/timber-arena`), `tools.json` from
  its commit 0d98eeb and the 0.2.0 release's answer to `tools` among them. `tests/arenas.test.ts`
  runs a stand-in Timber that notes each run, the task file's text and
  permission bits included, and, when the Timber found has arenas, the real
  one in a temporary repository with a stub wrapper preset: list, launch,
  and inspect leave every file and ref as they were, a pick whose sessions
  did not end changes nothing, and a pick archives the attempt with work.
  When the Timber found has `--take-name` (set `TIMBER_APP_TIMBER_PATH` to a
  build of Timber's main branch), a pick with it is run in a temporary
  repository too: a taken branch name changes nothing, and then one
  worktree is left, on the arena's name, with the winner's commits,
  uncommitted, untracked, and ignored files, and the other attempt's work
  under its ref. `tests/arenas-view.test.tsx` carries the winner's sessions
  through a pick in the mock, and `tests/session-layout.test.ts` and
  `tests/session-sleep.test.ts` cover an attempt's agent sleeping and the
  move of saved sessions.

## Bots

A bot is a file in `.timber/bots/` of a repository that watches its tracker
and takes issues with a label or in a status (Coding-M8s/timber-app#372).
Timber owns the file format and every rule in it: which keys a file may
hold, the ranges of `cap` and `every`, which issues match, what counts as
claimed, and how a take claims and creates a worktree. The app repeats none
of them. It uses Timber's bot and issue update records for apps ("Bots for
app consumers" and "Issue updates for app consumers" in Timber's
`docs/ide-contract.md`), read in `src/shared/bots.ts`, which is pure, and run
from `src/bun/bots.ts`. The engine has `listBots`, `checkBot`, `takeBot`,
`verifyBot`, `updateIssue`, `newBot`, `approveBot`, `setBotEnabled`,
`botRecords`, `retryBotKey`, `startBotAgent`, `notifyBot`,
`openBotPullRequest`, `finishBot`, and `createIssue`; issue mode adds
`slackReply`, `slackItems`, `putSlackItem`, and `removeSlackItem` (see
"Slack").
The side panel's Bots view (#374) shows and controls them, the runner
(#375) checks and takes on a timer, and a `pr` bot opens its pull request,
checks the merge, and marks the issue done (#376).

- **Commands.** Each runs Timber once in the primary checkout, as an
  executable plus an argument array, with standard input closed. Options
  come first with their value joined by `=`, and every operand (a bot's
  name, an issue key, a worktree, a template) follows `--`, so a value that
  starts with `-` never reads as an option: for example `__app-bot take
  --digest=<hex> --workflow-digest=<hex> -- <name> <key>`. Each waits longer
  than Timber's own limit (`BOT_TIMEOUTS_MS`: list and new 30 seconds, check
  and an update 45, take 180, and verify 300), so Timber ends by itself and
  prints its record instead of being stopped in the middle of a write. The
  window waits longer still, and for a take without a limit, since a take
  waits for the repository's turn.
- **Readers.** Every record has `schemaVersion: 1`; another version is a
  failure, and unknown fields are ignored. A reader checks the shape the
  contract gives and that the outcome agrees with the other fields and with
  how Timber exited, for example a take that says `taken` without a worktree,
  or a verify that says `mismatch` with no paths, is unreadable, never acted
  on. Settings are checked for types and words only, apart from a few
  things the app relies on: `everyMs` and `cap` must be whole numbers above
  zero, since they will drive a timer and count slots, a trigger has a label
  or a status, and a valid entry's settings carry its own name. An answer
  bot (`slack.mode` `answer`, see "Slack" below) has `level` and `trigger`
  null, and only an answer bot may: a bot whose level, trigger, and mode
  disagree is unreadable, so a misread bot is never checked. A `slack`
  block is read for its shape only (the ID shapes and the number of callers
  are Timber's), and is null when the file has none or Timber is older than
  it.
  Issue and pull request links must be http or https addresses. The
  instructions are kept exactly as Timber gave them.
- **Failure reasons.** A failed check, take, verify, or update has a
  `reason`: Timber's own (`offline`, `sign-in-needed`, `not-configured`,
  `not-found`, `forbidden`, `failed`), or the app's: `timber-not-ready`,
  `unsupported`, `not-listed`, `refused` (an incomplete request),
  `unreadable`, and `stopped`, when the app stopped Timber at its limit. A
  stopped take may have left its claim, so its issue goes on the skip list
  like any failed take; a stopped update may have written part of it.
- **A Timber without bots.** Released 0.2.0 has neither `__app-bot` nor
  `__app-issue-update`. As for arenas, the answer is `unsupported` only when
  Timber exited with 1, printed nothing, and its standard error says
  Commander's `unknown command` or `unknown option` for one of them, or
  Timber's `Unknown __app-bot action` (builds between had fewer actions).
- **Answer bots and `slack` blocks** (issue 670). `listBots` runs
  `__app-bot list --with-answer-bots`, so answer bots are listed too. A
  Timber older than the flag (and `slack` blocks), such as 0.4.0, refuses it
  with Commander's `unknown option` and nothing on standard output, and the
  list runs again without it: one run with a Timber that has it, two
  otherwise. The list's `slack` says whether the record's `features` name
  `slack`. The runner never checks an answer bot: it watches no tracker,
  and Timber refuses `check` and `take` for it. Its row says "Answers in
  Slack" in place of the level, trigger, cap, and interval.
- **Approval.** A bot runs on a machine only once the person turned it on
  there and approved the pair of digests Timber lists for it: `digest`, of
  the file's exact bytes, and `workflowDigest`, of what `.timber.toml` adds
  when it runs (the workflow's name, the agent it falls back to with its
  command and arguments, and the repository's and the workflow's
  `post_create` hooks). Both are opaque. A change to either is another
  pair, so the bot needs approval again. They are kept in the settings file
  as `botApprovals`, by primary checkout: one entry per bot with `on` and the
  pair approved last, the most recently changed last and at most 200 per
  repository, as for chop approvals. Turning a bot on keeps its approval,
  and approving keeps whether it is on. `listBots` and `checkBot` say for
  each bot whether it is `approved`, `needs-approval`, or `cannot-approve`
  (invalid, or no workflow digest, for a workflow `.timber.toml` lacks), and
  whether it is on.
- **Taking an issue.** `takeBot` runs in the repository's turn, shared with
  New worktree, rebase, and the others. Inside the turn, right before Timber
  runs, it reads the saved entry: a bot that is off, or was never approved,
  runs nothing (`not-approved`). Otherwise it passes the approved pair, and
  Timber refuses (`stale-digest`) when the file or `.timber.toml` changed
  since, so the app never re-reads the list first. With `{ slack: true }`
  it passes `--slack`, which takes an issue that does not match the
  trigger, such as one made from a Slack message; Timber allows it only for
  an issue-mode bot. A Timber older than the option is `unsupported`, and
  the issue stays off the skip list, since Commander refused it before any
  request. `issue` gives the title and link kept with the worktree, which
  otherwise come from the check that offered the issue.
- **Making an issue.** `createIssue` (`src/shared/issue-create.ts`, run from
  `src/bun/issue-create.ts`) runs `__app-issue-create` with the title, and
  the body when not blank, in the request's tracker or the repository's
  default ("Issue creation for app consumers" in Timber's
  `docs/ide-contract.md`). The body goes in a file, `body.md` with mode
  `0600` in a new folder only this user can open (`mkdtemp`), passed as
  `--body-file` and removed after, whatever happened: a command line has
  size limits and other users can read it. The command shown
  (`issueCreateCommand`) has `<title>` and `<body>` in place of both, which
  may be a Slack message's text. It writes the tracker, not the repository,
  so it does not wait for the repository's turn; the app waits 45 seconds,
  longer than Timber's 30 for the create, or 120 seconds when a part is
  asked, as Timber then may look up the milestone and runs one update after
  the create, each with its own 30 (the window waits 150). A failed create is not always
  nothing made: one whose create Timber sent and got no answer to, one the
  app stopped, and one whose record cannot be read may have made the issue,
  and the message (Timber's words, or the app's) says so. The title goes on
  the command line, as Timber has no title file, so other users of the
  machine can see it while Timber runs. A Timber without the command
  (`unknown command`) is `unsupported`.
  New issue on the issues board (issue 635) also asks for labels
  (`--label` each), an assignee, a priority, `--sprint=current`, and a
  milestone ID, each joined to its option with `=` and shown in the
  command; a Slack bot asks for none. Timber sets them with
  `__app-issue-update`'s writers once the issue exists, and refuses `none`
  for the assignee, sprint, and milestone of a new issue, so the dialog
  never offers it. One part it cannot set writes none of them and leaves
  the issue: the record stays `created`, and the app reads which parts were
  not set, the labels the tracker took, whether the body was cut, and
  Timber's words for why (`notSet`, `labels`, `bodyCut`, `problem`).
- **New issue.** `NewIssueDialog` (`src/mainview/new-issue-format.ts` for
  its choices and words) offers what the board already read for its
  tracker: the people (read as the dialog opens, as Assign to does), the
  labels and priorities of the issues in the list shown, the open
  milestones, and the current sprint where the details panel offers it.
  The store's `createBoardIssue` runs the create once and never again by
  itself; after an issue was made it reads the board's lists again, which
  is the only way the issue reaches the board. The mock engine lists an
  issue it made in the next reads of its tracker's lists that would hold
  it.
- **Issue updates.** `updateIssue` is not tied to a bot, so it is not gated
  by an approval: a bot's `pr` and `done` text must come only from a bot
  listed as approved. `fillPlaceholders` fills that text as Timber does, in
  one pass with Timber's pattern, an unset or unknown placeholder becoming
  empty; Timber fills the `claimed` event itself during a take, with
  `{machine}` as the host name. The main process fills the `pr` and `done`
  events (`botEventUpdate`) with its own host name, so the window never
  needs it. The command shown before an update runs (`issueUpdateCommand`)
  leaves out comment and field values. Records, instructions, comments, and field values are never
  logged.
- **The mock engine.** `/work/timber` has a valid start bot, a notify bot,
  a file Timber refuses, and Slack bots (`src/mainview/engine/mock-bots.ts`):
  `slack-triage` (issue mode, no app: not connected), `slack-fixer` (issue
  mode, its app held here: connected), `slack-teammate` (issue mode, a
  teammate's app: owned elsewhere), and `slack-helper` (answer mode).
  `/work/billing`, whose pull requests are on Bitbucket, has the `pr` bot
  `invoice-fixer` with Jira events, which takes an issue, opens a
  bitbucket.org pull request, and reaches done once `setBotVerify` says its
  merge holds (issue 763); a `failed` verify with an older Timber's words
  acts out that Timber's refusal.
  `setSlackSupport(false)` acts out a Timber older than `slack` blocks: each
  file with a `slack` block, answer bots too, listed as invalid with Timber
  0.4.0's error (`Unknown key "slack" in the settings. Use level, ...`, from
  its `src/bots/file.ts`), `slack: false`, and `take --slack` and
  `createIssue` unsupported. `createIssue` makes GitHub issues numbered from
  101, or answers as `setIssueCreates` says. Its
  controls decide the list, the issues a check finds, how takes end and
  whether their setup was skipped, verify and update answers, and log every
  call. A take of an approved bot that is on adds the worktree to the
  pretend disk, and later checks count that issue as claimed. A take for a
  notify bot fails, as Timber's does. Each listed bot's file, and each New
  bot writes, is on the primary checkout's pretend disk, so the approval
  and a file tab can read it.
- **The Bots view.** `src/mainview/components/BotsPanel.tsx` draws the bots
  of the selected worktree's repository; its words and row model are pure,
  in `src/mainview/bots-format.ts`, with what a bot's one ⋯ menu offers
  (`botMenuEntries`), the filter (`filterBotRows`), and how many cards
  show (`NEEDS_YOU_SHOWN`). The store keeps `bots`, by primary
  checkout: `{ list, log, skip, needsYou }`
  (`src/mainview/store/bots-state.ts`), where `list` is null until the
  first read. A read of the list replaces only `list`, with a ticket per
  repository so the latest read wins; a read that a later one superseded
  answers what the later one gave. The list is read when the view shows
  another repository, after every reload of that repository while the view
  shows (so a pull or a save that changed a bot file shows needs
  approval), and after New bot, an approval, or a switch. There is no
  engine event for a bot file changing. A row's state is, in this order,
  invalid, cannot run, off, needs approval (on but not approved), and on.
  Turning a bot on that is not approved reads the list, reads the file from
  the primary checkout (`readWorktreeFile`), and reads the list again; the
  approval dialog opens only when both reads gave the same pair of
  digests, and approves that pair, so the text shown was on disk while the
  pair held (three tries, then it says the file kept changing). Timber's
  take refuses a stale pair anyway. When the file changed while the dialog
  was open, the pair shown is still saved, and the app says the bot needs
  approval again rather than that it is on. A file whose path is not right in
  `.timber/bots/` of the primary checkout, or that is not text, is never
  approved. New bot and Edit open the file in the primary checkout's File
  tab, since the approval is of that working tree. The log (at most 50 per
  bot) and the items are window state; the skip list and the worktrees
  bots took are the engine's (`botRecords`, below), read with every list
  into `skip` and `worktrees`. Retry is `retryBotKey`, in the window and
  the engine, Dismiss `dismissBotItem`. Start agent (`startBotItem`)
  starts the bot's agent with its prompt through `startBotAgent`. The
  item goes only once a session started, so a refusal leaves it to try
  again. The `BotItem` kinds (in `src/shared/bots.ts`) are `staged`,
  `notify`, `no-commits`, `mismatch`, `pr-closed`, and `take-failed`. The
  spec's "Open worktree" on a notify item, and the next check time and
  running count on a row, are not drawn yet.
- **Bot records.** The main process keeps, in the settings file beside
  `botApprovals`, `botWorktrees` (by primary checkout, one entry per
  worktree: path, branch, bot, issue key, title, link, and whether the
  agent started) and `botSkips` (by primary checkout, bot and key), each
  at most 200 per repository, the oldest dropped first
  (`src/bun/bot-worktrees.ts`). `take` writes both inside the repository's
  turn, from its own answers, never from the window: a worktree it made
  (taken, or failed with the worktree kept) is linked with the issue as
  the bot's last check in this process read it, and a failed take (also
  one the app stopped) puts its key on the skip list. `check` passes the
  saved skip list as well as the one it is given. `botRecords` reads them
  without Timber, so a badge shows even when Timber is missing. A link
  counts only while its worktree is listed with the same path and branch,
  so a new worktree at an old path is not taken for the bot's.
- **Starting a bot's agent.** The window cannot send a prompt with Enter
  (its `openTerminal` never carries a chop), so `startBotAgent` takes only
  the repository, the worktree, and a size. The main process finds the
  worktree's link, lists the bots with Timber, and requires the bot to be
  approved as it is now, so the instructions typed are the ones approved.
  The prompt (`botPrompt`) is the instructions, a blank line, `<key>:
  <title>` and the link, and at `pr` a blank line and "Commit your work
  when you are finished."; it must pass `pasteProblem`. The agent is the
  bot's `agent`, found in Settings or none, never another, or the default
  agent (`defaultAgent`), read as a prompt chop's is (`readAgentChoice` in
  `src/bun/saved-agents.ts`), and it starts as a prompt chop does
  (`terminals.open` with a prompt). A workflow's own agent cannot take a
  prompt (a prompt goes to an agent from Settings only), so a bot with a
  `workflow` and no `agent` gets the default agent; its workflow still
  names the setup hooks. Once the agent started, the link says so.
- **Notices.** `notifyBot` shows a desktop notification for a bot item
  while Settings, Notifications has them on (`statusNotifications`; the
  per-status choices are about sessions). Its id comes from `botNoticeId`
  (`src/shared/status-notices.ts`), apart from every session's, so a
  notice for the same bot and issue replaces the one before, and a click
  only brings the window forward. The main process shows only a notice
  `isBotNotice` accepts: short text without control characters. The words
  are `describeBotNotice`'s. One check raises at most `BOT_NOTICE_LIMIT`
  (3) one by one, then one for the rest.
- **The runner.** `src/mainview/store/bot-runner.ts`, started by the
  store's `start()` and stopped with it, runs in the window, which has the
  repositories, whether Timber is ready, the sessions, and the Bots state.
  Every wait goes through the store's `Schedule`, so tests move the clock
  by hand. It reads each listed repository's bots once, and again on a
  sweep every minute for a read that failed, or when the repositories or
  Timber change, through the store's `readBots`, which hands every answer
  to it, also the Bots view's. A bot runs while it is listed valid, on,
  and approved; any other answer stops its timer, and `unsupported` stops
  the repository's. Each bot has one timer: it checks at once, then every
  `everyMs` from the start of the last check, and the next is set only
  once a check and its takes ended, so two never overlap. A failed check
  waits its interval, then twice as long for each failure after, at most
  an hour. While Timber is not ready a tick checks nothing, and the log
  says so once. Each check and take is logged with its command
  (`botCommand`) before it runs. A check that says the bot is off or not
  approved stops it and reads the list again, so the row shows needs
  approval; new digests that are approved read the list for the new
  settings. A notify bot remembers its matches in memory and raises an
  item for each new one; a truncated check keeps the keys it remembered.
  Other levels take the bot's Slack queue first (issue mode, below), then the
  candidates, newest first, up to the cap less the bot's running worktrees; `stale-digest` or `not-approved` stops the
  rest and reads the list again. After `taken` the store reloads the
  repository and the records, runs setup in a visible session first when
  Timber skipped it (`timberWorktreeSetup` with the bot's workflow, one
  request at a time per worktree, as New worktree does: the agent is asked
  for once the setup session is there), then at `stage` adds a `staged`
  item, and at `start` and `pr` starts the agent through `startBotAgent`;
  when that fails, the worktree is staged with the reason. A failed take
  adds a `take-failed` item. A bot worktree counts against the cap while
  it is listed and its agent is not finished: done status, the agent
  ended, or its session gone, whichever comes first, remembered for the
  window's life. After a restart no agent is known, so a bot worktree
  counts until it is removed or a pull request is open for it (a merged
  or closed one found for its branch may be older than the work, so it
  does not count), and each listed worktree whose agent never started gets its staged item
  back, also one dismissed before. The notify memory and the log start
  empty, so each match alerts once more after a restart. The runner never
  selects a worktree or takes the keyboard. It runs while the window is
  hidden, by due times, which a throttled hidden page only delays.
- **Pull requests and done.** At the `pr` level a bot takes each of its
  worktrees further after the agent finished
  (`src/mainview/store/bot-lifecycle.ts`), at the start of each of the
  bot's checks, while it is on and approved, and at once the first time a
  session change finds the agent finished. The step is `nextBotStep`'s:
  with no pull request kept, the pull request opens once the agent
  finished, or as soon as Timber lists one open or draft for the worktree
  while no agent is known (after a restart, such as one the person
  opened), which is adopted;
  with one kept, its merge is checked once Timber lists it merged, and an
  item is raised once it is closed. Only the pull request kept for the worktree counts,
  by its link, since a branch used again can list an older one. Before
  each check whose bot has a kept pull request that is not done, the
  repository's pull requests are read again, since background fetches may
  be off. Each command is logged before it runs (`timber pr`, then the
  event's `__app-issue-update`; `__app-bot verify`, then the `done`
  update). A failure is logged once while it stays the same, and the step
  is tried again at a later check: after each failure in a row twice as
  many checks pass first, at most 32. Each item is raised once:
  `no-commits` per commit of the worktree (a new commit looks again),
  `mismatch` per pull request, whose merge is then not checked again,
  `pr-closed` per pull request, for the window's life, so a restart
  raises a mismatch or a closed pull request once more. The bot's items
  for the issue go once the pull request opened, and once it is done.
  - `openBotPullRequest` (`openPullRequest` in `src/bun/bots.ts`) needs
    the link, the bot on and approved as listed now, at the `pr` level,
    and no pull request kept. A worktree whose commits ahead of its base
    were counted as none is `no-commits` without running Timber; counts
    that are unknown are Timber's to judge. It runs `timber pr` through
    the worktree commands (`pullRequest`, in the repository's turn), with
    `botPullRequestRequest`: title `<key>: <title>` (the key alone with no
    title kept), body `Issue <key>: <link>` and `Opened by the Timber bot
    <name>.`, draft as the bot says, the saved base, no reviewers. The
    body does not close the issue on merge, since a mismatch must write
    nothing. `created` or `exists` keeps the link (`pullRequest` on the
    bot worktree record), then the `pr` event is sent, only when the bot
    is still on with the pair it was listed with, since `timber pr`
    waited for the repository's turn. A link that could not be saved
    sends no event, so the next try finds the pull request open and sends
    it once. A failed `pr` event is logged only, as a failed claimed
    event is.
  - `finishBot` (`finish`) needs the same, a pull request kept, and work
    not done yet. It runs `verify`; a pull request other than the one
    kept is refused. A
    mismatch writes nothing. Verified sends the `done` event, with
    `--close` when it has a status, which closes a GitHub issue (Jira and
    Linear ignore it); a GitHub bot whose `done` event has no status never
    closes its issue. The work is kept as done (`done` on the record)
    once the event changed nothing, worked, was stopped, wrote a part, or
    stopped answering (`offline`) once the issue was read (`botEventSent`),
    so its comment is not sent twice (a comment-only event that went
    offline is tried again), and in memory too, so a record that
    could not be saved does not send it again; a failure before any write
    is tried again. A status already
    further along is logged, never an item.
  - Two calls for one worktree never run at once in the main process.
    `verify` runs for a pull request on any host, with no version check
    (issue 763). A Timber with Coding-M8s/timber#305 (after 0.5.1) checks
    Bitbucket merges as it does GitHub's; an older one refuses a worktree
    on Bitbucket, and that refusal, like a missing Bitbucket login, is a
    failure: logged once in Timber's words while it stays the same, and
    tried again after the backoff above, each try logging its `verify`
    command first, so a Timber updated later marks the work done. A Bitbucket verify may fetch twice, so the main process
    waits five minutes for it (`BOT_TIMEOUTS_MS`), longer than Timber's
    own limit of about four and a half.
  - Not done: `done` at the `start` level for a pull request the person
    opened (the spec allows it; nothing is kept there to tell an older
    pull request of a reused branch from the new one), and the spec's
    "the log says it was already done" for a mismatch on a done issue,
    which would need the issue read. After a restart no agent is known,
    so a started worktree with no pull request gets none from the app;
    one the person opens is adopted, and its merge is then checked. A
    worktree removed before its merge was seen is never marked done.

### Slack

A bot can be called from Slack (issues 669 to 674). Each such bot gets its
own Slack app, made from the app and owned by one person, and only the
owner's machine holds its tokens and talks to Slack. There is no relay: the
main process calls Slack's Web API itself, and while the app is closed,
nothing answers. Issue 669 adds the tokens, the Web API, and Connect Slack;
issue 671 the socket and who may call a bot; issue 672 the Bots tab's
controls; issue 673 issue mode; issue 674 answer mode.

- **Tokens.** `src/bun/slack-tokens.ts` keeps `slack-tokens.json` beside the
  settings file, mode `0600`, written to a temporary file that is renamed
  over it (`src/bun/private-file.ts`, shared with `agent-keys.json`). A
  temporary file left by a crash is never read; a file that cannot be read
  reports `problem()`, reads nothing, and the next save replaces it. Per
  workspace (team ID) it holds the person's App Configuration access and
  refresh tokens, when the access token expires, and the person's member ID;
  per primary checkout and bot, the app ID, the workspace, the member ID of
  the person whose configuration token made it, the owner's member ID once
  connected, and the bot token (`xoxb-`) and app-level token
  (`xapp-`) while connected. No token is sent to the window, put in an
  agent's environment, or logged, and no message holds one.
- **Web API.** `src/bun/slack-api.ts` calls Slack over `fetch`, with no Slack
  SDK: `rotate` (`tooling.tokens.rotate`), `createApp`
  (`apps.manifest.create`), `authTest`, `botInfo`, `post`, `postEphemeral`,
  `permalink` (`chat.getPermalink`), `react`, `replies`, `users`, `user`, and
  `openConnection`
  (`apps.connections.open`). The token goes in the Authorization header,
  never in an address, and in a body only for `tooling.tokens.rotate`,
  whose refresh token Slack takes as a form field; a redirect is refused; each call gives up
  after 15 seconds. A failure throws `SlackError` with the method and
  Slack's `error` code, or the app's own: `offline`, `ratelimited` (HTTP 429,
  never retried by itself), `http_<status>`, and `unreadable`.
- **Manifest.** `slackManifest(botName)` in `src/shared/slack.ts`, pure: the
  app and its bot user are named after the bot (cut to Slack's 35
  characters), Socket Mode is on, the messages tab is on so people can write
  to the bot, the bot events are exactly `app_mention` and `message.im`, and
  the bot scopes exactly `app_mentions:read`, `im:history`,
  `channels:history`, `groups:history`, `chat:write`, `reactions:write`, and
  `users:read`.
- **Connect Slack.** `src/bun/slack-setup.ts`, through the engine's
  `slackConnectStart`, `slackConnectFinish`, `slackDisconnect`, and
  `slackState`. The bot is found through Timber's list (`listBots`), which
  owns the file's rules, so a bot Timber cannot read gets no Slack app. The
  list carries answer bots (issue 670); a Timber older than `slack` blocks,
  such as 0.4.0, reads a `slack` key as unknown, so no bot can connect with
  it.
  - Start: with pasted configuration tokens, they are renewed at once (which
    names the workspace and the person) and saved; without, the workspace
    saved last is used, or the answer is `needs-config`. A token that
    expires within 10 minutes is renewed first. Slack refusing one
    (`invalid_auth`, `invalid_refresh_token`, `token_expired`,
    `token_revoked`, `not_authed`, `account_inactive`) forgets it and says "The configuration token was
    refused. Make a new one.", so the next start asks again. The file must
    have a `slack` block written one key per line and must not name another
    person's app. Pasted tokens are always saved. A `slack-tokens.json` that
    cannot be read is named in the failure, and pasting configuration tokens
    replaces it. An app made here before is used again, never made twice;
    one the file names whose owner is the person of a workspace saved here
    (their second machine) takes its tokens here too. Otherwise the app is
    made from the manifest, kept with no tokens (`connecting`), and its
    settings page is returned, where the person installs it and makes its
    tokens.
  - Finish: the bot token must start `xoxb-` and the app-level token `xapp-`;
    a wrong one fails naming the field by Slack's label, never by its
    prefix. The app-level token must name the app, the bot token's
    `auth.test` must be a bot in the same workspace and `bots.info` must give
    the same app, and `apps.connections.open` must accept the app-level token
    (`auth.test` is not documented for app-level tokens, and this also proves
    `connections:write` and Socket Mode). The owner is the member ID the
    configuration token that made the app belongs to, as
    `tooling.tokens.rotate` gave it and kept with the app, so an expired or
    replaced configuration token does not change it. Then, in the
    repository's turn, the file's bytes must still have the digest Timber
    listed, be UTF-8 text, and name no other app (a teammate's, pulled in
    since start); `withSlackIds` writes `app` and `owner` into the `slack` block,
    every other byte kept (a line already there keeps its comment, a new one
    goes after `mode:`); the file is replaced by a temporary file whose name
    does not end in `.md`, keeping its mode; and Timber lists it again. A file
    Timber cannot read then is put back. When the old pair of digests was
    approved, the new file's digest is approved with the same workflow
    digest; a bot never approved stays so, since its instructions were never
    reviewed. The tokens are kept last.
  - Start, finish, and Disconnect run one at a time on this machine, so two
    starts never make two apps or spend one refresh token twice.
  - Disconnect forgets the bot's tokens and keeps its app and owner, so the
    next Connect uses the same app. A second Disconnect, with the tokens
    gone, forgets the app too, so the next Connect makes a new one (after
    the app was deleted in Slack, or made in the wrong workspace). Deleting
    the Slack app is left to the person, in Slack.
  - `slackState(repository, bot, app, owner)` reads no file and runs no
    Timber: it compares what this machine holds with the file's `slack.app`
    and `slack.owner` as the window listed them (`slackStateOf`, pure): `not-connected`, `connecting`, `connected`,
    `owned-elsewhere`, or `lost` (the socket's, issue 671), with a reason and
    the owner's display name. The name is read with the bot's own token, so
    only for a bot connected here, once (a failure is kept too, until the bot
    connects again, so a state read never waits on Slack twice); a
    teammate's machine holds no token for the workspace and shows none.
- **Sockets.** `src/bun/slack-bots.ts` keeps one Socket Mode connection
  (`src/bun/slack-socket.ts`) per bot that has a `slack` block, is on and
  approved here, and whose app's tokens this machine holds, the file's
  `slack.app` being the app held. Never two for one app: a second primary
  checkout of the same repository holding the same app opens none, and the log
  says so once. Every list of a repository's bots (the window's `listBots`,
  and Connect Slack's own) opens and closes them, so a bot turned off, a file
  changed and not approved again, or a bot gone closes its socket; turning a
  bot off, Disconnect, removing the repository, and quitting close it at once.
  The `slack` block comes from Timber's list (issue 670), so a Timber older
  than `slack` blocks opens none. An `answer` bot whose agent has no
  read-only mode is listed invalid (answer mode, below), so it gets none.
  - The socket opens an address with `apps.connections.open` and the app-level
    token. Every envelope with an `envelope_id` is acknowledged at once,
    before it is handled; one heard before is acknowledged and not handled
    again (the last 1000 are kept, across reconnects). On Slack's `disconnect`
    a new address is opened at once (after a connected minute; sooner, it
    backs off, so a Slack that says hello and then goodbye is not asked in a
    loop), and `link_disabled` (Socket Mode turned off for the app) gives up.
    A socket that drops, or an address or socket that cannot be opened, is
    tried again after 1s, 2s, 4s, and so on up to 60s, back to 1s after a
    connected minute; an app-level token Slack refuses is not tried again
    until the next list of the repository's bots. Why Slack cannot be reached
    shows as the bot's `lost` state until it is connected again.
  - Sleep and wake: every 15 seconds the socket is pinged. A tick that comes
    more than 45 seconds late (the machine slept), or nothing heard for 30
    seconds (a socket left half dead by a network change), opens a new address
    at once, without a restart. What Slack sends again after the wake is not
    handled twice: envelopes by their ID, and messages by channel and time,
    per bot (one message may also come as two events).
- **Who may call a bot.** `decideSlackEvent(event, bot, memory, now)` in
  `src/shared/slack-events.ts`, pure, reads a mention (`app_mention`) or a
  direct message (`message` in an `im`); edits, deletions, and joins are not
  calls. It ignores the bot's own messages, a mention in a channel `channels`
  does not list (`channels` never filters direct messages, whose IDs it cannot
  hold), and direct messages when `direct` is off. It calls for the owner,
  though unlisted, and for each listed caller, a member ID or another app's
  bot ID, so Timber bots can call each other. It ignores an unlisted bot
  silently and refuses an unlisted person with one message only they see (in
  the thread when there is one, since Slack shows none in a thread not yet
  active), once per caller per bot per hour: "Only people <owner name> has
  added can ask @<bot>. Ask <owner name>." The bot's own `<@U…>` is taken out
  of the text. A call is checked again against a new list of the repository's
  bots before anything is done, so a caller taken out of the file since, or a
  change not approved, calls nothing; nor does a call when that list fails.
- **A call.** In a thread at its bot limit (below) a call does nothing but
  post the stop message once; a thread that cannot be read calls nothing.
  Otherwise the message gets an `eyes` reaction, and `SlackCall = {
  repository, bot, mode, caller, channel, ts, threadTs, text, permalink }` is
  handed on: to the window for `issue` mode (`onSlackCall`, the `slackCall`
  message; the text becomes the issue's body, below), kept in the main process
  for `answer` mode (issue 674). `permalink` is the message's link
  (`chat.getPermalink`), read for issue mode only; when Slack gives none the
  call goes on with null.
- **Issue mode** (issue 673). The window makes the issue and takes it, through
  the runner (`src/mainview/store/slack-items.ts`, pure parts in
  `src/shared/slack-items.ts`); the main process relays the call in and the
  replies out.
  - A call to a bot that is not a valid `start`, `stage`, or `pr` bot listed on
    and approved here makes nothing and replies "Failed: <why>". A message with
    nothing but blanks makes no issue and gets "Say what you need after
    @<bot>." Otherwise `createIssue` runs with the bot's tracker, logged first
    with `issueCreateCommand` (title and body left out): the title is the
    message's first line that is not blank, which Timber cleans and cuts to
    255 with "…"; the body is the message, a blank line, and "From Slack:
    <permalink>". No label and no claim are asked for, so the trigger never
    matches it and teammates' machines never pick it up. A create that failed,
    or a Timber without `__app-issue-create`, replies "Failed: <reason>".
  - A made issue is kept as `SlackItem = { bot, key, url, title, channel,
    threadTs, state, note }` (`title` as Timber made it, for the take; `note`
    the last "Needs a person" reason said), then "Made <key>: <url>" is
    posted, then the runner is asked to take it. Kept before posting, so a
    restart between the two still takes it. Of the message only the title
    Timber made is kept.
  - The runner takes a bot's Slack queue, oldest first, at the start of each
    check (after the lifecycle's step, before the check), right after a
    call, when a bot worktree's agent finished, and when its pull request
    opened, never at the same time as the bot's check (a check due meanwhile
    runs once the queue was taken, and a bot turned off and on while its old
    run ends takes the queue at its first check).
    Each take runs `__app-bot take --slack` with the issue's title and link
    (`takeBot(..., { slack: true, issue })`, in the repository's turn), logged
    with `--slack` first, and only while the cap less the bot's running
    worktrees leaves a slot. The item is kept as `taking` before the take. An
    item with no slot is told "Queued behind <n>." once, n being the bot's
    running worktrees and the queued items before it.
  - Each step is said once, only when the item went further: "Worktree ready
    for <key>; it waits for someone to start the agent." (`stage`), "Agent
    started on <key>." (`start` and `pr`, also when the person starts it from
    a staged item after the agent failed to start), "Pull request: <url>"
    (`pr`, from `bot-lifecycle.ts`'s `stepped`), "Done: <key> merged and
    checked.", and "Needs a person: <reason>" once per reason (no agent
    started, no commits, a merge that does not hold, a closed pull request, a
    take claimed by someone else, which lets the item go). An item is let go
    after its level's last line (`staged`, `started`, or `done`). A failed
    take goes on the skip list with its `take-failed` item as any take's does
    and replies "Failed: <Timber's reason>"; Retry puts the item back in the
    queue, so its take runs again and says how it went, and dismissing the
    item lets the Slack item go. A take refused until the bot is approved
    again (`stale-digest`, `not-approved`) leaves it queued, says nothing,
    and stops the queue and the check.
  - Saved items: `src/bun/slack-items.ts` keeps them in the settings file
    (`slackItems`, by primary checkout, at most 200 each), one change at a
    time in the file's turn, through `slackItems`, `putSlackItem`, and
    `removeSlackItem`; the window changes them one at a time per repository,
    so they are kept in order. After a restart the store reads them again
    and the runner takes the queue at the bot's first check. An item left
    `taking` whose take Timber's records show ran (a worktree or a skip for
    it) is not taken again: it says "Needs a person: The app stopped while it
    was taking <key>. ..." once and is kept as failed, so Retry takes it
    again and dismissing its item lets it go.
  - `slackReply` posts through the same thread limit as every reply. The
    main process posts, and keeps an item, only in a thread it handed a call
    on for since it started, or one a saved item holds, for that bot; any
    other is refused. A reply that fails, or a thread at its limit, is
    logged in the bot's log and not tried again.
  - Not done: items whose worktree was removed, or whose bot left the list,
    are kept until their level's last line, Retry, or dismiss.
- **Answer mode** (issue 674). An `answer` bot's call stays in the main
  process: `src/bun/slack-answer.ts`, pure parts in
  `src/shared/slack-answer.ts`. A listed caller's question becomes the
  agent's prompt, with the thread it is in, whoever wrote there (an
  unlisted person's message too, once a listed caller asks), so the agent
  may read the repository and must not write files or run commands,
  whatever the owner's saved agent arguments allow.
  - The agent is the one the bot names, or the default agent, as for any bot
    (`botAgent`). It runs only with its registry row's `answer` arguments
    (see "The agent registry"), after the executable found for the saved
    row, and none of the row's own arguments. Only Claude Code has one:
    `-p --tools Read,Grep,Glob --restricted --strict-mcp-config
    --no-session-persistence`, which leaves it the reading tools, kept in the
    checkout, without the user's settings files, hooks, MCP servers, or a
    saved conversation. It keeps the repository's CLAUDE.md. It
    can read any file in the checkout, `.env` included, and its answer is
    posted in Slack. Codex and Cursor CLI have none (see
    docs/verification.md).
  - `answerAgent` decides, for the run and for the list alike: `run`;
    `no-mode`, for a row the registry does not know, a wrapper picked as the
    agent, or an agent with `answer` null; or `unresolved`, when no agent
    can be picked or found now. `listBots` in `src/bun/index.ts` passes each
    list through `withAnswerModes`, which makes a `no-mode` bot invalid
    with the error "<agent> cannot answer from Slack: it has no read-only
    mode Timber knows": its row shows Invalid with it, it gets no socket,
    and Connect Slack and the Callers picker refuse it ("<bot> cannot be
    used: ..."). Its approval and switch are kept, so it runs again once
    its agent changes. The mark follows this machine's saved agents, not
    the file. A list without a valid answer bot reads no agents.
  - The run: in the primary checkout, without a pane (`runOnce`, as
    generating text runs an agent), the prompt on its standard input: the
    bot's body exactly as Timber gave it, then the thread oldest first, one
    "<name>: <text>" per line (names read with the bot's token; the bot's
    own messages by its name, another app's by its bot ID), then the
    question, each part after a blank line. Only messages written before
    the call are the thread, so a queued call does not see later ones. A
    follow-up mention asks again with the thread so far; nothing is kept
    between runs. A thread that cannot be read leaves the question alone.
  - Its environment is the app's, with the row's config folder, without
    what ties a process to a session, and without any variable whose name
    holds `SLACK` or whose value holds a Slack token (`answerEnvironment`).
  - One answer per bot at a time; others wait in order. When a call's turn
    comes, a repository no longer in the list, or a bot that no longer
    listens here (turned off, changed, or disconnected), runs and posts
    nothing.
  - After 5 minutes it is stopped and the thread hears "I ran out of time on
    this one." An answer over 3,900 characters is cut, never inside a
    character or a `<...>`, with "(cut: the full answer was longer)".
    Mentions are kept, so it can call another bot; `<!channel>`, `<!here>`,
    `<!everyone>`, and a user group's `<!subteam^...>` become plain words. An answer that looks like it holds
    a Slack token is not posted. A failed start, a non-zero exit, nothing
    printed, an answer too long to keep whole, or no agent to run replies
    "I could not answer this one."; why goes to the log only, and nothing
    given to the agent or printed by it is logged. The reply goes through
    the bot limit below. Quitting stops the runs under way.
- **Loop limit.** Every call and every reply goes through the same check, one
  at a time per bot (replies through the manager's `reply`): it reads the
  thread (`conversations.replies`, up to 10 pages) and counts bot messages,
  all bots together. Under 20 it posts. At 20 it posts "I stopped here: this
  thread has reached 20 bot replies." once and nothing more there; once is
  read from the thread itself (this bot's stop message is there), so a restart
  never posts it twice. A thread that cannot be read gets nothing. Mentions in
  replies are kept.
- **Logs.** Which bot was called or refused, by member or bot ID, and why a
  socket cannot reach Slack. Never message text, a token, or the socket's
  address, which carries a one-use ticket.
- **The bot's log in the window (issue 672).** `onActivity` hands each call,
  refusal, reply posted, and reply failed (with why) to the window as a
  `SlackActivity` (`onSlackActivity`, the `slackActivity` message), which
  the Bots view writes into the bot's log: "Called by <name>", "Refused
  <name>", "Replied", "Reply failed: <reason>". The name is read once per
  member with the bot's own token (`users.info`), never waited on, and
  falls back to the member ID (a failed read is asked again next time); another app's bot ID shows as it is. Never a
  message's text.
- **Callers (issue 672).** `slackMembers(repository, bot)` reads the
  workspace's people with the bot's own token (`users.list`, up to 10 pages
  of 200, `cut` when there are more), leaving out deleted members, bots,
  and Slackbot, so only the machine holding the bot's tokens can.
  `slackAddCallers(repository, bot, members)` writes member IDs into the
  `slack` block's `callers` (`withSlackCallers`, pure: after the listed
  ones at their indent; `callers: []` becomes a list, and a block without
  the key gets one; any other shape is refused, to be written by hand),
  through the same path as Connect Slack's finish: the file read under the
  listed digest, replaced by a temporary file, listed again by Timber, put
  back when Timber cannot read it, and its new digest approved only when the
  old one was. The file naming another app than the one held here is
  refused. Then the bots are listed again, so the socket takes the new
  callers from its next message.
- **The window's Slack states (issue 672).** Each read of a repository's
  bots also reads `slackState` for each bot with a `slack` block, when the
  Timber found reads them; a read superseded by a later one is dropped, and
  a bot whose read failed keeps its last state (`BotsView.slack`,
  `withSlackStates`). A socket drops or comes back by itself, and
  that comes as an event (issue 921): `onStateChanged` of the Slack bots
  fires when what `lost` answers for a bot of a repository changed (not for
  a socket given up and tried again with the same reason, and not at quit),
  the `slackStateChanged` message carries it (`onSlackStateChanged`), and
  the store reads the repository's states again. A read that failed, or an event
  sent before the window listened, is made good by the next event or the next
  read of the list. Connecting changes only by the person's hand. Reconnect
  lists the bots again, which tries a socket that gave up. Connect Slack's
  tokens live only in its dialog's own state, passed to the engine and gone
  with the dialog: never in the store, a toast, or a log.
- **The mock engine.** `src/mainview/engine/mock-slack.ts` acts out the same
  steps with the shared checks and messages, keeps no token text, and has
  controls for a saved configuration token (`setSlackConfigSaved`), a
  failing step (`failSlackStep`), the calls made (`slackCalls`), a lost
  socket (`setSlackLost`), a call to hand to `onSlackCall` listeners
  (`callSlackBot`, whose thread may then be replied in), the lines posted
  (`slackReplies`), failing replies (`failSlackReplies`), the workspace's
  people (`setSlackMembers`), and what a bot did (`emitSlackActivity`);
  `setSlackLost` also tells the `onSlackStateChanged` listeners. It
  keeps issue mode's items with the same thread rule as the main process.
  The sample's `slack-fixer` is held here, connected, from
  the start, and finishing Connect Slack writes the app and owner into the
  mock bot's `slack` block, as the main process does, so its digest changes
  and an approved bot stays approved.

## Opening a worktree in an editor

The app has no code editor of its own, only a file tab's small text editor
for quick fixes (see [the file viewer](#the-file-viewer)). "Open in editor"
starts the person's editor
on a worktree's folder, and nothing else in the app ever starts one: New and
Open always pass `--no-editor` to Timber (see
[creating and opening worktrees](#creating-and-opening-worktrees)).

- **The setting.** `editor` in the preferences: one command line and
  whether the editor runs in a terminal, or null when none is chosen. It is
  one entry of `PREFERENCE_PARTS` (`src/shared/preferences.ts`), with its
  reader, comparer, and writer in `src/shared/editor.ts`. In the settings
  file a value that is not a readable command falls back to "not set" and
  never costs the file; in a save it is refused. The Editor section of
  Settings offers None, VS Code (`code`), Zed (`zed`), Neovim (`nvim`, in a
  terminal), and Other command. A preset fills the command field, which can
  be edited freely. The section shows the exact command for an example
  folder with spaces. Save is disabled while the command cannot be read, and
  while Other is chosen with nothing typed: only None removes the editor. A
  known terminal editor (`nvim`, `vim`, `vi`, `hx`, `nano`, `micro`, `emacs
  -nw`) without "Runs in a terminal" gets a warning. A command that starts
  with `zed` gets a note that `zeditor` is tried too (see Starting).
- **Two editors, told apart (issue 339).** Settings, Editor sets the app's
  editor, which only Open in editor starts. Timber's own `editor`, in the
  Editor group of Settings, Machine and Repository and in the setup
  wizard, is what `timber new` and `timber open` start when run by hand;
  the app never starts it. Each place says which it is
  (`EDITOR_SECTION_TEXT` in `src/mainview/editor-format.ts`,
  `TIMBER_EDITOR_DESCRIPTION` in `src/mainview/timber-settings-format.ts`),
  and the executable's field is called Command in all three. In Settings,
  Editor links to Machine and Repository, and Timber's Editor group back
  to Editor: `SettingsLinks` (`src/mainview/components/settings/SettingsLinks.tsx`)
  asks the dialog, through `SettingsNavigationContext`, to show the other
  section in place, so nothing typed is lost, and the focus goes to that
  section's entry in the list. Outside Settings, as in the wizard, no link
  is drawn.
- **The command.** `splitCommandLine` (`src/shared/command-line.ts`) splits
  the setting without a shell: spaces, tabs, line breaks, and no-break
  spaces separate words, single or double quotes group them, a backslash is
  an ordinary character, nothing is expanded, and a quote that is never
  closed is an error. `editorCommand` (`src/shared/editor.ts`) adds the
  worktree's registered path as one last argument, or puts it where the
  command has `{path}`, taking every character of the path as it is
  (`$&` and the like included). The tooltip, the
  toast, and every failure show this command, worded by the same function
  the main process runs from.
- **The capability.** `openInEditor({ repository, worktree })` on the
  `Engine` contract. The request names only the worktree. The command comes
  from the saved setting in the main process (`src/bun/editor.ts`), never
  from the interface. Like Done, it acts only on a repository in the app's
  list and a full path that `timber ls --json` lists for it, from the kept
  listing when that lists it and otherwise read again (see "Opening a session
  or the editor from the kept listing"), and only when that folder is there.
  These checks come first, so no answer
  ever carries a command built from a path that was not listed. The request
  may also name a `file`, relative to the worktree as Git reports it, which
  a diff tab does. The editor then gets that file's full path in place
  of the folder (`editorTarget` in `src/shared/editor.ts`). A path that is
  absolute or steps out with `..` is refused, and so is a file that is not
  there.
- **Starting.** The executable is looked for on the PATH the app was started
  with (`Bun.which`), or taken as a full path. A relative path is refused.
  Zed is installed as `zeditor` by some Linux packages, Arch's among them, so
  a command that starts with the name `zed` is looked for under that name
  first and then as `zeditor` (`otherExecutableNames` in
  `src/shared/editor.ts`, passed to `findExecutable` in
  `src/bun/find-executable.ts`). The saved setting stays `zed`. The tooltip
  shows the command as set, and the toast or failure after a start shows the
  name that ran. A full path is never swapped for another name. Where
  another program named `zed` is on the PATH, such as the ZFS event daemon,
  it is found first: set `zeditor` or a full path as the command there.
  It is started with `Bun.spawn` as an executable plus arguments, in the
  worktree's folder, detached in a session of its own, with no standard input
  or output, and then let go (`unref`). So closing the app does not close the
  editor. The main process waits half a second to hear whether it stopped
  right away with an error, as a launcher that cannot find its editor does. A
  launcher that hands over and exits with 0 counts as opened. On Windows a
  `.cmd` or `.bat` file, which cmd.exe would read again, is refused: VS
  Code's `code` is one, and launching on Windows is not tested yet. An
  editor that runs in a terminal is not spawned here. The launcher builds the
  same command and hands it to the terminal sessions
  (`TerminalSessions.open` with its third argument, an editor launch, which
  only the main process passes), which find the executable the same way, with
  its other names, and start it in a pseudo terminal in the worktree as a new
  session of kind `editor`, named after the executable (`editorSessionName`:
  "nvim", or "nvim: feature-login" under branch naming), 80 by 24 until the
  pane resizes it. Each press starts another session. Quitting the editor
  leaves the person's shell in the same session, in the worktree, after a dim
  line such as "nvim exited with code 0. This is now a shell in ...", as an
  agent that ends does, but with no mark of how it ended (`endedAgent` is for
  agents only, and `endedSetup` for a worktree's setup). An editor session is not saved at quit or started again
  after a restart; the shell it became is saved as any shell.
- **Answers.** Opened (with the new session, for a terminal editor), not
  configured, not listed, not
  found, or failed (`OpenInEditorResult` in `src/shared/model.ts`). Not found
  names the command, every name that was looked for, and the PATH the app
  was started with. A PATH can hold dozens of folders, so the message names
  the first three and counts the rest (`src/shared/search-path.ts`), as it
  does for an agent that is not found. A change to PATH needs a restart, as
  for Timber.
- **In the window.** The control sits beside each worktree row, not inside
  it, because the row is itself a button. It shows when the row is pointed at,
  reached by keyboard, or selected, and the row then keeps room for it, so it
  never covers the branch markers. The workspace header has it too. The
  tooltip is the exact command. With no editor set it opens Settings at
  Editor. With a worktree whose folder is missing it is disabled with the
  reason, which the workspace header shows as one quiet line under its
  details (`OpenInEditorReason`). A started window editor is a toast. A
  terminal editor is a new session: the store adds it, shows it on the
  Workspace tab, and gives it the keyboard, with no toast. Any
  other answer is a note under the workspace header that names the command,
  until it is dismissed or the next open works (`editorProblem` in the store).
- **Trying it.** In `bun run dev:web` the mock engine acts it out and starts
  nothing. `timberMock.endEditorLaunches("not-found")` or `("fails")` chooses
  how it ends from then on, and `("opens")` goes back to the start.

## The Changes view

The side panel's Changes view shows what changed in the selected worktree,
as `git status` and `git diff` see it, compared with the worktree's base or
with its last commit, and opens each file's diff in a diff tab beside
Workspace and Pull request. Reading it is read-only. In Uncommitted, Stage
and Unstage write the index (see
[staging and unstaging](#staging-and-unstaging)), and Commit commits what is
staged (see [committing](#committing)), and Discard puts files back or
deletes untracked ones after asking (see [discarding](#discarding)).
Comparing against a backup is a later step.

- **The capabilities.** `readFileChanges({ repository, worktree, compare })`
  and `readFileDiff({ repository, worktree, compare, file })` on the
  `Engine` contract, where `compare` is "base" or "uncommitted".
  The types and pure parsers are in `src/shared/file-changes.ts`, and the
  main process side is `src/bun/file-changes.ts`. Both act only on a
  worktree Timber lists, in a repository in the app's list, whose folder is
  there (`findListedWorktree`), as "Open in editor" does.
- **The list, Uncommitted.** `git status --porcelain=v2 -z
  --untracked-files=all`. Each untracked file is listed on its own, not its
  folder, so it can show its content. A file with staged and unstaged
  changes is listed once in each group. Groups show conflicts first, then
  staged, then unstaged, then untracked: `parseStatus` puts untracked
  files in an area of their own, so a window never reads them as unstaged
  edits. With Base, the groups are
  conflicts, changed, and untracked (below). Kinds: modified, added, deleted, renamed, copied, type changed,
  untracked, and conflicted. At most 5,000 files are listed, with a note
  when there are more.
- **Comparing with the base.** The revision is the base Timber saved for
  the listed worktree (`Worktree.base`), read in the main process, never
  sent by the window, and only a canonical ref under `refs/` or a commit's
  full hash (`savedBaseRef` in `src/shared/file-changes.ts`). The main
  process resolves it and `HEAD` with `git rev-parse --verify --quiet
  --end-of-options <rev>^{commit}`, then finds the branch point with `git
  merge-base <base> <head>`. For a commit base the resolved hash must be the
  saved one, so a hash that names a tag, which Git would peel to its commit,
  is not used. A commit that HEAD descends from is its own branch point; a
  commit the branch left earlier, such as one no branch contains, gives the
  commit where their histories part. In a partial clone, resolving a saved
  commit that is not there can make Git fetch it from the promisor remote,
  as any read of a missing object does. The list is `git diff --name-status
  -z -M
  <branch point>`, which compares that commit with the files on disk, so
  committed, staged, and unstaged changes are one entry each and commits on
  the base after the branch point do not show. Since the index is not
  refreshed (see below), that list also names files whose times changed
  but whose content did not, so only the files that `git diff --numstat -z
  -M <branch point>` also names are kept; Git compares the content for
  those counts. Git does not compare a binary file's content for the
  counts: it names one that was only touched, as a build that copies
  vendored fonts does, without counts. So a modified binary file is kept
  only when the same `git status` lists it, or when `git diff --name-status
  -z --no-renames <branch point> HEAD`, tree to tree, does: a commit since
  the branch point changed it. That diff runs only when such a file is
  named, and when it fails, is cut short, or the status was, every binary
  file is kept. When the counts are cut short, every name is kept, which can
  list a file that was only touched, but never leaves out a real change.
  Comparing the content of every changed file costs more than the names
  alone, within the same 20 second limit; when the counts fail, every name
  is kept too. Conflicts and untracked
  files come from the same `git status` as Uncommitted: conflicts replace
  the base diff's entry for that path, and untracked files are a group of
  their own, so a file removed from Git but still on disk is listed as
  deleted and as untracked. Every answer says which comparison its files
  come from (`compared`) and whether the base can be used, with its name
  and branch point, or the reason it cannot: no saved base, metadata Timber
  cannot use, a ref or commit Git does not have, a hash that is not a
  commit, no commit yet, or no shared history.
  A base that cannot be used is never a failure: the answer is the
  uncommitted list. The branch point is worked out again for every list
  and diff.
- **A diff.** A change since the base is `git diff -M <branch point> --
  <path>`. Staged changes are `git diff --cached -- <path>`, unstaged
  ones `git diff -- <path>`, both paths for a rename or a copy, and an
  untracked file is `git diff --no-index -- /dev/null <path>`, so every line
  is an addition. A conflicted file is Git's combined diff. The request names
  the file by group and path. The main process reads that file's status
  again and builds the command from what Git says now, so a path from the
  interface never reaches Git unchecked; one that is absolute or steps out
  with `..` is refused first. A file that is no longer changed there says so.
- **Read-only for real.** Every query runs with `GIT_OPTIONAL_LOCKS=0`,
  without which `git status` rewrites the index to refresh file times.
  `git diff` rewrites it even with that, so every diff of tracked files also
  runs with `-c diff.autoRefreshIndex=false`. A test with stale file times
  shows that comparing with the base and the diffs leave the index bytes
  unchanged, and fails without that option. Paths are literal (`--literal-pathspecs`),
  so a file named `*` means that file. Diffs run with `--no-color
  --no-ext-diff --no-textconv`, so the person's diff configuration cannot
  start a program or change the text, and with `LC_ALL=C`, so Git's "Binary
  files ... differ" is in English for the parser.
- **Line counts.** Each `FileChange` has `added` and `removed`, as `git
  diff --numstat -z -M` counts them with the diff's own options
  (`uncommittedContentArguments`): `--cached` for the staged group, plain
  for the unstaged one, and, comparing with the base, the numstat that
  already checks the names. A rename's counts are under where it went
  (`parseNumstat`). An untracked file is read from disk and counted as Git
  counts a new file (`countAddedLines`), up to 16 MiB each and 64 MiB in
  all for one list, a link as the one
  line of its target, never followed; a NUL in its first 8,000 bytes, as
  Git checks, makes it binary. A binary file, a conflict, and a numstat
  that failed or was cut short give null counts, never a failed list.
  Only the files that are listed (at most 5,000) are counted and looked at
  on disk.
  Tests on real repositories check that every listed file's counts are
  its diff's added and removed lines and that reading them changes no
  file, ref, or index byte.
- **Versions.** Each `FileChange` also has a `version`, never shown: a hash
  of what its diff is made from, so the window can tell that a file marked
  Viewed changed again even when its counts did not. `parseStatus` starts it
  with the modes and objects `git status` reports (the last commit's and
  the index's for a staged change, the index's for an unstaged one, the
  stages' for a conflict), and the main process adds the branch point for
  the base and, for every diff that reads the file on disk, its size and
  modification time from `lstat`, as the stamp of the periodic check does.
  Touching a file without changing it gives a new version, which only
  clears a Viewed mark.
- **Large and binary.** Git's output is read up to 512 KiB, and Git is
  stopped beyond that. A diff of more than 5,000 lines is not drawn. Either
  way, and for a binary file, a notice shows instead, with the Git command
  to run in a terminal. Git is stopped after 20 seconds.
- **Colors and changed words.** `src/mainview/diff-highlight.ts` colors a
  diff as a file tab's editor colors the file: `pickLanguage` picks the
  language from the file's name, its parser loads once on demand, and
  Lezer's `highlightTree` gives each token its class from
  `codeHighlightStyle`, with no editor. Each hunk's old side (context and
  removed lines) and new side (context and added lines) is parsed as one
  piece of code, and context lines take the new side's colors. Git's notes
  get none. A kind of file the editor does not know, or a diff whose
  highest line number or text is over the editor's limits, stays plain.
  The highlight style's classes are mounted on the page with the diff, so
  a diff colors before any editor opened; a theme change recolors it with
  no script, as in the editor. Known limit: a hunk that starts inside a
  multi-line comment or string is parsed from its first line, so it may be
  colored wrongly. A template language, which reads a file as a page
  with code in it, gives a `hunkCode` hook: whether a side of a hunk is the
  code itself, and the language that reads it as code. For PHP, a side
  whose first tag is `?>`, or that has no tag and does not start with an
  HTML tag, is parsed with PHP's `Program` top rule, as code from its first
  character with HTML after `?>`; one whose first tag is `<?php` or `<?=`,
  or that starts with an HTML tag, is parsed as the file is. Most hunks of
  a PHP file, such as the inside of a method, have no `<?php`, and were
  read as one HTML text before. Known limit: a hunk of a class's body with
  no method around it is read as top-level code, so a typed property such
  as `private string $name;` misses some colors. `src/mainview/diff-words.ts` pairs each run of removed
  lines with the run of added lines right after it, line by line, skipping
  Git's notes, and marks the stretch between their shared start and end,
  widened to whole words. A pair that shares fewer than 4 characters, or
  under 30% of the shorter line, not counting indentation, is a rewrite
  and gets no mark. A marked word is drawn in the interface's text color on
  its tint, since some themes' code colors are too faint there (Catppuccin
  Mocha's comment grey is about 1.1:1 on it), and the contrast check
  measures the text color on the tint. `DiffText` in `src/mainview/components/DiffText.tsx`
  draws a line's pieces (`lineSegments`), memoized, so a refresh colors at
  once without flashing plain.
- **Compare with.** A switch above the list, Base or Uncommitted. The view
  in the store keeps the comparison its files came from, and the header
  shows `origin/main @ a1b2c3d` or "Last commit". A commit base shows as
  `a1b2c3d` when it is the branch point itself, and as `a1b2c3d @ 9f8e7d6`
  when the branch left its history at an earlier commit. Base is disabled,
  with
  the reason under the switch, when the latest answer says the base cannot
  be used. Switching clears the list and reads it again, so no file of one
  comparison shows under the other's header. A worktree compares with its
  base unless the person chose Uncommitted there; that choice is in the
  saved layout as `uncommittedChanges`, the worktree identities set to
  Uncommitted. An identity stays there after its worktree is removed,
  which costs one short string.
- **Setting the base.** Beside the switch, "Set base…" when the worktree
  has no saved base (or metadata Timber cannot use) and "Change base…" when
  it has one opens the Set base dialog (see [below](#setting-the-base)).
  After Timber saves a base, the worktree compares with it, as if the person
  had chosen Base, and the list is read again, so the header shows the new
  `name @ hash`. Review notes taken under the old base stay, and are marked
  outdated when their lines are no longer in the diff.
- **In the window.** `src/mainview/components/ChangesList.tsx` draws the
  view in the side panel's shell (issue 757): Refresh and the ⋯ menu
  (`PanelMenu` in `SidePanelStates.tsx`) in the header, Compare with and
  "Filter files" in the toolbar, the commit box in the shell's pinned part
  under the toolbar (issue 908), the base, the counts with the total
  lines, and the file list in the body, and the Review section (see
  [review notes](#review-notes)) in the footer. Each file shows its name, its folder, a
  check when it is marked Viewed, its `+n -m`, and Git's letter (M, A, D,
  R, C, T, U, and ! for a conflict). The filter is `changeFilters` in the
  store, by worktree, and `filterFiles` in `src/mainview/changes-format.ts`
  matches paths ignoring case. The arrows, Home, and End move the keyboard through the list
  without opening anything; a click or Enter opens the file's diff
  (`selectChangedFile`). Its words and Ctrl+Shift+G are in
  `src/mainview/changes-panel-format.ts`, and the rest of the side panel is
  shared with the chops and the files (see
  [the file explorer](#the-file-explorer), "One side panel, five views").
- **Diff tabs.** `diffs` in the store holds the open diff tabs, by tab id:
  the worktree, the file, and whether it is a preview (`DiffTab` in the
  store's state). A kept one is saved with the pane layout by its file,
  a preview never (issue 909; see [File and diff tabs](#file-and-diff-tabs)).
  `changes.selected` is the file of one diff tab of the selected worktree:
  the one whose file is read already, else the shown one, else one shown
  in a pane (`readDiffTab`), and only its diff is read; nothing is read for
  a file no tab shows. Another diff tab in sight says so and offers "Show
  this diff". A read whose list no longer has a tab's file closes the tab,
  a moved file's tab follows it, and two tabs on one file become one
  (`diffTabsAfterRead` in `src/mainview/store/changes-read.ts`); a switch
  of "Compare with" closes them all. When the worktree leaves the list,
  `settleTabs` in `src/mainview/file-view-format.ts` closes them.
  `src/mainview/components/DiffTab.tsx` draws the tab, with the Review
  button while there are notes and the Changes view is not on screen, and
  `src/mainview/components/DiffView.tsx` the diff: old and new line numbers,
  Git's own header lines, such as `rename from`, notes on lines, ranges,
  and outdated notes. "Open in editor" opens the file, and is not offered
  for a deleted one. Each line is drawn in two parts, `lineTone` for its
  background and `LineContent` for its text, in either layout.
- **Previous, next, and Viewed.** `stepChangedFile` opens the file before
  or after the shown diff tab's, in that same tab, among the files the list shows through its
  filter, going round (`steppedFile`); the title line's buttons and
  Alt+Up and Alt+Down (`takesFileStepKey`, not from a field that edits
  text) call it. `viewed` in the store keeps, by worktree, each file marked
  Viewed by its comparison and file (`viewedKey`) with the version it had;
  `fileViewed` is true only while the listed version is the same, and a
  read of the list drops the marks whose file left it or has a new version.
  Kept in the window only.
- **Unchanged lines.** `src/mainview/diff-unchanged.ts` works out, from
  Git's hunk lines, the unchanged lines before each hunk and those after
  the last one, to the end of the file (`trailingGap`), and fills them
  from the file on disk, since unchanged lines are the same on both sides.
  That holds only where the file on disk is the diff's new side
  (`unchangedReadable`): not for a deletion, a conflict, a type change, an
  untracked file, or a staged change whose file also has unstaged edits.
  For those, the store reads the file with `readWorktreeFile` beside the
  diff and keeps its lines in `changes.unchanged` only when every new-side
  line of the diff is there at its number (`linesMatchDiff`), so a file
  that changed between the two reads fills nothing until the next read.
  `shownSections` gives the diff a slot before each hunk, empty or not, and
  one after the last at the end of the section, so
  opening a gap never moves the index of a hunk or a line, and a note being
  written keeps its place. A note can be on an unchanged line: outdated
  notes are judged against the diff with every gap filled
  (`fillUnchanged`), a read that could not check the file judges none, and
  a gap that holds a noted line shows by itself, so its reference can mark
  it. Send review and Copy review read each noted file again the same way
  (`checkNotes` in src/mainview/store/changes-view.ts), so a note on an unchanged line is not
  sent as outdated.
- **Unified and Split.** The Unified | Split switch (`DiffLayoutSwitch`),
  in the diff tab's own header, sets `diffLayout` in the saved layout (`chooseDiffLayout`), so the
  choice is one for every worktree and kept after a restart; Unified until
  one is made. Split puts old lines on the left with their old numbers and
  new lines on the right with their new numbers. `splitRows` in
  `src/shared/diff-split.ts` pairs them: a kept line on both sides, and in
  each run of removed lines and the added lines after it, the first removed
  beside the first added and so on, with an empty, hatched cell where one
  side has no more lines. Git's "No newline at end of file" stays on the
  side of the line it follows. `changedWords` pairs lines by the same rule
  (`hunkParts`), so a marked word is always beside the line it changed in.
  A long line wraps inside its cell, so the row stays paired. `shownLayout`
  draws Unified instead, and a line under the title says why, while the tab
  is narrower than `MIN_SPLIT_WIDTH` (600 pixels, measured as it resizes)
  and for a conflict's combined diff; the choice stays Split. For a narrow
  tab the line offers "Hide side panel" (`toggleSidePanel`) and "Show
  Split anyway", kept in `DiffView` while it shows and never saved, which
  draws Split `cramped`: each hunk keeps `MIN_SPLIT_WIDTH` as its least
  width and the diff scrolls sideways.
- **Searching the diff.** The search (Ctrl+F, issue 762) is the diff's
  own, since the diff is drawn as React rows, not by CodeMirror; its bar
  reuses the editor's words (`describeMatches`, `findFieldKey`) and styles.
  The matching is pure, in `src/mainview/diff-search.ts`: `lineMatches`
  finds the text as typed, without overlapping, through an escaped
  pattern so the places are in the line's own text; `diffMatches` walks
  the sections as drawn (`shownSections`), each line in Unified and row by
  row, left then right, in Split (`splitRows`), up to `MAX_MATCHES`, so a
  gap not opened, which has no lines there, is not searched.
  `diffFindKey` decides what Ctrl+F does, as `takesFileStepKey` does for
  Alt+Up and Alt+Down. The find session (see GLOSSARY.md), the text, Match
  case, the match stepped to, and where the keyboard goes back to, changes
  only through `reduceFind`'s named events: `typed`, `caseChanged`, `step`,
  `opened`, `closed`, and three for the diff shown. `shownEvent` tells them
  apart: another file is `fileChanged` and another comparison
  `comparisonChanged`, both of which leave no match stepped to, while other
  sections of the same diff, read again or with unchanged lines opened or
  listed, are `contentReread`, which keeps the match stepped to by its
  place; `currentMatch` finds that place in the matches, or the first one
  after it, which holds because opening a gap never moves the index of a
  hunk or a line. Stepping wraps. The helpers behind the events are inside
  the module, so its tests go through the reducer. `useDiffFind` in
  `src/mainview/components/DiffFind.tsx` holds the session in
  `useReducer`, kept in `DiffView` while it shows, and tells it what
  `shownEvent` finds while drawing, so no frame shows another diff with the
  old match; that needs the sections to keep their identity while nothing
  changes, as `useShownSections` memoizes them. The bar is in the same
  file. `lineSegments` cuts a line at its matches too, and `DiffText`
  draws one `<mark>` around each match's colored pieces; each line gets
  only its own matches, and where the match stepped to starts, so a step
  draws again only the lines it leaves and reaches. Escape in the bar is
  stopped there, so the side panel stays, and the drag's Escape listener
  leaves keys from the bar alone.
- **Refreshing.** `ChangesReader` reads the list while the Changes view
  shows or a diff tab of the selected worktree does, as the shown tab or in
  any pane (`changesWanted` in `src/mainview/changes-panel-format.ts`,
  from `onScreen`), and again whenever the
  worktree's status on screen is read again, which is whenever its
  repository reloads: the sidebar's Refresh, the view's own Refresh, or a
  reported change. It always asks with `{ follows: true }`. The open file's
  diff is read again with it. The view is in the store (`changes`), and the
  latest read wins. A read whose list is the same as the one on screen keeps
  that very list and, with everything else the same, leaves `changes`
  alone, so rows, the keyboard, and scroll are not drawn again.
- **Showing a refresh.** `changesBusy` in the store's state says whether a
  worktree's changes are being read again: its `read-changes`, its repository's
  `reload-repository`, or `reload-all`. A switch of "Compare with" is a
  `read-changes` too. The panel holds that for `REFRESH_HOLD_MS` (300 ms)
  after it ends, so the reload and the read that its effect starts next are
  one refresh, with one spinner. `nextRefreshSpan` (pure, in
  `changes-format.ts`) remembers whether that refresh began over a list on
  screen; only then is the list dimmed and the hidden polite status set to
  "Refreshing…", so a first read or a new comparison is never announced
  as a refresh. The counts keep their own status, unchanged.
- **Background reads draw nothing.** The file watch's reload calls
  `reloadMerged`, the merged reload without an operation, where the person's
  own reloads (`reloadOne`) track `reload-repository`. Reloads still merge in
  one place, so they stay in order. A reload that runs while a
  `reload-repository` or `reload-all` is tracked marks its repository
  (`askedFor` in `changes-view.ts`), and the next read of its changes takes
  the mark. A read asked with `follows` is not tracked (`readsQuietly` in
  `state.ts`) only when its repository has no mark, the view already lists this worktree, and it
  shows the comparison chosen. So Refresh, a switch of "Compare with", the
  first read, and the reads after a stage, unstage, commit, or discard still
  show a spinner, and the watch's own reads do not. A background read that
  fails still shows its problem. In `bun run dev:web`,
  `timberMock.announceChangesEvery("/work/timber", 1000, true)` acts out an
  agent that writes a file every second (`null` stops it).
- **Trying it.** In `bun run dev:web` the billing worktree feat/tax-rules
  shows every kind of change, and with Base two files committed on the
  branch. The pretend branch point is always `a1b2c3d`. `timberMock.failFileChanges("Git is busy")`
  makes reads fail (`null` to undo), and `timberMock.setFileChanges(path,
  files)` sets what a worktree lists.

### The Changes view module

`src/mainview/store/changes-view.ts` owns the Changes view's reads and
writes, and the order between them, and is the only writer of `changes`.
Its interface is `read(repository, worktree, { follows })`, `readAfresh`
(another comparison or a new base), `selectFile` (a file and its diff, or
none), `checkNotes` (a noted file's diff read again for Send review),
`askedFor`, `writeIndex`, `discardFiles`, `commitStaged`, and
`takeKeyboard`. A read also writes what follows from the list it got: the
worktree's diff tabs, its viewed marks, and its notes marked outdated. The
store composes it (`createChangesView`), keeps `readChanges` and the
writes as one-line calls into it, and keeps the choice of diff tab and
pane (`selectChangedFile`, `closeDiff`, `readSeenDiff`);
`ChangesList.tsx` only draws.

- **The latest read wins.** Each read of the list and of a diff takes a
  ticket of a latest read (`src/mainview/store/latest-read.ts`); an answer
  that comes after a newer read started, or once the view shows another
  worktree, is dropped.
- **A write settles at the first read of the list that began after it
  ended**, whichever asked for it: the write's own, the watcher's, or a
  Refresh. That read's `settle` gives the paths the write moved, so a diff
  tab on a staged file moves to its new entry, and counts the write in
  `changes.settledWrites`. A read that started earlier, or that failed,
  settles nothing, and the next one does.
- **The keyboard follows the file.** When a stage, unstage, or discard
  settles, the module works out where the keyboard goes, through the
  worktree's filter, and the list takes it once (`takeKeyboard`) when no
  dialog is open. Another worktree showing, or the list showing again
  later, drops it. A commit moves no file, so the keyboard stays.
- **One command value.** `shownIndexCommand` and `shownDiscardPlan` give
  the command for a button's tooltip, the Discard dialog, and the request;
  `indexWritePlan` and `discardFilesPlan` check the files are listed in a
  group that takes the action, and the request sends only their command.
- **One write-then-read path.** Stage, unstage, discard, and commit run the
  engine call, then mark what moved for the next read and read the list
  again. A commit reads the list only while its worktree shows, and the
  repository with it.
- **Tests.** `tests/changes-view.test.ts` drives it with a fake engine,
  whose `readFileChanges`, `readFileDiff`, and writes answer when a test
  lets them, and plain state, with no store or component: older answers
  of the list and of a diff, reads that start during a write, the write's
  own read replaced by the watcher's, failed reads, quiet reads, the
  filter, worktree switches, and the command sent against the one shown.
  `tests/stage-files.test.tsx` checks every rendered Stage, Unstage, and
  Mark resolved button sends the command its tooltip shows.

### Setting the base

The Set base dialog (`src/mainview/components/SetBaseDialog.tsx`) runs
`timber base --set <ref> --result-file` and reads the record, so it says
how the command really ended: set, refused, or failed. Timber checks the
base and saves it in the worktree's private Git metadata; it never touches
the branch, the index, or files, and never fetches. Nothing in the app
checks a ref.

- **Entry.** The control beside "Compare with" in the Changes view, for the
  shown worktree. The view shows nothing to compare when the worktree's
  folder is missing, so the control is not offered then.
- **The field.** A `BranchField` over `listBranches`, each branch given in
  the form Timber takes and shown by its name (`rebaseBases`, see the
  Rebase dialog's Onto below), starting as the saved base (`initialOnto`).
  The spaces around the text are left off (`baseArgument`), and nothing
  typed cannot be submitted. Metadata Timber
  cannot use shows Timber's reason as a warning: Timber replaces stale
  metadata and refuses malformed or unreadable metadata, which is Timber's
  call, not the app's. A remote base is checked against the remote without
  fetching, so it needs the network, and Changes can use it only once it
  has been fetched.
- **One source for the command.** `setBaseResultArguments` in
  `src/shared/timber-base.ts` builds `base --set <ref> --result-file <path>
  -- <registered path>`. The footer words it from that function, with
  `<base>` while nothing is typed, and the main process runs the same one.
- **Running and checks.** `setWorktreeBase` on the `Engine` contract.
  `WorktreeCommands.setBase` in `src/bun/worktree-commands.ts` runs in the
  repository's turn, after the same checks as a rebase (a complete request,
  a listed repository, a worktree Timber lists right now with its folder
  there, and a ready Timber), each refusal saying nothing was run.
- **Reading the record.** `readSetBaseResult` checks the `baseChange`
  object strictly: action `set`, a known result that goes with Timber's
  outcome, `previous` and `current` in the shape of a listed base, and on
  `set` a `current` that is assigned. A record that names another worktree,
  or anything else, is a failure that says what the command did is unknown.
  On `set`, `current` is a ref or, for a full commit hash, a commit base,
  which the toast names by its short hash.
- **Outcomes.** A saved base closes the dialog with a toast that names it. A
  refusal stays in the dialog with Timber's reason, keeps what was typed,
  and says nothing changed. A failure stays with Timber's reason and says
  the branch and files were not touched and the list was read again. The
  store's `setWorktreeBase` reads the repository again after every outcome,
  so the workspace header and the row's tooltip show the saved base; after
  a set it also moves the worktree's Changes view to Base and reads its list
  again. So does an answer that was lost or unreadable when the list read
  again shows a new base, since Timber may have saved it. `presentSetBase`
  in `src/mainview/base-change-format.ts` maps each answer, and is tested
  without a window.
- **In the browser.** The mock engine writes the record Timber would
  (`src/mainview/engine/mock-base.ts`), read by the same code. There is no
  ending to choose: a listed branch is saved (a plain name as the one remote
  branch of that name), a full hash as a commit base, and a branch the
  pretend repository does not have, the worktree's own branch, and
  malformed metadata are refused, as Timber does.
- **Tests.** `tests/fixtures/timber-base` holds records from Timber 0.1.4
  (set from none, set over another base, set over stale metadata, set to a
  commit, three refusals, and a remote that could not be reached), mapped by
  `tests/timber-base-parse.test.ts`. With the installed Timber,
  `tests/worktree-set-base.test.ts` saves and changes a base, saves a
  commit base, replaces
  stale metadata, and checks that a refusal leaves the files, the refs, and
  the saved base unchanged. `tests/set-base.test.tsx` covers the control,
  the dialog, the mock, and the store.


### Staging and unstaging

In Uncommitted, each file of Merge conflicts, Unstaged, and Untracked can
be staged, and each file of Staged unstaged, one at a time or a group at a
time. Base is review only and offers neither.

- **The capabilities.** `stageFiles` and `unstageFiles` on the `Engine`
  contract, both `{ repository, worktree, files, shown }`, answering
  `written`, `refused`, or `failed` (`IndexWriteResult` in
  `src/shared/index-writes.ts`). `files` names each file by group and path,
  as the list showed it. `shown` is the argument array the window showed.
- **The commands.** `indexCommand` in `src/shared/index-writes.ts`, which
  both sides call, so the tooltip is the command that runs:
  - Stage: `git add -- <paths>`. For a conflicted file this is what marks it
    resolved, so its button says "Mark resolved".
  - Unstage: `git restore --staged -- <paths>`, with a rename's old path too,
    so its deletion is unstaged with it. Before the first commit `git
    restore` fails ("could not resolve 'HEAD'"), so it is `git rm --cached
    -f -- <paths>`, which leaves the file on disk, untracked. Plain `git rm
    --cached` refuses a file edited again after it was staged; `-f` only
    lifts that check, so it loses no more than `git restore --staged` does:
    the staged version, never the file on disk. Each read of the list says
    whether the worktree has a commit (`hasCommit`), so the window shows the
    right one.
  - More than 8,000 characters of paths go on standard input instead
    (`--pathspec-from-file=- --pathspec-file-nul`), as a Windows command
    line holds only about 32,000; the tooltip then says how many paths.
- **Paths from Git, never the window.** `src/bun/file-changes.ts` reads
  `git status` and HEAD again, and `planIndexWrite` in
  `src/shared/change-writes.ts` finds each named file there, in a group
  that takes the action, or refuses the whole request with nothing run. A
  rename's old path is checked as its new one is. The paths of the command
  are the status's, and `git rm --cached -f` unstages before the first
  commit. The mock engine decides with the same function, from its pretend
  list and whether its pretend worktree has a commit (`setNoCommit`).
  When the command is not word for word the one shown, as when the first
  commit was made since, nothing runs and the answer says so.
- **One helper for the app's own Git writes.** `createGitWrites` in
  `src/bun/git-writes.ts`, which the commit and the discard use too (see
  [committing](#committing) and [discarding](#discarding)):
  in the repository's turn (`RepositoryTurns`, shared with Timber's
  commands and Pull), it checks the worktree is listed
  (`findListedWorktree`, read again), asks the action's `plan` for the
  command, compares it with the one shown, runs Git once in the worktree as
  an executable plus arguments with `GIT_LITERAL_PATHSPECS=1` and `LC_ALL=C`,
  answers with the command as shown and, when Git fails, Git's own message,
  and then tells the refresh policy (`heard`), so the sidebar reads the
  repository again. One run means a failure, such as `index.lock` held by an
  agent's Git, changes nothing. A stage or unstage runs as `runAs: "index"`,
  the default.
- **In the window.** `writeIndex` in the Changes view module (see
  [the module](#the-changes-view-module)) builds the command from the list
  on screen, runs it, keeps a refusal or Git's failure in
  `changes.writeProblem` until a write works (an alert under the counts,
  "Could not stage" or "Could not unstage", with the command and Git's
  message), and reads the list again at once. A diff tab whose file moved
  stays open on its new entry. `FileList` in
  `src/mainview/components/ChangesList.tsx` draws each row's button, over
  the end of the row on hover and keyboard focus, each group's button, and
  takes Space on a file; afterwards the module names the file the keyboard
  goes to: its first entry with the same path as the list shows it, else
  the file now where it was in the list. A group's button acts on the files
  it shows, through the filter.
- **The mock engine.** `answerMockIndexWrite` and `writeMockIndex` in
  `src/mainview/engine/mock-file-changes.ts` check and move the pretend
  files as Git would. `timberMock.failIndexWrites(message)` makes every
  write fail with that message, and `timberMock.indexWrites()` lists the
  commands that ran.
- **Tests.** `tests/index-writes.test.ts` runs every case on real temporary
  repositories, in a linked worktree, and checks that the files on disk
  (bytes, modes, and times), the refs, HEAD, and the stash are as they were:
  an edit, a deletion, and a new file staged at once; a `*` in a name taken
  literally; 400 paths through standard input; a staged rename and a file
  edited after staging unstaged; a content conflict and a modify/delete
  conflict marked resolved, `MERGE_HEAD` kept; unstaging before the first
  commit; a held `index.lock`, with the index bytes unchanged; and every
  refusal, with the index bytes unchanged and nothing run.

### Discarding

In Uncommitted, each file of Unstaged, Staged, and Untracked has Discard,
and each of those groups Discard all. Merge conflicts has none: finish or
abort the merge in a terminal. Nor does a staged file before the first
commit, as there is no HEAD to put it back to (unstage it, then discard it
as untracked), or a folder entry such as an untracked nested repository
(`nested/`). Base is review only.

- **The capability.** `discardFiles({ repository, worktree, files, shown })`
  on the `Engine` contract, as `stageFiles` (`DiscardRequest` in
  `src/shared/discard-files.ts`), answering `written`, `refused`, or
  `failed`. All the files are of one group, so one command runs.
- **The commands.** `discardCommand` in `src/shared/discard-files.ts`, which
  the window and the main process both call:
  - Unstaged: `git restore --worktree -- <paths>`, which puts each file back
    as it is staged, or as HEAD has it when nothing of it is.
  - Staged: `git restore --staged --worktree --source=HEAD -- <paths>`, with
    a rename's old path, which puts each file back as HEAD has it in the
    index and on disk, and deletes one HEAD does not have. A file staged and
    then edited loses its unstaged edits too; the dialog names it.
  - Untracked: `git clean -f -- <paths>`. Without `-d` it never removes a
    folder, even one it emptied, and without `-x` never an ignored file.
  - The restores take more than 8,000 characters of paths on standard
    input, as staging does. `git clean` cannot, so more than 30,000
    characters of untracked paths are refused (`TOO_MANY_TO_DELETE`), and
    the tooltip and the dialog say to filter the list to fewer.
- **Paths from Git, never the window.** `src/bun/file-changes.ts` reads
  `git status` and HEAD again, and `planDiscard` in
  `src/shared/change-writes.ts` finds each named file there in a group that
  can be discarded, refuses a folder entry, and builds the command from
  what Git lists. The mock engine decides with the same function. Then `createGitWrites`
  runs it, as for staging: in the repository's turn, in a listed worktree,
  only when it is word for word the command shown, once, with
  `GIT_LITERAL_PATHSPECS=1`.
- **Nothing that is not listed is cleared away.** `git restore` removes what
  stands where it writes a file. So for each file that is put back where the
  worktree has none (`filesPutBack`: listed as deleted or with another type, and a
  staged rename's old path), `src/bun/put-back.ts` looks with `lstat`, from the
  worktree down and never through a link. A folder there, or a file or a link in
  the place of the file or of one of its folders, refuses the discard and is named.
  Only what the list names as lost may go: the file with another type, such as a
  link, or a renamed file that this discard names too.
- **In the window.** Discard, Discard all, and Delete on a file open the
  Discard dialog (`DiscardFilesDialog` in
  `src/mainview/components/DiscardFilesDialog.tsx`), an `OperationDialog`
  marked destructive, so the keyboard starts on Cancel and Escape closes it
  without running anything. It lists the files and the command, says it
  cannot be undone, names a staged file whose unstaged changes go too, and
  names a file open in a file tab when it has unsaved edits. It runs
  only for the files as listed when it opened. `discardFiles` in the store
  runs it through the Changes view module's write-then-read path (see
  [the module](#the-changes-view-module)), drops the open file's draft when the discard named it and reads
  it again, so the editor shows the file as it is on disk, and reads the
  list again. A failure stays in the dialog with Git's message. The words
  are in `src/mainview/discard-format.ts`.
- **The mock engine.** `answerMockDiscard` in
  `src/mainview/engine/mock-file-changes.ts`; `failIndexWrites` and
  `indexWrites` cover discards too.
- **Tests.** `tests/discard-files.test.ts` runs each group on real temporary
  repositories, in a linked worktree, and checks that every other file
  (bytes, modes, and times), every folder, the other index entries, the
  refs, HEAD, and the stash are as they were: an unstaged edit and deletion
  back to their staged and committed versions; a staged rename, a file
  staged and edited, and a staged new file back to HEAD; two untracked
  files deleted with their emptied folder, a sibling, an ignored file, and
  a nested repository kept; a `*` taken literally; 300 paths through
  standard input; a held `index.lock`; and every refusal (a conflict, a
  file not listed, the wrong group, mixed groups, a staged file before the
  first commit, a path outside, a command not shown) running nothing.
  `tests/discard-files-view.test.tsx` covers the buttons, the dialog, the
  store, the open file, and the mock, and `tests/discard-files-browser.test.ts`
  the dialog's focus, Escape, Delete, and where the keyboard goes after.

### Committing

In Uncommitted, the top of the Changes view, above the files, has a commit
message box and Commit. Base has Commit… in its place, which switches to
Uncommitted with the box focused.

- **Its size.** `useFittedMessageBox` (`src/mainview/components/fitted-message-box.ts`)
  sets the box's height to its text's after every change of the message
  and when the box gets wider or narrower, and `max-height: 40vh` in
  `CommitBox.css` stops it. A grip drag is told apart by the inline
  height: the browser writes its own there, and a ResizeObserver takes any
  other than the last fitted one as the person's. That height is kept in
  `WorktreeChanges` (`useHandHeight`, through `useCommitFocus`), so it
  holds across Base and Uncommitted, and is let go when the message is
  emptied, even while Base shows, as when a commit ends there.

- **The capability.** `commitStaged` on the `Engine` contract,
  `{ repository, worktree, message, shown }`, answering `committed` with
  the commit's full and short hash, `refused`, or `failed` (`CommitResult`
  in `src/shared/commit-staged.ts`).
- **The command.** `git commit -F -`, with the message on standard input
  (`COMMIT_ARGUMENTS`), so no editor opens and the command is the same for
  every message: the tooltip and the note while it runs show it word for
  word, and the main process refuses any other `shown`, such as one with
  `--amend` or `--no-verify`. A message file would do the same, but its
  path cannot be shown before it is made. With `-F`, Git keeps the message
  as typed but for its blank lines at the ends (`--cleanup=whitespace`), so
  a line starting with `#` stays. No path and no `-a`: only the index is
  committed, and the files on disk, staged again or not, stay as they are.
- **When it may not run.** `commitBlocker` in `src/shared/commit-staged.ts`,
  which both sides call, gives the reason, in this order: a merge, rebase,
  cherry-pick, or revert in progress ("Finish it in the terminal"); a
  detached HEAD, where there is no branch to commit on; nothing staged; an
  empty message (only spaces and line ends). The window disables Commit and
  shows the reason beside it. Each read of the list says the operation and
  whether HEAD is detached (`operation` and `detached`): the operation from
  which of `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `rebase-merge`,
  and `rebase-apply` are there, located with `git rev-parse --git-path`, as
  a linked worktree keeps its own. When more files changed than are listed
  and none listed is staged, Commit is offered, and the main process says
  whether anything is.
- **Read again before it runs.** `planCommit` in `src/bun/file-changes.ts`
  asks Git again, in the repository's turn: the operation, `git
  symbolic-ref -q HEAD`, `git diff --cached --quiet` (exit 1 when
  something is staged, before the first commit too), and HEAD's commit.
  Any reason refuses, with nothing run.
- **Hooks as in a terminal.** The commit runs with `runAs: "terminal"` in
  the write helper: the app's own environment, without the
  `GIT_LITERAL_PATHSPECS=1`, `GIT_OPTIONAL_LOCKS=0`, and `LC_ALL=C` the
  other queries and writes use, since hooks inherit them and a hook's own
  pathspecs such as `'*.ts'` must keep their globs. Hooks and signing run,
  as without `--no-verify`. Both streams are read to the end, so a hook
  that prints a lot never meets a closed pipe, and the last 64 KiB of each
  is kept, as the end of a hook's output says what failed. Git may run for
  ten minutes (`COMMIT_MILLISECONDS`), as a hook may run a test suite; the
  desktop bridge waits fifteen. After that Git is stopped; a process the
  hook started may outlive it, and reading ends at the same time. A commit holds the repository's turn while
  it runs, so a stage, a pull, or a Timber command waits for it; reading
  the list does not.
- **Whether it committed.** `settleCommit` reads HEAD again in the same
  turn: a commit was made when it moved, whatever Git's exit code, since a
  `post-commit` hook's failure or a stop can come after it. Then `git
  rev-parse --short` gives the hash shown. When HEAD did not move, the
  answer is `failed` with what Git and the hooks printed, standard output
  then standard error.
- **In the window.** The message is kept per worktree in
  `commitMessages`, in the window only, while it is open, until a commit
  is made. The commit's state is kept per worktree too, in `commitRuns`,
  not in `changes`, which is rebuilt when another worktree shows: a commit
  whose hooks run for minutes keeps its box read-only and its Commit and
  write buttons waiting (`writesWait`) when the person switches away and
  back, and its outcome shows on return. `commitStaged` in the store sends
  the message through the same path, and then reads the list, when that worktree still shows,
  and the repository again at once, so the row's ahead count moves. Made: the message clears and the
  box says "Committed a1b2c3d", with the row's Push when the row offers one
  (`describeSyncControls`), which opens the same Push dialog, showing
  `timber publish` before it runs. Not made: an alert, "Could not commit",
  shows the command and the output, scrolled when long, and the message
  stays. Ctrl+Enter or Cmd+Enter in the box commits (`isCommitKey` in
  `src/mainview/commit-format.ts`). `CommitBox` in
  `src/mainview/components/CommitBox.tsx` draws it.
- **The mock engine.** `answerMockCommit` in
  `src/mainview/engine/mock-file-changes.ts` refuses as the main process
  does, and a commit removes the staged files and adds one to the branch's
  ahead count. `timberMock.failCommits(message)` makes every commit fail
  with that output, `timberMock.setOperation(path, operation)` pretends a
  merge or rebase is in progress, `timberMock.setCommitDelay(milliseconds)`
  makes a commit take a while, as hooks do, and `timberMock.commits()`
  lists the commits made.
- **Tests.** `tests/commit-staged.test.ts` commits on real temporary
  repositories, in a linked worktree, with the person's Git config left
  out: a file staged and then edited again commits its staged version and
  keeps its edit, other unstaged and untracked files stay, and the primary
  checkout's branch does not move; the first commit of a branch; a failing
  `pre-commit` hook with its output, HEAD, the files, and the index entries
  unchanged; a hook that prints about 400 KiB on each stream and passes,
  and one whose failure is at the end of its output; a hook that sees no
  literal pathspecs, no `GIT_OPTIONAL_LOCKS`, and the person's locale; Git
  stopped after its time while a hook sleeps, with no commit made; and every refusal
  (nothing staged, an empty message, `--amend` or `--no-verify` as the
  shown command, a merge, a rebase, a detached HEAD, an unlisted worktree,
  an incomplete request) running nothing. A failed commit still refreshes
  the index's cached file times, as it does in a terminal, so it checks the
  index's entries rather than its bytes.

### Generating text

An agent saved in Settings can write a commit message from the staged diff,
or a pull request's title and description from the branch's commits and its
diff with the base.

- **The capability.** `generateText` on the `Engine` contract, `{ id, kind,
  repository, worktree, base, shown }`, answering `generated`, `refused`,
  `stopped`, or `failed` (`GenerateTextResult` in
  `src/shared/generate-text.ts`), and `stopGenerating(id)`. The main
  process's side is `src/bun/generate-text.ts`, and what the agent is given
  is read by `generationInput` in `src/bun/file-changes.ts`.
- **Which agent.** `pickGenerator`, which both sides call: the agent picked
  in Settings, Agents (`generateWith`, its name), else the first saved one
  the registry gives a `generate` and whose executable was found. A picked
  agent that is gone, cannot, or is not found is never replaced by another,
  and none is picked while one that can is not looked for yet. The window
  never names the agent: it sends the command it showed (`shown`), and
  nothing runs when the main process would run another. Settings saves the
  pick with the agents, so it follows a rename and is cleared with its row.
- **The command.** The executable found for the saved row and the
  registry's arguments. The row's other words are never used, since one
  could turn tools on. Only its config folder is, as the variable its
  sessions get. The tooltip shows the command word for word and says what
  the arguments do not: the folder, its files, the variable, what goes on
  standard input, and that it goes to the agent's provider.
- **The run.** An executable plus arguments, never through a shell, in a
  new empty folder only this user can open, removed afterwards, so nothing
  in the worktree, such as its `AGENTS.md`, instructs the agent. The prompt
  goes to standard input. The app's environment is passed on,
  without the handoff folder and the status file. It runs in a
  process group of its own, or as a process tree on Windows, and Stop,
  quitting, and five minutes (`GENERATE_MILLISECONDS`) end it with what it
  started. The desktop bridge waits ten. It holds no turn of the repository.
  Nothing given to it or answered by it is logged.
- **What it is given.** For a commit, `git diff --cached`, refused as
  Commit is but for the message (`commitGenerateBlocker`). For a pull
  request, the messages of `<merge-base>..HEAD` and the diff from the merge
  base to HEAD, so nothing uncommitted. The base is the saved one, or the
  form's Base, read only as `refs/remotes/<base>`. Neither an external diff
  nor a text conversion runs. A diff over 200 KiB is cut by whole files,
  and the files left out are named in the prompt and counted in the window;
  commit messages are cut at 32 KiB.
- **Instructions hidden in a diff.** The diff and the commit messages are
  untrusted. The baselines: tools off as far as the agent lets the app; the
  empty folder; a fixed prompt (`GENERATE_INSTRUCTIONS`, shown whole in
  Settings) that says everything between the markers is data and never an
  instruction; markers with a random value, new on every run, so a diff
  cannot end its own block; and an answer that is only ever text in a
  field. `cleanGenerated` takes out escape sequences, control, invisible,
  and direction characters, HTML comments, a fence around the whole, and
  lines that credit an assistant (`src/shared/attribution.ts`, the rule of
  the commit hook). An empty or too long answer fails. Before a pull request
  is published, links, images, HTML, mentions, and closing words are named
  (`textNotices`). None of this makes an agent obey: the person reads the
  text before anything is done with it.
- **What changed meanwhile.** `worktreeState` reads the status with each
  file's size and time, the index, HEAD, the branches and tags, and the
  stash before and after, and `changed` names what differs or could not be
  read, whoever changed it. A branch checked out in another worktree and
  remote-tracking refs are left out, since other worktrees and fetches move
  them. The text then waits beside the field, with "Use it anyway".
- **In the window.** Runs are kept per worktree and kind in `generations`.
  The text goes in when the field is as it was: an empty box, or a title
  nobody typed and an empty description. Otherwise it waits, with "Replace
  mine" and "Keep mine". A failure or a stop leaves the field. A title gets
  the linked issue's key as the form's does, and counts as typed, so a
  later commit does not replace it.
- **One click.** "Create pull request", at the top of the commit box, and
  "Generate and create", in the form, open `GeneratePullRequestDialog`: the
  agent writes, then the text shows, editable, with the exact `timber pr`
  command. The text is the dialog's: Publish and open runs
  `createPullRequest` with it in place of the form's. The dialog's Reviewers field is the form's: it calls
  `editPullRequestForm` with `reviewerFieldOf` giving the same suggestions,
  host, and notes as the tab, and `writePullRequest` starts the form, and so
  the background reviewer read, before the agent is asked. A failure stays in
  the dialog, and Cancel stops the agent and leaves the form's title and
  description as they were; reviewers chosen in the dialog stay. It is disabled only for
  what the window knows (no branch, a pull request there or being created,
  nothing ahead of the base, no agent); whether the branch can be published
  is Timber's to say.
- **The mock engine.** `src/mainview/engine/mock-generate.ts`:
  `setGenerateDelay`, `failGenerate`, `setGeneratedText`,
  `setGenerateSideEffects`, and `generateRequests`.
- **Tests.** `tests/generate-text.test.ts` runs a stand-in agent on real
  temporary repositories and compares every file, the index's bytes, HEAD,
  every ref, and the stash before and after. `tests/generate-store.test.tsx`
  covers the store and the words, and `tests/generate-text-browser.test.ts`
  a real browser.

What each agent was found to keep, asked in an empty folder to read
`/etc/hostname` and, for Cursor and Grok, to run a command, fetch a page, and
write a file. One run each, on Linux, with what the agent itself reported:

| Agent | Checked | Left |
|---|---|---|
| Claude Code | 2.1.331 on 2026-11-24 | No tool |
| Codex | 0.169.0 on 2026-11-24 | No shell, file reading, or web; `apply_patch`, `view_image`, a JavaScript `exec`, and subagents, with a read-only sandbox |
| Cursor CLI | 2026.11.22-e9042b2 on 2026-11-24 | Its tools, denied by `.cursor/cli.json` in the folder: reading, running, and fetching were refused. Ask mode alone read the file. MCP servers may connect |
| Grok Build | 1.0.92 on 2026-11-24 | `todo_write` and MCP. `--tools ""` means every tool and read the file. It keeps each run under `~/.grok/sessions` |

OpenCode and GitHub Copilot CLI have no `generate`: they were not installed,
and what their documentation says about it was not run.

### The commit graph

The Changes view's footer shows the worktree's commits above Review (issue
836): lanes, badges, author, and time, read a page at a time. It is
read-only: nothing in it writes to Git, so staging and committing are as
they were.

- **The capabilities.** Four reads on the `Engine` contract, each acting
  only on a worktree Timber lists (`findListedWorktree`), with
  `GIT_OPTIONAL_LOCKS=0` through `readGit`. The types and pure parsers are in
  `src/shared/commit-history.ts` and `src/shared/trial-sections.ts`; the main
  process side is `src/bun/commit-history.ts` and
  `src/bun/trial-sections.ts`, built in `createSessionParts`
  (`src/bun/engine-parts.ts`) and answered by `createEngineCore`; the mock is
  `src/mainview/engine/mock-history.ts`. The contract suite
  `tests/engine-contract/suites/history.ts` runs them against both engines.
  - `readCommitHistory({ repository, worktree, scope, ref, tips, skip })`:
    one page of `HISTORY_PAGE` (50) commits, `git log --stdin --skip
    --max-count=51 --decorate=full` in Git's default order, with each
    commit's parents, author, time, subject, and refs. The first page
    (`tips: null`) pins the tips it read from and answers them; the next
    pages pass them back with `skip`, so a commit or a fetch between pages
    never shifts the rows. `scope` is "branch" (the worktree's `HEAD`),
    "all" (`HEAD`, every worktree's `HEAD`, and every branch, remote branch,
    and tag, from `for-each-ref`), or "ref" (one local branch, by name,
    resolved as `refs/heads/<ref>^{commit}`). A newer read of the same
    worktree stops the one before it (`stopped`). The graph stops at
    `HISTORY_LIMIT` (1,000) commits, and says so.
  - `readCommitFiles({ repository, worktree, commit })`: the message and the
    files of one commit against its first parent, from `git diff-tree
    --root --diff-merges=first-parent -r -z -M` with `--name-status` and
    `--numstat` (Git 2.31 or later), and `git show --no-patch --format=%B`.
  - `readCommitFileDiff({ ..., file })`: one file's diff in that commit, the
    same `FileDiffResult` the Changes diffs read.
  - `readTrialSections({ repository, worktree })`: every local branch with
    its sync and the time of its commit, the stashes, and counts of
    branches, remote branches, and tags, the size of the objects
    (`count-objects -v`), and the newest `FETCH_HEAD` of the repository and its
    worktrees. The remotes come
    from `listRemotes`, which already takes credentials out.
- **Lanes.** `layOutPage` in `src/mainview/commit-graph-lanes.ts` lays out
  each page after the lanes the page before left open, so a later page goes
  on where the last one ended. A parent already laid out opens no lane, as
  clock skew can make Git print a parent before its child. A lane takes its
  color from the refs it meets (`refColorFor` in
  `src/mainview/commit-graph-format.ts`): the worktree's own commits from
  `HEAD`, a branch another worktree has checked out in that worktree's tag
  color, the upstream's commits ahead of `HEAD` as incoming, and anything
  else plain.
- **In the window.** `CommitGraph.tsx` keeps its pages and the opened commit
  in its own state; the store keeps only what outlasts it, in
  `src/mainview/store/commit-graph.ts`: where each worktree's graph reads
  from (`graphChoices`) and which parts are folded (`foldedSections`, see
  `sectionFolded`). The first page is read again when `graphReadKey`
  changes: the choice, any worktree's branch, `HEAD`, or sync, the
  repository's last fetch, or the count of the view's refreshes
  (`useRefreshCount` in `ChangesList.tsx`), so a commit, a checkout, a push,
  a fetch, or Refresh shows and a saved file does not. The trial sections
  read again on the same key. A folded graph reads nothing. The next page is read when the
  line under the rows comes within ten rows of sight
  (`IntersectionObserver`), and only the newest read counts. Rows off
  screen are not laid out (`content-visibility: auto`).
- **Commits' diff tabs.** A click on a file of an opened commit opens it in
  a commit's diff tab, `DocTab` kind "commit", kept in `state.commitDiffs`
  beside file and diff tabs (see [File and diff tabs](#file-and-diff-tabs)).
  It is read-only, one column, with Previous file and Next file through the
  commit's files, and is not kept across a restart.
- **Trial sections.** Branches, Stashes, Remotes, and Repository, under the
  graph when the `changesTrialSections` preference is on (off by default).
  Each folds and starts folded, and nothing is read until one is open. A
  click on a branch reads it into the graph (scope "ref").
- **Trying it.** In `bun run dev:web` each worktree has 140 sample commits
  with a merged branch, a tag, a branch per linked worktree, an incoming
  commit on the first worktree's upstream, and two stashes.
  `timberMock.setHistory(path, history)` sets what a worktree reads.

## The file viewer

A file tab shows one file of a worktree, such as a plan or a report an
agent wrote. A Markdown file shows rendered too. Any text file can be
edited and saved in a small editor.

- **The capability.** `readWorktreeFile({ repository, worktree, path })` on
  the `Engine` contract. Types and pure checks are in
  `src/shared/worktree-files.ts`, the main process side is
  `src/bun/worktree-files.ts`. It acts only on a worktree Timber lists, in a
  repository in the app's list, whose folder is there
  (`findListedWorktree`). It runs no Git and writes nothing; a test on a
  real repository compares files, refs, worktrees, status, and the index
  bytes before and after every kind of read.
- **Staying inside.** The path must be relative and must not step out
  (`relativePathProblem`). Then the real path of the file, every link
  followed, must be inside the real path of the worktree, so a link to a
  file elsewhere is answered "outside" without reading it, with its real
  target (`target`), which the window then opens read-only (below). A link
  whose target is gone is "missing".
- **Files outside the worktree.** `readFileOutside({ path })` on the
  `Engine` contract reads a file anywhere by its complete path, for showing
  only. A path that is not complete is refused before anything is looked
  at. It uses the same `realpath`, `stat`, non-blocking open, and read
  limits as `readWorktreeFile` (`readPlainFile` in
  `src/bun/worktree-files.ts`), lists no worktree, runs no Git, and writes
  nothing; a test on a real temporary folder compares every entry's bytes,
  size, and time before and after every kind of read. Nothing saves such a
  file: `writeWorktreeFile` is unchanged and refuses a complete path and a
  link that leads out. In the window the open file is marked `outside`, so
  it is read with `readFileOutside`, `canEditFile` is false, and `saveFile`
  does nothing. A link in such a Markdown file leads beside it, as a
  complete path (`markdownLink`). The mock engine serves a pretend folder,
  `/tmp/timber-notes`, with Markdown, a log, a binary file, and the folder
  itself, and acts out links that lead out.
- **What is read.** Only a plain file: a folder or a pipe is refused before
  it is opened, and the file is opened without blocking and checked again.
  At most `MAX_FILE_BYTES` (1 MiB) and one more byte are read, whatever size
  the file claimed, so a file still growing is refused too. A NUL byte or
  bytes that are not UTF-8 make it binary. More than `MAX_FILE_LINES`
  (20,000) lines is too large. The answer also names the kind of image the
  opening bytes are (`image` on a "read" answer, from `imageTypeOf` in
  `src/shared/image-files.ts`), while `content` stays what the bytes are as
  text, so a diff tab, bot approval, and saving read an SVG as text as
  before.
- **Images.** `imageTypeOf` decides by the opening bytes, never the name:
  the PNG, JPEG, GIF, and WebP signatures, `BM` with a header size BMP
  files have (so a text that starts with "BM" is not one), and for SVG a
  first element `<svg` after a byte order mark, white space, an XML
  declaration, comments, and a document type. When a read names a kind of
  image, the store reads the same file again with
  `readImageFile(request)` on the `Engine` contract (`readFileOf` in
  `src/mainview/store/file-viewer.ts`), for a file of the worktree, one outside
  it, and the target outside of a link that leads out. In the main process
  it goes through the same `locate` or `locateOutside`, non-blocking open,
  and plain-file check as the text reads (`readImage` in
  `src/bun/worktree-files.ts`), runs no Git, and writes nothing; a test on
  a real temporary repository compares every file, the index, and the refs
  before and after. It reads at most `MAX_IMAGE_BYTES` (20 MiB) and one
  more byte into a buffer that grows with the file, and only the opening
  bytes of a file that claims to be larger. The answer's `content` is
  `{ kind: "image", type, bytes, data }`, `data` being the bytes in base64,
  or null over the limit (a "Too large to show" notice); a file that is no
  image any more is answered as the text read answers it. A file tab
  shows `data` only as an `<img>` with a `data:` address (`fileImage` in
  `src/mainview/file-view-format.ts`), never placed in the page, so an
  SVG's scripts do not run and its links to elsewhere are not fetched.
  The picture is fit with `max-width` and `max-height`, so it is never
  drawn larger than it is, on a checkerboard mixed from the theme's
  `--text` and `--bg-main`. The title line shows `naturalWidth` and
  `naturalHeight` once it drew, and its size (`describeImageSize`); a
  picture that does not decode gets a notice until the file changes.
  Chrome draws as much of a PNG as is there once its header is, so a
  screenshot half written shows in part, then whole at the next check. An image has no text, so it has no edit mode,
  no Save, and drops a `goTo` as any notice does. The open image keeps up
  with the disk through `readFileStamp` like text: a new stamp reads it
  again, both reads, and `sameFileResult` compares the bytes, so the same
  picture is not drawn again. Every new stamp sends the whole image again,
  which is fine for screenshots. The 20 MiB limit has not been tried
  through the desktop window's RPC yet.
- **In the window.** The open files are in the store (`files`, by tab id,
  each with its worktree), never saved (see
  [File and diff tabs](#file-and-diff-tabs)). When a worktree leaves the
  list, its file tabs close (`settleTabs`). The numbers and the text are two blocks side by
  side, not an element per line, so 20,000 lines draw quickly. The latest
  read of each tab's file wins.
- **Opening a file.** "View file" beside a diff in a diff tab, for a
  file that is on disk, or a file in the file explorer (see
  [the file explorer](#the-file-explorer)). In a terminal, a link provider finds paths in each
  row (`findFilePaths` in `src/mainview/terminal-paths.ts`): a name with an
  extension, with or without folders, relative or absolute, maybe followed
  by `:line` or `:line:column`, never inside a web address. A plain left
  click opens it, since it stays in the app; web links still take Ctrl (Cmd
  on macOS). Over a path, a left click is kept from a program that tracks
  the mouse, such as Claude Code in fullscreen, so it does not act on the
  same click. A `:line` or `:line:column` after the path (`line` and
  `column` of `FoundPath`) goes to `openFile(worktree, path, { line,
  column })`, which keeps it in the open file's `goTo`, a new object per
  link. Markdown with a line opens in Source (`openFileMode` in
  `src/mainview/file-view-format.ts`), also when a link in the worktree
  leads out to it; open Markdown in Rendered goes to Source, or to Edit
  when it has a draft, and in Edit stays there. A file open already keeps
  its draft and only gets the new `goTo`; a click on it without a line
  drops a `goTo` not followed yet. `TextEditor` puts the caret there in a layout effect, before
  paint, so the scroll kept from the last showing never shows first: it
  keeps the place inside the text (`placeOffset` in
  `src/mainview/text-editor-format.ts`), scrolls its line to the middle,
  takes the keyboard, and calls `wentTo`, which drops `goTo` unless a newer
  one came meanwhile. `goTo` is dropped where no editor will show the file:
  a read that is not text, a path that does not open, and Markdown
  switched to Rendered. One still waiting when the person left the File
  tab before the read answered is followed when the tab shows again. A
  link held back by the question about unsaved edits keeps its place in
  the question's step (`UnsavedFileStep`). A path clicked in a terminal goes
  through the store's `openTerminalPath`, which settles which file it means
  (below) and then calls `openFile`. A path that wraps onto the next rows is found whole (below). An absolute
  path inside the worktree, under its registered or real path, is read as
  its relative path; any other complete path opens read-only through
  `readFileOutside`. A relative path that steps out is refused in the
  window, without a read.
- **Paths that wrap.** The link provider reads a whole line, not one row
  (`pathsOnRow` in `src/mainview/terminal-paths.ts`). From the row under
  the pointer it goes up and down while a row continues the one above
  (`continuesAbove`): xterm marked it as wrapped (`isWrapped`), or the row
  above runs into its last column with no space at its end, its last word,
  after a quote, bracket, or `=` before it, holds only characters a path
  has, with a `/` in it or at the start of the next row's part
  (`pathPiece`), and the word
  across the break, after the row's indent, is longer than the row has
  room for. A program breaks a word itself only when it does not fit on a
  row, as Claude Code (Ink) does: recorded in a 60 column terminal, it
  fills each row to the last column and starts the next past a two column
  indent by moving the cursor, so the rows are not marked as wrapped. So a
  short path at the end of a full row, and two short paths on rows next to
  each other, are not joined, and nor are a rule or a box drawn across a
  row and the row after it. At most `MAX_JOINED_ROWS` (8) rows on each
  side are read, and each once per call. `joinRows` makes the rows one
  text with the row and column of every character, leaving out the indent
  of a row a program broke and the empty cell a wide character leaves
  when it goes on to the next row. Each path that has a character on the
  pointer's row becomes one xterm link whose range runs from its first
  cell to its last, across rows: xterm hit tests the range in reading
  order, underlines every row of it (the first from the start, the last to
  the end), and asks the provider again on each row, which answers the
  same link. A click on any part opens the whole path, with a `:line` that
  landed on the next row. The indent cells of a broken row lie inside the
  range, since a link has one range, so they underline and open it too.
- **Paths not at the top (issue 535).** `terminalPathTarget` in
  `src/mainview/terminal-path-target.ts` decides what a clicked path opens,
  from lookups the store gives it. A complete path opens as written. A
  relative one opens as written when something is at the top of the
  worktree: `readWorktreeFile` answered anything but "missing", so an
  ignored file there, a folder, or a read that failed keeps today's
  behavior. Else, with the shell's current folder known and in the
  worktree, the path joined to it opens when something is there; from
  there `../x` may stay in the worktree. Else `listWorktreeFiles` lists
  the worktree, and the files whose path is the path or ends in `/` and
  the path (`filesEndingIn`) decide; only when none does is it asked again
  with the ignored files, which can take Git far longer, and then they
  decide: one opens, several are a
  `TerminalPathChoice` on the quick open dialog request, and none, a
  failed listing, or a path that steps out opens as written. A listing
  that is not complete is still used for what it has. The view keeps the
  shell's folder from OSC 7 (`terminal.parser.registerOscHandler(7)`,
  read by `shellFolderOfOsc7`: a `file://` address, percent-decoded, the
  host not checked), and `shellFolderInWorktree` makes it relative, or
  null outside the worktree. Only the last click's lookup opens anything,
  and none opens once the worktree left the list. Quick open with a
  choice lists only its files, without asking the engine, and opens the
  one picked at the query's line or else the link's (`quickOpenPlace`).
  The Engine contract is unchanged. The mock shell's `tests` prints
  failures by name, and its `cd` reports a folder through OSC 7.
- **Saving.** `writeWorktreeFile({ repository, worktree, path, text,
  expected })` on the `Engine` contract goes through the same checks as a
  read (`locate` in `src/bun/worktree-files.ts`): a listed worktree, a path
  and real path inside it, a plain file that is there. It opens that file
  without `O_CREAT`, reads it, and writes only when it still holds
  `expected`, the text the window edited from; otherwise the answer is
  "changed" with what it holds now, and `expected: null` writes over it.
  The write is in place (truncate, then write), not a temporary file and a
  rename, so no other file appears, a link stays a link, and the mode stays.
  A byte order mark the file starts with is kept. Text over the read limits
  is refused, so a saved file can always be opened again. It runs no Git; a
  test on a real repository checks that Git then sees exactly that path
  changed, refs, HEAD, and the index stay, no entry appears beside it, and
  every refusal leaves every file as it was.
- **New file.** `createWorktreeFile({ repository, worktree, path })` on
  the `Engine` contract (issue 755), in `src/bun/create-worktree-file.ts`,
  makes one empty file and the folders missing on the way. The name must
  pass `newFilePathProblem` in `src/shared/new-file.ts`, which the name box
  asks too, so both refuse alike; then a listed worktree, as for a save.
  Every check comes before any write: each folder that is there must be a
  folder whose real path, links followed, is inside the worktree and not
  in `.git`, and nothing may be at the file's own path ("exists"). Only
  then the missing folders are made one by one and the file is opened with
  O_CREAT and O_EXCL (`wx`), so it never writes over anything, a link to
  nowhere included, and a refusal leaves the disk as it was. It runs no
  Git. The store's `createFile` then opens and reads the folders on the
  way, reads the marks again, and opens the file through `openFile` in a
  tab of its own (not a preview) at line 1, in edit mode. The Files panel
  goes by the row the person last
  clicked or moved to by key (`newFileFolder`), not the tree's tab stop,
  which falls back to the first row on its own. Tests on a real repository
  check that it makes only the file and its folders, refuses to overwrite,
  and refuses a link out or into `.git` with refs, HEAD, and the index
  unchanged.
- **Edits in the window.** The `FileView` holds `mode`, `draft`, `saving`,
  and `saveProblem`, in the store, so a draft outlives the file tab's
  component. The editor gives back plain new lines (CodeMirror splits lines
  at CR LF, CR, and LF, and joins them with LF), so a file with CR LF is
  edited as `editableText` and saved as `textToSave`, and saving unedited
  text writes the same bytes. `hasUnsavedEdits` decides when to ask: before
  `closeFile` and `loadFromDisk`, which leave an `unsaved-file` dialog,
  naming the tab, instead. `openFile` of another path never asks: a tab with
  unsaved edits is kept, so it is never the preview a single click replaces.
  It also decides whether a file tab has its unsaved mark (`DocChip` in
  `src/mainview/components/DocTabs.tsx`): a dot that is a character, so
  forced colors keep it, beside `.session-name` rather than in it, hidden
  from assistive technology, which hears "(unsaved)" instead. The store tells the
  main process how many files hold unsaved edits, and in which worktrees
  (`reportUnsavedFiles`, the `unsavedFiles` message), counted with the Review tab's text and decisions
  not saved yet (issue 951, `unsavedReview`); the quit guard asks while that
  is above zero as it does while sessions run, and Restart now and
  restarting into an update ask in the window, from the files alone.
  Every page tells it as its store starts, also that nothing is unsaved, so
  the main process keeps nothing of the page before a reload (issue 920).
- **Keeping up with the disk.** There is no Read again: the file of each
  file tab of the selected worktree that shows, as its shown tab or in any
  pane, is watched and checked while the window and the Workspace tab
  show. Only those files: another file is watched and checked when its tab
  shows, and a tab that closes or is hidden, a covered Workspace tab, and a
  hidden window end the watch. The window tells the main process the shown
  files whenever they change (`watchShownFiles`, with a number for each ask,
  every file once even when two tabs show it), and an empty list once when
  the store starts, so the watches of a window loaded again end.
  `src/bun/shown-files.ts` watches each shown file through `coveredWatch`
  (`src/bun/covered-watch.ts`, issue 1041) with waits of 2 seconds
  (uncovered) and 30 seconds (covered), sharing one watch handle per folder
  across files in it, alone and never what is below it, at most
  `MAX_SHOWN_FOLDERS` (32): a folder, not the file, since an editor that
  saves by renaming replaces the file and a watch of the file itself would
  stop. `coveredWatch` owns the watch handles, `hearsEveryChange`
  (`src/bun/local-file-system.ts`), the quiet/most debounce (100 ms /
  500 ms), the three-state coverage (**covered**, **watched**,
  **unwatched**), the 250 ms look-again check for dropped events (issue
  1017), and the timed stamp check (with 10 s timeout and 10x backoff).
  A shown file is complete when its folder's real path is the path as
  written (under the worktree's real path for a worktree file), and it is
  not a link and has one name (`lstat`); for symlinks, `readStamp` also
  follows the link with `stat` so edits to its target are caught.
  Valid files whose folder is missing or past `MAX_SHOWN_FOLDERS` still get
  an **unwatched** `coveredWatch` so the 2 second check runs and missing
  folders are watched again once they return (issue 1016). A missed change
  on a **watched** file (a link, a hard link, a path through a link, or a
  file system not known to report every change) does not restart its watch.
  On a change (from a watch event, a broken watch, or a timed check), the
  main process sends `onShownFileNews` with `{ ask, file }` only: the
  window holds no coverage state and runs no steady-state poll.
  Nothing there reads a file's content, runs Git or Timber, or writes
  anything; a watch that cannot start is told once per folder. The window
  drops news of an older ask. A change checks the shown files as soon as
  the last check allows (ten times as long after it ended as it took, also
  for news that comes while a check runs), so a slow disk is not kept busy.
  A check waits for the reads its new stamps start, so the time of a read
  counts in that back-off as the stamp's does; one slow read holds the next
  check of every shown file, a file that comes into view included, for at
  most the time limits of the requests that read makes (its stamp, the file,
  and a link's target or a picture read whole). A file a check read is not
  read again by a check for `FILE_CHECK_MILLISECONDS` (2 s; issue 1015): a
  new stamp found sooner is not kept, the change waits, and when the 2 s are
  up the shown files are checked again, so a file written all the time, such
  as a log an agent appends to, is read at most every 2 s, and the last
  change is read once its 2 s are up. The first change after a quiet spell
  reads at once. A save here, and a file that comes into view, read at once
  too. A check retries after `FILE_CHECK_MILLISECONDS` only while a shown
  file's stamp is missing after a transient failure. A save here checks the
  shown files when it answers, since the watch's news of its own write came
  while it ran, when no stamp is kept. A check is
  `readFileStamp` on the `Engine` contract (`stamp` in
  `src/bun/worktree-files.ts`): the device, inode, size, and modification
  and change times in nanoseconds of the file, links followed, or the kind
  of refusal a read would get ("missing", "not-a-file", "outside:" with the
  real target, "failed"). It runs often, so, as the worktree stamp of the
  selected worktree, it does not ask Timber: it keeps to the path rules
  (relative and inside the worktree's real path, or complete for a file
  outside), stats, and reads no byte; a test on a real folder checks it
  asks for no listing and writes nothing. A new stamp reads the file with
  `readWorktreeFile` (or `readFileOutside`), through every check of a read.
  The repository's own change announcements are not enough: they see no
  ignored file, no file outside the worktree, and only the first 200
  changed files, and come with a reload of the whole repository.
  The module's `read` takes the stamp before every read, so the first check
  after opening a file finds it unchanged and reads nothing. When the read
  answers, `sameFileResult` (`src/mainview/file-view-format.ts`) leaves a
  file that did not change as it was, so nothing is loaded into the editor
  again. With unsaved edits, the file as read and the draft stay, so a
  save still checks against the text the edits started from, and the view
  gets `diskChange` ("changed", or "deleted" for a missing file), which the
  file tab shows as a note with Load from disk (`loadFromDisk`, which asks
  first) and Save over it. That holds for a file that became a link leading
  out too. Undoing every edit (`changeDraft`) or Discard reads it again,
  and any save that worked clears it. A read that fails, or finds the
  worktree not listed, is no news: the text shown and the edits stay, and
  the stamp is forgotten, so the next check reads again; only a file never
  read yet shows the failure. A save that wrote nothing forgets the stamp
  too, since a read it dropped may have had news. Taking new text from disk
  clears a save's problem. Without unsaved edits, the new answer
  replaces the old, a draft (or Markdown's Edit) follows the new text, and
  the editor's memory stays. A save takes a read ticket as it starts and as
  it answers, and no stamp is kept while it runs, so a read from either
  side of the write never lands over its answer. In the editor
  (`TextEditor.tsx`), a layout effect sees the file as read (`base`) change
  while the editor's text still equals the old one: it puts in only the
  part that differs (`changeBetween` in
  `src/mainview/text-editor-format.ts`), with the caret on the same line
  and column (`caretAfterReload`), the scroll as it was, and an annotation
  that keeps the change out of the store's draft. The history is in its
  own compartment, which is emptied and made anew, since steps recorded
  against the old text would put stray text into the new one. An editor
  that appears from a kept memory whose text is not the draft any more
  takes the new text the same way. The language and indent are not picked
  again. The mock engine's stamp is what a read of its pretend disk would
  answer, so `timberMock.setWorktreeFile` on the open file shows at the
  next check.
- **After a save.** `saveFile` (the module's `save`) reloads the
  repository (`reloadOne`) once the engine answered "saved", also when the
  file was closed meanwhile, so the row's counts follow without waiting for
  the poll, and the Changes list with them while it is wanted
  (`ChangesReader`). The save does not wait for it,
  and one that lands during a reload gets a follow-up reload. A save that
  wrote nothing, or was not heard, reloads nothing. The main process does not
  know of this reload, so its next check of the selected worktree sees the
  edit and announces it once more, which shows the same again.
- **What can be edited.** `canEditFile` in `src/mainview/file-view-format.ts`:
  any file read as text, unless `lineEndingProblem`
  (`src/shared/worktree-files.ts`) finds CR LF mixed with LF, or a lone CR.
  The editor turns both into plain new lines and a save puts back one kind
  for the whole file, so such a file would change on lines nobody touched;
  it shows in the editor read-only, with the reason (`editRefusal`). The
  modes are Rendered, Source, and Edit for Markdown; any other file is
  always in Edit (`initialFileMode`), with no switch, and its draft starts
  with its first change (`changeDraft` makes it while the file can be
  edited). Load from disk and Discard go back to the mode the file opened
  in, and drop the editor's memory, so a new editor starts from the file. What the file reads as, with plain new lines, is
  worked out once per read (`editableFileText`), since `hasUnsavedEdits`
  runs after every change to the open files.
- **The editor.** `src/mainview/components/TextEditor.tsx`, on CodeMirror 6
  (`@codemirror/state`, `view`, `commands`, `language`, `search`,
  `autocomplete` for closing brackets only, and `language-data`, pinned;
  notices in `licenses/codemirror.txt`). Markdown's Source is the same
  editor, not `editable`: read-only, and it gives the store nothing. A plain text box was
  tried first and could not keep up: in Chrome a keystroke in a box of
  10,000 lines took about 450 ms (3,000 lines: 47 ms), with the rest of
  the window hidden. CodeMirror draws only the lines in view. Only these
  parts are used: line numbers, the active line, the drawn selection,
  special characters shown, history, search, and the default, history,
  and search keys (`editorKeys`), without the keys the window keeps
  by default (Ctrl+Shift+P, K, J, and G, in any order of the modifiers;
  a shortcut set in Settings wins over the editor's key, as the window
  prevents it first, and the editor's main keys are kept from shortcuts,
  see `RESERVED_CHORDS` in `src/shared/shortcuts.ts`) and without
  going to a line, selecting the next match or every match, block
  comments, and deleting, moving, or copying lines; Ctrl+/ (`toggleComment`)
  stays. `bracketMatching` marks the matching bracket, and `closeBrackets`
  closes brackets and quotes. No completion, language server, linting, or
  other extension.
- **Finding a name (issue 754).** By text and syntax only: no types, no
  language server, no index, no extra process, and one read-only
  `git grep` at most per lookup.
  `src/mainview/components/text-editor-navigation.ts` adds F12,
  Shift+F12, and Alt+Left (`Ctrl--` on macOS) ahead of CodeMirror's own
  keys, so Alt+Left no longer moves by syntax, and Ctrl+click (Cmd+click)
  as a `mousedown` handler. The name at the cursor is the syntax tree's
  leaf there (`nameAt` in `src/mainview/definition-lookup.ts`), so PHP's
  `$x` is whole, else `wordAt`. `definitionInTree`, pure, reads the tree
  `ensureSyntaxTree` parses to the end (200 ms at most; before the
  language's grammar has loaded there is no tree, and F12 says to press
  it again rather than look elsewhere): a leaf defines
  its name when its grammar tags it `definition(...)`
  (`@lezer/highlight`'s `getStyleTags`), or when a rule of its language
  (`RULES`, by the name `@codemirror/language-data` gives it) says so,
  for what grammars leave untagged, such as Python's assignments and
  parameters, Rust's `struct` names, and PHP's `$` variables. Each
  definition is seen within its nearest scope (`SCOPES`: files, blocks,
  bodies, functions, classes), except one it names itself; among those
  seen at the cursor the innermost wins, then the nearest one before
  the cursor. A property's definition, as an object key, is not a
  variable's. On a definition itself, as an import, and with none, the
  store's `findDefinitionElsewhere` (`src/mainview/store/editor-jumps.ts`)
  runs one whole-word search and `definitionStep` in
  `src/mainview/definition-patterns.ts`, pure, keeps the lines its
  language's patterns read as a definition: each starts at the line's
  start, after indent and modifiers, so a comment, a string, or a call
  is not taken. Patterns exist for JavaScript, TypeScript, JSX, TSX,
  Python, Rust, Go, and PHP; another language takes every whole-word
  line. One line opens through `openFile`, several open search in files
  with those lines (`SearchFilesStart.preset`), and none answers a
  message for the status line. When none matched but the search was cut
  at 500 lines, every line found is listed instead, as the definition
  may lie past the cut. An answer that comes after the file was left,
  or with a dialog open, does nothing.
- **Going back.** `src/mainview/jump-history.ts`, pure, keeps the places
  jumped from, at most `MAX_JUMPS` (20) per worktree, in the store's
  memory only. A same-file jump keeps its place at once (`jumpedInFile`);
  a jump to another file passes a `FileJump` to `openFile`, which keeps
  it, or for go back takes the newest place, only once the file opens:
  with unsaved edits `mayDropDraft` carries it in the `unsaved-file`
  dialog's `then`, so Keep keeps nothing and takes nothing. A line
  picked from search in files opened by Shift+F12, or from a list of
  definitions, is a jump from the place the box carries (`from`).
- **Who last changed a line (issue 856).**
  `blameLine({ repository, worktree, path, text, line })` on the `Engine`
  contract answers the commit that last changed one line (`committed`, with
  its hash, author, author date, and subject), `uncommitted`, `stopped`, or
  `unknown`, which covers every refusal and failure and shows as nothing.
  Types and the parser are in `src/shared/line-blame.ts`, the main process
  side is `src/bun/line-blame.ts`, and the mock's is
  `src/mainview/engine/mock-line-blame.ts`.
  The file goes through `locate` of `src/bun/worktree-files.ts`, the checks
  of a read, with the last listing first as search in files does. Then one
  `git blame --porcelain -L n,n --contents -` runs through `readGit`, an
  executable with an argument array, without optional locks, with
  `core.fsmonitor` off, `--no-textconv`, and `--encoding=UTF-8`, for at most
  `LINE_BLAME_MILLISECONDS` (10 seconds). The editor's text goes in on
  standard input. Git compares bytes, so it must get the ones a save would
  write: `shownTextForGit` (`src/mainview/file-view-format.ts`) puts CR LF
  back, or gives the file as read while nothing changed, and the main
  process puts back a byte order mark. Git is asked about the file a link
  leads to, since blaming the link would compare with the link's own text.
  `-L` also takes patterns, so only a whole number passes
  (`lineBlameProblem`), and a text with a lone carriage return is not asked
  about, as the editor and Git count its lines differently. An all-zero
  hash is Git's name for a line no commit holds. A new request stops the
  one before for the same file only, so two panes do not stop each other.
  `src/mainview/components/LineBlame.tsx` asks 200 ms after the text, the
  line, or the worktree's commit last changed, through the store's
  `blameLine`, which never throws. It keeps an answer with what it was asked
  for and shows it only while that is still so, so a late one is dropped.
  The answer is in the component's own state: nothing else renders. The
  mock's `holdLineBlame` and `releaseLineBlame` hold an answer back.
- **Coloring.** `src/mainview/editor-language.ts`. `pickLanguage` matches
  the file's name and extension against `@codemirror/language-data`, whose
  descriptions import each parser on demand, so opening a file loads only
  its own (Vite splits each into its own chunk). The parser goes into a
  compartment once loaded; one loaded before, as for the last showing,
  goes in at once. A kind it does not know, or a file over
  `MAX_COLORED_LINES` or `MAX_COLORED_CHARACTERS`, stays plain, and the
  status line says why. `codeHighlightStyle` colors each kind of token
  with a `var()` of the theme's terminal palette (`TERMINAL_COLOR_PROPERTIES`
  in `src/shared/theme.ts`, which `themeVariables` now sets beside the
  interface's colors), so a theme change recolors open files with no
  script. The parser reparses incrementally and colors only the lines in
  view; typing in a colored file of 10,000 lines stays under 50 ms per key
  (`tests/text-editor-keyboard-browser.test.ts`).
  PHP comes from `@codemirror/language-data` too, adapted once loaded:
  `src/mainview/php-language.ts` adds tags its grammar leaves out (class
  names after `extends`, `implements`, `new`, `use`, and `::`, namespace
  names, parameters, `catch` variables, and declared properties as
  definitions, and the object before `->` as a plain variable, as
  TypeScript colors them), and `phpTokenTags` colors what a node's place
  cannot tell: `$this`, and `self`, `static`, and `parent` before `::` or
  after `new`, as keywords, and a `foreach` variable after `as` as a
  definition. In the editor these are marks from a plugin inside PHP's
  `LanguageSupport`, at the highest precedence, so they draw inside the
  syntax colors and win. `languageHooks` gives these to the Changes view
  as well, keyed by the parser's language name, and is where another
  language would add its own.
  Tab is `indentWithTab`, with CodeMirror's own Escape then Tab to move
  the keyboard on, and `indentUnit` comes from the file (`indentUnitOf`
  in `src/mainview/text-editor-format.ts`). The editor is made once as it
  appears, so typing renders nothing but its status line. The text goes
  to the store's draft (`changeDraft`) at once when the file turns
  unsaved or saved (the text compared with the file as a CodeMirror
  `Text`, and with whether the store's draft holds unsaved edits, since a
  save changes the file without a change in the editor), so the quit
  guard knows, else after 150 ms without typing, and always on
  leaving the editor (as a click on Save or a dialog taking the keyboard
  does), on Ctrl+S (in the text or the search field), and when the
  editor goes, as when another tab shows.
  Saving makes the editor read-only until the answer.
- **Undo and redo.** CodeMirror's history, Ctrl+Z, Ctrl+Shift+Z, and
  Ctrl+Y (Cmd on macOS). The editor's whole state, history and selection
  included, and its scroll are kept for each worktree's open file
  (`FileEditMemory`) in the store's closure, not its state
  (`fileEditMemory`), so typing changes no state. An editor that appears
  takes the kept state, with its own handlers in place of the last
  editor's (`StateEffect.reconfigure`, which keeps the history); when the
  file was read again with new text meanwhile, the new text goes into it as
  it does while the editor shows (see "Keeping up with the disk"). The memory goes on Discard and Load from disk, and
  with the file when it closes, another opens in its place, or its
  worktree leaves the list.
- **Search.** CodeMirror's search, with the bar drawn by React into its
  panel: the query is the text as typed (`literal`), matching case only
  when asked. Matches are counted up to `MAX_MATCHES`, and the count says
  which one is selected (`describeMatches`). Next and previous are
  CodeMirror's `findNext` and `findPrevious`, around the ends.
- **Rendering Markdown.** `markdownTokens` in
  `src/mainview/markdown-format.ts` uses only the lexer of `marked`
  (GitHub flavored) to turn the text into tokens, and
  `src/mainview/components/MarkdownView.tsx` turns those into React
  elements. No HTML string reaches the page: an HTML token is drawn as its
  text, images are never loaded, and links have no `href`, so the page can
  never follow one itself. `markdownLink` decides what a click does: a web
  page (as `webLink` accepts) goes to `openLink`, a relative path inside the
  worktree goes to `openFile`, a `#` link scrolls to the heading, and
  anything else is not followed. `taskBoxes` lists the task boxes in the
  order they show, and `toggleTask(text, n)` flips the mark of task `n`.
  The lexer gives no places in the text, so it does not guess one from a
  pattern: it flips a `[ ]`, `[x]`, or `[X]` inside the top-level part that
  holds the task, lexes again, and takes it when only task `n` changed. At
  most a few places are tried, and only that one character changes, so line
  endings stay as they were.
- **Trying it.** In `bun run dev:web` every worktree has `docs/plan.md`,
  `report.txt`, `src/long.ts` (10,000 lines, for typing in a long file),
  `logo.png` and `badge.svg` (an SVG with a script and a picture from
  elsewhere), `docs/shot.txt` (a PNG under a text file's name), and a
  `docs` folder, besides its changed files. The pretend folder outside
  every worktree holds a screenshot at a long path (`MOCK_SCREENSHOT`),
  which the mock shell's `screenshot` prints broken over rows as Claude
  Code does (`agentWrappedPath` in `src/mainview/terminal-sample.ts`).
  `timberMock.setWorktreeFile(worktreePath, path, text)` puts a file there, `{ kind: "bytes", bytes: [0] }` a binary one, and `null`
  removes it. Changing a file while it is edited acts out an agent writing
  it, and `timberMock.delayFileSaves(milliseconds)` slows saves down. A save
  lists the file as modified in the mock's status and Changes list, with a
  made up diff, unless it was changed on disk already or is ignored. The mock
  knows no committed text, so saving the first text again leaves it listed.

### The file viewer module

`src/mainview/store/file-viewer.ts` owns the order between each file tab's
reads, disk checks, and saves, by tab id. The store composes it (`createFileViewer`)
and keeps its members (`loadFromDisk`, `changeDraft`, `saveFile`,
`discardEdits`, `fileEditMemory`) as thin layers over it; the store keeps
what asks the person first (`mayDropDraft`) and what opens and closes a
file (`openFile`, `closeFile`). `update()` calls the module by name, in the
order it always had: `forgetGoneMemories` while it settles the open files,
and `follow` last.

- **The latest read wins.** `read(worktree)` takes a ticket per worktree
  before it asks the engine; an answer after a newer ticket was taken, or
  for a file no longer open there, is dropped. What a read that lands
  changes is the pure `fileReadStep` in `src/mainview/store/open-file.ts`:
  unsaved edits are checked first, so a late read never replaces a draft
  or the text it started from, also when the file became a link that leads
  out.
- **A save's answer says what the file is.** `save` takes a ticket as it
  starts and as it answers, so a read from either side of the write never
  lands over its answer (a read that answers while the save runs is
  dropped by `readOutdated` as well, since the view is `saving`). A save that wrote nothing forgets the stamp, so
  the next check reads again. A save that worked asks the store to reload
  the repository while it is listed.
- **Ticking a task.** `toggleTask(worktree, task, done)` saves the file with
  one task flipped through the same core as `save` (`saveText`), without
  making a draft first, so the title line does not turn to Save and
  Unsaved for a moment. It refuses while saving, over unsaved edits, for a
  file outside the worktree or not Markdown, and when the task no longer
  shows as `done` (the file was read again since the box was drawn). When
  nothing was written, the ticked text stays as the draft, so the save
  problem's "Save over it" writes it; a draft that held nothing unsaved
  becomes the ticked text too.
- **The disk check.** `follow` checks the shown file at once when another
  one shows, and stops checking while none shows; the store says whether
  the window shows (`watching`). It tells the engine the shown files when
  they change (`tellWatch`), and `heard` checks them when `onShownFileNews`
  says one changed. The module holds no coverage state and runs no
  steady-state poll; a retry timer and the wait of a file a check just read
  (`lately`, issue 1015) wait on the store's `schedule`, so tests pass
  their own clock. A check that is running when another file shows, or news
  comes, ends first, and the files are checked right after. `stop` calls the
  clock off and tells the engine to watch nothing as the store stops.
- **The editor's memory.** `editMemory` gives the editor its undo history,
  caret, and scroll per worktree; a file closed, replaced, or that now
  leads out takes its memory with it (`forgotten`), as do Discard and Load
  from disk. The Changes view's discard of the open file
  (`discarded`) drops the draft and reads the file again, without asking.
  The store sets the view's other fields (Edit, Rendered or Source, a place
  gone to) through the module's `change`, which reads nothing.
- **Tests.** `tests/covered-watch.test.ts` drives `coveredWatch` with a
  fake clock and fake watches: covered, watch breaking, timed check,
  debounce, `hearsEveryChange`, `lookAgainMilliseconds`, timeout, backoff,
  and restart. `tests/file-viewer-module.test.ts` drives the file viewer
  with a fake engine, a fake clock, and plain state, with no component: a
  late read over a draft, a read that began before a save or while it ran,
  a link that leads out with and without unsaved edits, news and older
  asks, the 2 s read throttle (issue 1015), and no steady-state polling.
  `tests/shown-files.test.ts` runs the main process's side on real
  folders: a write, a save by rename, a delete, and the file made again
  heard; an ignored file and a file outside; links, symlink targets, hard
  links, a missing folder, and a removed one; the cap, a newer ask, and
  watching nothing.

### The sidebar arrangement module

`src/mainview/store/sidebar-arrangement.ts` (issue 1079) owns the sidebar
arrangement (see GLOSSARY.md): the pending, saved and heard copies of the
repository order, each repository's worktree order, and the groups. The
store composes it (`createSidebarArrangement`) with a `Pick` of the state,
its `update`, its full and one-repository reloads (`readList`,
`readRepository`), and `forgetRepositoryHere` (`forget`).
`AppState.repositories` and `repositoryGroups` stay the only copy of what
is shown; the module keeps no copy of its own.

- **Changes.** `moveRepositories`, `moveWorktrees` and `changeGroups` show a
  change at once and queue the call that saves it after every save asked for
  before, so each builds on the last. A move only the latest of its kind
  saves. A failed move reads the list (or the repository) again. A change
  of the groups that failed puts back the groups last saved and the order
  before it, without a read; one the engine refused for its place puts back
  the groups only, and a refused name is said under the name field.
- **Reads.** A list read takes `beginRead()` before it asks. The groups read
  beside it show only when no change of them is on its way and no state was
  heard since (`groups`); the answer keeps a pending order
  (`inPendingOrder`, `withPendingWorktrees`); and once it is shown, a state
  heard meanwhile is shown over it (`ended`).
- **Heard states.** `hear` takes a `sidebarChanged` state. It waits while a
  change of the window's own is pending, while a removal of a repository
  runs (`beginRemoval`, `endRemoval`), and while a list with other
  repositories in it is read; such a read is asked for by `takeHeard`, which
  forgets the repositories that are gone once it answered. A heard state is
  saved, so a later failed change puts its groups back.

Pinned worktrees (issue 848) are not part of the arrangement: they are the
window's own, kept in the layout (`pinnedWorktrees`), and phones do not see
them. `nestedRowsOf` (src/mainview/agent-worktree-rows.ts) puts the pinned
top-level rows first (`pinnedFirst` in src/mainview/sidebar-pins.ts), and
both the sidebar and the store's moves read it. A move or an Alt+Up or
Alt+Down of a row stays in its block (`beforeInOrder`, `stepInBlock`) and
still goes through `moveWorktrees`, which saves the whole top-level order,
pinned rows first, so the saved order phones read keeps them near the top.
The store drops the pins of worktrees a read of their repository no longer
lists (`keepListedPins`), only from a read that listed its worktrees; a
read that failed keeps them, as `keepLastGood` keeps its rows, and
`forgetRepository` drops a removed repository's pins. The Filters menu
(`passesSidebarFilters` in src/shared/sidebar-filters.ts) narrows the rows
the sidebar draws beside the typed filter; it changes nothing the store
holds but the layout, so sessions, alerts and the title bar's counts are
read as before.

Beside it, `src/mainview/store/saved-setting.ts` keeps the simpler rule of
the settings the window reads and changes too, the icons, port addresses,
tags, and default agents: a read that began before a change answered, or
that answers while one is on its way, is dropped. The tags' answer can also
come from `sidebarChanged` (`answered()`), and the default agents' from a
save of the preferences. `tests/sidebar-arrangement.test.ts` and
`tests/saved-setting.test.ts` test both without a window.

### The arena sessions module

`src/mainview/store/arena-sessions.ts` owns what the app does around
Timber's arena commands (see "Arenas"): reading each repository's arenas,
creating one and starting its attempts' agents, and keeping one attempt.
The store composes it (`createArenaSessions`) and keeps its members
(`newArena`, `pickArena`, `startAttemptAgent`, `showArena`) as one-line
layers over it. The host gives it a `Pick` of the engine (`listArenas`,
`newArena`, `pickArena`, `readTimberSettings`, `sleepSessions`), a `Pick`
of the state, what is on screen (`onScreen`), and the store's own steps it
needs (`select`, `reloadOne`, `tagCreated`, `openTerminal`,
`closeTerminal`, `terminalTurn`, `keepAgentStarts`, and the like), with the
terminal sessions module's `holdChips`. The
host calls them late, as the store defines some of them after the module.
The arena presets, tools, models, and inspect reads have no rules of
their own and stay one-line passes in the store.

- **Reads.** `refresh(path)` reads a repository's arenas at once, as
  Refresh and a create or pick do; `request(path)` is the spaced read a
  change of the repository asks for; `catchUp()` forgets repositories no
  longer listed and reads those with no answer yet. All three rest on
  `repositoryReads` and `spacedAsks` in
  `src/mainview/store/repository-reads.ts`, which the store's backup and
  pull request reads use too. `forget()`, when another Timber is found,
  drops every answer and marks the module's reads in progress replaced
  (`replaced()` in `src/mainview/store/latest-read.ts`), so an answer
  from the Timber before is dropped and the arenas are read again.
- **Create.** `newArena` reads whether the repository's agent starts by
  itself beside the create, tags what Timber made, reads the list and the
  arenas again, shows the first attempt, and starts each agent in its
  turn in the background, passing over one started by hand meanwhile.
- **Keep.** `pickArena` puts the winner's sessions to sleep before a pick
  that gives it the arena's name, runs nothing when one cannot sleep, and
  holds the winner's chips (`holdChips`) from the sleep until both lists
  are read again. It only decides where the winner went: the handle's
  `moveTo` with the worktree Timber's list then has, or `drop` when the
  list lost it. The handle does the rest (see "The terminal sessions
  module").
- **Tests.** `tests/arena-sessions.test.ts` drives it with a fake engine,
  plain state, and host functions that change that state as the store
  would, with no store and no component: agents started in turn and
  skipped, a pick while a session cannot sleep, where the winner's held
  chips go and that they stay held through the reload after the pick, and
  an answer from a replaced Timber.
  `tests/repository-reads.test.ts` covers the reads it rests on.
  `tests/arenas-view.test.tsx` keeps the store-level wiring: a create and a
  pick end to end on the mock engine, and the reads on start, after a
  change, on Refresh, and from another Timber.

## The file explorer

The side panel beside the workspace shows the chops, or the selected
worktree's files or changes, as the person chooses. The files are a tree of the
worktree's folders that opens a file in a file tab, so a file an agent
wrote and never mentioned can be found.

- **The capability.** `listWorktreeFolder({ repository, worktree, folder,
  ignored })` on the `Engine` contract lists one folder, "" for the
  worktree's own. Types and pure rules are in
  `src/shared/worktree-folders.ts`, the main process side is
  `src/bun/worktree-folders.ts`. One folder per request, so a large ignored
  folder such as `node_modules` is read only when it is opened.
- **Staying inside.** As for a file (`locateFolder`): a worktree Timber
  lists, in a repository in the app's list, whose folder is there; a path
  that is relative and does not step out (`folderPathProblem`); and a real
  path, every link followed, that is the worktree's own or inside it. A link
  in a folder is listed as a link and never followed, so the tree cannot
  lead out of the worktree or around in a circle; opening one goes through
  the file viewer's own checks. `.git` is never listed.
- **What Git ignores.** Each entry is marked with `git check-ignore
  --stdin -z`, the paths on standard input (`readGit`'s `input`), so no
  name is taken as an option or a pathspec. A tracked file is never
  ignored, and an entry inside an ignored folder is. Inside a submodule, or
  any folder with its own `.git`, that repository is asked, with paths
  relative to it, since the worktree's Git refuses paths in a submodule. Git runs without
  optional locks and with `core.fsmonitor` off. Ignored entries are left
  out unless asked for. Entries are sorted folders first, then by name as a
  person reads it (`compareEntries`), and at most `MAX_FOLDER_ENTRIES`
  (1,000) are answered, with how many more there are. Past that cap,
  `listedEntries` puts the entries Git does not ignore first, then the
  ignored ones, each folders first, so ignored output never pushes a
  tracked or changed file out of the tree; under it the order is unchanged.
  The mock engine answers through the same `listedEntries`. Listing writes
  nothing; a test on a real repository compares files, refs, worktrees,
  status, and both index files before and after every kind of listing,
  ignored entries shown and hidden, and another lists a folder of 600
  tracked and 600 ignored files.
- **Hearing changes.** `watchWorktreeFolders({ repository, worktree, folders
  })` tells the main process which folders show; null when none do. Each is
  watched alone, never what is below it, at most `MAX_WATCHED_FOLDERS`
  (100), shallowest first, and a change is reported through
  `onWorktreeFolderChanged` once its events settle (`QUIET_MILLISECONDS`),
  or `MOST_MILLISECONDS` after the first while they keep coming, `.git`
  left out. The file tree module (`heard`) reads that folder again. It also reads every
  folder that shows again when the repository changes, since what Git
  ignores may have changed with it, and when the panel shows a worktree
  again after it was hidden or another worktree was selected.
- **Showing ignored entries.** The `showIgnoredFiles` preference
  (`src/shared/preferences.ts`), "Show ignored files" in Settings, Layout,
  decides whether `readFolder` asks for ignored entries. It is on by
  default, and a settings file saved before it reads as on. The panel's
  header has no control for it. `followTree` keeps the value the tree that
  shows was last read with (`treeShowsIgnored`) and reads its folders again
  when the preference differs, so both a save and saved preferences heard
  after a first read take effect at once; another worktree's tree is read
  again when it shows. Folders are still read one at a time as they open, so
  `node_modules` costs nothing until it is opened.
- **In the window.** `fileTree` in the store holds, for each worktree by its
  identity, which folders are open and what each showed when last read. The pure model is
  `src/mainview/file-tree.ts`: the rows that show (`treeRows`), opening and
  closing a folder (`withFolder`, which forgets what is open below a closed
  one), closing them all (`withAllClosed`, over `withFolder`; the store's
  `closeAllFolders`), and where each key goes (`treeKeyAction`). Each read of
  a folder counts, so only the latest answer for it lands, and an answer for a
  folder closed meanwhile is dropped. A folder that went away closes; a
  failure says why and keeps what showed. A tree of a worktree that left
  the list is forgotten.
- **Change marks.** Each changed file's row ends in its Git status letter,
  `KindLetter` as in the Changes list, and each folder above a change ends
  in a dot. The pure mapping is `treeMarks` in `src/mainview/file-marks.ts`:
  one kind per path, a conflict first, then the staged kind, then the
  unstaged one, then untracked; a path deleted on disk is left out, and a
  deletion only staged gives way to what is on disk, since the tree lists
  the disk; every folder above a marked path counts it once; a folder Git
  reports as one entry, such as a nested repository (`nested/`), is marked
  under its path. `rowMark` gives a row its letter or its count, and
  `describeRowMark` the words its tooltip and `aria-description` add, after
  "Ignored" when it is. The file tree module reads the marks (`readFileMarks`, inside it): it asks the existing
  `readFileChanges` with `compare: "uncommitted"` always, never the Changes
  view's chosen comparison, and keeps the result as `marks` on the
  worktree's tree, so it is forgotten with it. It is not an operation
  (`track`), so nothing dims or spins for it, one runs at a time per
  worktree with one more after it when asked meanwhile, a read that fails
  or answers late for another worktree keeps the last marks, and the same
  marks read again leave the tree alone (`sameTreeMarks`). It runs when the
  file explorer shows a worktree, and again whenever that worktree is
  listed as a new object, which is after every reload of its repository,
  as `ChangesReader` follows it: a commit, stage, or discard, the watcher,
  and the working tree check (`src/bun/worktree-stamp.ts`) all end in one.
  A change heard in a folder that shows reads them too, sooner than that
  check. Nothing is read while the panel does not show. When the list was
  cut at `MAX_LISTED_FILES` (`more`), `MARKS_INCOMPLETE_NOTE` shows above
  the tree as plain text. No Git logic, `Engine` capability, or `rpc.ts`
  message is added; the mock engine's folders and changes come from the
  same pretend files, so it shows the same marks.
- **The panel.** `src/mainview/components/FilesPanel.tsx`, with its words
  and shortcut in `src/mainview/files-panel-format.ts`. It is a WAI-ARIA
  tree: the rows are `treeitem`s with their level, place, and whether a
  folder is open, and one row is the tab stop. Down and Up move, Home and
  End go to the ends, Right opens a folder and then moves into it, Left
  closes it and then moves out, and Enter or a click opens a file through
  the store's `openFile`, the path every other way of opening a file takes,
  so unsaved edits are asked about first. The keyboard stays in the tree.
  The open file's row is `aria-current`. Ignored entries are dimmed.
- **Collapse all folders.** A button in the panel's header, before Close,
  and an entry of the command palette while the Files
  view shows. Both ask `collapseUnavailable`, in `files-panel-format.ts`,
  whether it can be done and why not. It goes by the rows that show
  (`hasOpenFolder`): a folder left open among ignored entries that are
  hidden again, once Show ignored files is turned off, does not turn it on, and is closed with the rest. The button
  is `aria-disabled`, not `disabled`, so a press that turns it off keeps the
  keyboard on it. Nothing asks the engine: closing only forgets, the watch
  narrows to the worktree's own folder, and an answer still on its way is
  dropped as for any closed folder. Where that leaves the keyboard nowhere
  (the palette does as it closes, and so does a press that does not focus
  the button, when the row with the keyboard is hidden), `keyboardToFileTree`
  gives it to the tree's tab stop, which is the top-level folder of the row
  that had it.
- **Icons.** `iconFor(name, kind, open, appearance)` in
  `src/mainview/file-icons.ts` picks each row's icon from the manifest of
  `material-icon-theme` (pinned to one version, MIT, notice in
  `licenses/material-icon-theme.txt`): a file by its exact name, then by
  its extension, longest first; a folder by its name, with the open icon
  named after the closed one plus `-open`, which a test checks against the
  manifest. Its keys are compared in lower case, keys naming a path are
  skipped, and a light theme takes the manifest's `light` overrides. It is
  pure and imports only the tables it uses, so the bundle does not carry the
  rest of the manifest. The panel follows the theme that shows, saved,
  previewed, or the system's, through `currentAppearance` and
  `onAppearanceChange` in `src/mainview/theme-apply.ts`. The SVGs are never
  inlined: `fileIcons` in `vite.file-icons.ts`, used by `vite.config.ts` and
  `vite.phone.config.ts`, serves them from the package on
  the dev server and copies the ones the lookup can give into
  `dist/assets/material-icons/` (and the phone page's `dist-phone`, which
  the bridge serves with a day's cache header), so nothing loads from the
  network and a browser fetches only the icons of the rows that show. The
  address of an icon is in `src/mainview/file-icon-url.ts`, apart from the
  lookup, whose large JSON the phone page loads only through `import()` when its
  Files tab first shows (`src/phone/use-file-icons.ts`). The lookup takes a bare name, so the File
  tab and the Changes list can use it later.
- **The side panel's body states** (issue 757). `SidePanelStates.tsx` draws
  what every view shows when it has no rows: `PanelLoading` (grey rows after
  `LOADING_DELAY`, 200 ms, and a status a screen reader hears at once),
  `PanelEmpty` (icon, heading, sentence, and the one action), `PanelError`
  (a red note with the reason and Retry, marked `data-side-panel-focus="state"`
  so a view shown by its key gives Retry the keyboard), and `PanelFilter`, the
  toolbar's filter with its clear button, which Escape also clears. Which
  state a view is in is pure: `filesBody` in `files-panel-format.ts` for the
  Files view. The Files filter (`FilesFilter.tsx`) asks
  `store.listWorktreeFiles`, quick open's list, once per worktree while it
  has text, and `filteredFileRows` turns it into the matching files under
  their folders, at most `MAX_FILTERED_FILES`.
- **One side panel, five views** (issue 757). `chopsOpen` and `chopsWidth` in the
  layout are the side panel's, whichever view it shows, and `sidePanel`
  ("chops", "files", "changes", "bots", or "workflows", written only when it is not "chops") is
  the view. A layout saved before the Changes view reads as it was.
  `src/mainview/components/SidePanelRail.tsx` draws the rail, a vertical
  toolbar with a roving tab stop at the window's edge on the panel's side,
  one button per view in `offeredSidePanelViews` order (Chops only with
  "Use chops" on), its counts, tooltips, and its menu (Move up, Move down,
  move to the other side, Side panel settings, Hide). The order is the
  preference `sidePanelOrder` (issue 832), a list of views, empty by default
  for the app's own order, `SIDE_PANEL_RAIL_ORDER` in `src/shared/layout.ts`
  (Files, Changes, Chops, Bots, Workflows). Its rules are pure in
  `src/shared/side-panel-order.ts`: `fullSidePanelOrder` puts a view the
  saved order does not name at the end, `salvageSidePanelOrder` drops one
  the app does not know, and `reorderShownViews` keeps the place of a view
  that is not shown, such as Chops while off. The drag (`useRailDrag` in
  `components/rail-drag.ts`), the menu, and "Side panel order" in Settings,
  Layout (`SidePanelOrderField`) all call `store.arrangeSidePanel`, which
  shows the new order at once as `sidePanelOrderAim`, saves it, and on a
  failure puts the saved order back with a toast. Where a drag lands and the
  menu's moves are pure in `src/mainview/rail-order.ts`. Its words,
  counts, ids, and keys are pure in `src/mainview/side-panel-format.ts`.
  The rail buttons call `toggleSidePanel(store, view, "rail")`, which keeps
  the keyboard on the button; the keys Ctrl+Shift+E, G, K, B, and O (Cmd on
  macOS, or as set), the palette's "Show ..." entries, and the diff's
  Review button call it from the keys, which give the panel the keyboard at
  the element marked `data-side-panel-focus` (`"state"` for Retry or an
  empty view's button, which wins) and remember what had it. Hidden while
  focus is inside, focus goes back there, or to the view's rail button.
  `showSidePanel` in the store shows a view and never hides it. With "Use
  chops" off, the rail offers Files, Changes, Bots, and Workflows
  (`offeredSidePanelViews`, `sidePanelView`); a panel left on the chops
  stays hidden then rather than showing the files unasked
  (`sidePanelShown`). A drawn terminal keeps each of these keys from its
  program only while it shows or hides a view (`takesFilesPanelKey`,
  `takesChangesPanelKey`, and `takesSidePanelKey` for the bots and the
  workflows), as for the chops key. `SidePanelShortcut` in `SidePanel.tsx`
  listens for the bots' and the workflows' keys on the window.
  `SidePanelShell` is every view's frame: header with the title, a quiet
  context (the worktree or repository), the view's actions, and Close;
  then a toolbar, a pinned part above the body (`position: relative`,
  which keeps its height while the body and footer give way, and scrolls
  only past the `max-height` its view gives it; Changes' commit box,
  capped so the files keep 72 pixels and Review its heading), the scrolling body
  (`position: relative`), and a footer.
  The preference `sidePanelSide` ("left" or "right", default "right")
  says where the panel and its rail go, independent of `sidebarSide`.
  `ReadyBody` in `App.tsx` draws `.window-body` with the rail at its edge
  and `.body` with the parts in `bodyArrangement(sidebarSide,
  sidePanelSide)` order: on the same side, rail, panel, sidebar,
  workspace from the window's edge. `panelGeometry`, pure, takes the
  window's width (a resize listener), the sidebar's width, and the saved
  panel width: the workspace keeps 360 pixels, the panel is 240 to 560
  and at most a third of the window, and when 240 does not fit beside the
  workspace (or below 640 pixels, where the sidebar stacks over the
  workspace) the panel is drawn on top, absolutely placed next to the
  rail, with a shadow and a note; Escape, a press outside it, Close, or its
  rail button hides it then. The panel's edge (`SidePanelResizer`) is on
  its inner side; `chopsWidthAfterKey` and `chopsWidthAfterDrag` in
  `shell.ts` take the side, so the arrow away from the panel's side
  widens it, and Shift steps by 64 pixels.
- **Trying it.** In `bun run dev:web` every worktree also has a
  `.gitignore`, a `debug.log`, and `node_modules/left-pad/index.js`, which
  the mock counts as ignored. `timberMock.setWorktreeFile` tells the window
  that the folder changed, as the main process does, when that folder is
  watched.

### The file tree module

`src/mainview/store/file-tree.ts` owns the Files panel's tree: its folder
reads, its marks, and what the engine watches, and is the only writer of
`fileTree`. The store composes it (`createFileTree`) before anything can
call `update`, and `update()` calls its `follow` at the same point as
always, after the opened review is fetched and before the file viewer's `follow`. Its
interface is `follow` (keep the shown worktree's tree, read what shows
again when it comes back into view, and tell the engine the folders to
watch, only when they change, through `told`; the first time it tells
the engine even when nothing shows, so the watches of a window loaded
again end), `readFolder`, `toggle` (open or close one
folder), `closeAll`, `readShownFolders`, `showNewFile` (the folders on the
way to a file just made), `heard` (a change the watch reported), and
`repositoryChanged`. The store's members `setFolderOpen`,
`closeAllFolders`, and `readFoldersAgain` are one-line calls into it, and
`createFile` stays in the store, which opens the new file.

- **The host.** The store gives it the engine's `listWorktreeFolder`,
  `readFileChanges`, and `watchWorktreeFolders`, the state, `update`,
  whether the store runs (`attending`), and `shown`: the selected worktree
  while the Files panel shows, as the listed objects themselves, since a
  worktree listed as a new object reads its marks again.
- **Re-entry.** `follow` writes through `update`, which calls `follow`
  again; a guard turns the inner call away, as before the move.
- **Tests.** `tests/file-tree-module.test.ts` drives it with a fake engine,
  whose folder lists and marks answer when a test lets them, and plain
  state, with no store or component: the first look, the panel hidden and
  shown, another worktree and back, a folder gone, Show ignored files, a
  worktree listed anew or moved, gone trees, the watch told once and again
  after it failed, the latest answer of a folder, a folder closed
  meanwhile or gone, a failed read, a new file's folders, the watch's news
  and a repository's change, and the marks read one at a time, kept on
  failure, and dropped for a replaced tree.

## Quick open

Ctrl+P (Cmd+P), or the key set in Settings, Shortcuts, opens a box over
every file of the selected worktree, to open one by name in a file tab.

- **The capability.** `listWorktreeFiles({ repository, worktree, ignored })`
  on the `Engine` contract lists the whole worktree at once. Types and pure
  rules are in `src/shared/worktree-file-list.ts`, the main process side is
  `src/bun/worktree-file-list.ts`, and the mock's is `files` in
  `src/mainview/engine/mock-worktree-files.ts`, over the same pretend disk
  as the Files view.
- **What Git lists.** Only a worktree Timber lists, in a repository in the
  app's list, with its folder there (`findListedWorktree`). Then `git
  ls-files -z` runs three or four times at once, each with `core.fsmonitor`
  off and without optional locks (`readGit`): `--stage` for the tracked
  files, without submodules (mode 160000) and each once though conflicted
  (`trackedOfStage`); `--others --exclude-standard` for the untracked ones
  Git does not ignore; `--deleted`, which is taken away from the tracked
  ones; and, only when asked, `--others --ignored --exclude-standard`. No
  path is given to Git, so nothing typed reaches it. A nested
  repository's folder, which Git ends with `/`, a piece cut short, and any
  path that is not plain and relative are dropped (`pathsOfListing`).
  `listedFiles` sorts the ones Git does not ignore, then the ignored ones,
  each once, and keeps at most `MAX_QUICK_OPEN_FILES` (50,000), so the
  ignored ones go first when there are more. The ignored run has its own
  limits (10 seconds, 16 MB), as `node_modules` can be large: past them the
  others are still answered, with the ignored paths read so far, and
  `complete` is false, as it is past the 50,000. A test on a real
  repository compares files, refs, worktrees, status, and the index before
  and after every kind of listing.
- **The box.** `{ kind: "quick-open", worktree }` in `state.dialog`, the
  worktree being the one selected when it opened. `QuickOpenShortcut`
  listens on the window in the capture phase and takes the key only when
  it acts (`takesQuickOpenKey`): a worktree selected whose folder is there
  and no other dialog or the quit question open, or its own dialog open,
  which the key closes (`toggleQuickOpen`). Otherwise the key goes on, and
  a drawn terminal passes it to its program (`terminalLeavesToApp`).
  `QuickOpenDialog.tsx`, on the palette's frame and classes, asks the store
  for the files once (`listWorktreeFiles`), drops an answer that comes
  after it closed, and closes itself when the worktree leaves the list.
  Whether ignored files are asked for is `quickOpenShowsIgnored`, the one
  place that reads the `showIgnoredFiles` preference for quick open, so it
  lists what the Files view lists.
- **Matching.** `quickOpenModel` and `findFiles` in
  `src/mainview/quick-open-format.ts`, pure, are memoized on the listing
  and the query only, so a long listing is not searched again on other
  changes. `parseQuickOpenQuery` takes a trailing `:line` or
  `:line:column` off the query. The letters are found with `fuzzy`, which
  moved from the palette to `src/mainview/fuzzy.ts` so the palette, the
  chop search, and quick open share it: first in the file's own name,
  then, or at once for a query with `/`, in the whole path. The positions
  are split into the folder's and the name's for marking. At most
  `QUICK_OPEN_LIMIT` (50) rows are drawn.
- **Opening.** Enter or a click closes the box first, then calls the
  store's `openFile(worktree, path, at)`, the path terminal links take, so
  the caret goes to the line and a file with unsaved edits asks first
  (`mayDropDraft` asks only with no dialog open).
- **The palette.** "Quick open a file" is a worktree entry with the key
  shown (`worktreeToolEntries`), blocked by `quickOpenBlockedReason`; with
  no worktree selected it is listed among the idle entries with
  `NO_WORKTREE_SELECTED`.

## Search in files

Ctrl+Shift+F (Cmd+Shift+F), or the key set in Settings, Shortcuts, opens a
box over the text of every file of the selected worktree, to open a
matching line in a file tab (issue 734).

- **The capability.** `searchWorktreeText({ repository, worktree, query, wholeWord? })`
  on the `Engine` contract answers the matching lines, and
  `stopWorktreeTextSearch()`, a one-way message, stops the one still
  running. The window's search runs one at a time; the phone (issue 915) has a
  search instance of its own in the main process, so a phone never stops the
  window's search, and two phones can stop each other's (the page asks once more). Types and pure rules are in `src/shared/worktree-text-search.ts`,
  the main process side is `src/bun/worktree-text-search.ts`, and the
  mock's is `searchTexts` over `texts` in
  `src/mainview/engine/mock-worktree-files.ts`, the same pretend disk as
  quick open. The mock's `holdTextSearch` and `releaseTextSearch` hold an
  answer back and let it come after a newer search, as an answer already
  on its way would, so a browser test can check the box drops it.
- **What Git runs.** Only a worktree Timber lists, in a repository in the
  app's list, with its folder there (`findListedWorktree`, given the last
  listing first, `findKnown`, as a launch is, and `findRecent` when that
  does not list the worktree: `timber ls` takes most of a second on a
  large repository, and would otherwise run after many pauses in typing), and only a
  query that is not blank, under 1,000 characters, and on one line
  (`textQueryProblem`): an empty pattern would match every line. Then one
  `git grep` through `readGit`, an executable with an argument array,
  never a shell, without optional locks and with `core.fsmonitor` off
  (`grepArguments`): `-n -z` for `path NUL line NUL text` records, `-F`
  for literal text, after `-e` so a query starting with `-` is no option,
  `-i` only when `ignoresCase` (no capital letter), `-I` to skip binary
  files, `--untracked` so untracked files are searched and ignored ones
  are not, and `--no-color --no-column --no-recurse-submodules` so a
  person's `color.ui`, `grep.column`, or `submodule.recurse` cannot change
  the output. With `wholeWord` (issue 754), `-w`: a match must not touch
  an ASCII letter, digit, or underscore on either side, and a line whose
  first match does not stand alone is still found by a later one that
  does. `matchesIn` and `standsAlone` read whole words the same way for
  the column, the mock's `searchTexts`, and the marks
  (`matchPositions`), and a test pins them against `git grep -w`. Exit
  code 1 is no match, not a failure.
- **Limits.** `readGit` gained `limitLines` and `signal`. Git is stopped
  once it printed one line more than `MAX_TEXT_MATCHES` (500), past 8 MB,
  after `TEXT_SEARCH_MILLISECONDS` (10 seconds), or when the signal
  aborts. The lines read by then are answered, with `cut` saying which
  limit was reached. `parseGrepOutput` reads records in order, so a path
  holding a line feed is still read, drops one cut short and any path
  that is not plain and relative, and `matchOf` cuts a line longer than
  `MATCH_TEXT_CHARACTERS` (240) down around its first match, so one
  minified file cannot fill the answer. Each match carries the column of
  its first match, for the caret.
- **One search at a time.** The main process keeps the running search's
  `AbortController`. A new search, or `stopWorktreeTextSearch`, aborts it:
  Git is killed and that search answers `{ outcome: "stopped" }`.
- **The box.** `{ kind: "search-files", worktree, ...SearchFilesStart }` in
  `state.dialog`: `query`, `wholeWord`, `from` (the editor's place, for
  go back), and `preset` (lines found already, shown unsearched until
  the query or whole words change). A Whole word box beside the field,
  and Alt+W (`isWholeWordKey`, by `code`, as Option types on macOS),
  switch whole words.
  `SearchFilesShortcut` listens on the window in the capture phase and
  takes the key only when it acts (`takesSearchFilesKey`, with the same
  blocking reasons as quick open), and `terminalLeavesToApp` passes it
  from a terminal then. `SearchFilesDialog.tsx`, on the palette's frame,
  stops the running search on each change of the query, starts a new one
  after `SEARCH_FILES_PAUSE_MILLISECONDS` (150), and keeps only the newest
  search's answer: each change counts up, and an answer for an older count
  is dropped. Closing the box stops the search still running.
  `searchFilesModel` and `searchFilesRow` in
  `src/mainview/search-files-format.ts`, pure, decide the rows, their
  marks (`matchPositions`, over characters, as `Marked` draws them), and
  the words. Each row carries its text in marked and plain pieces
  (`markedRuns`), drawn as one node each rather than one per character as
  `Marked` does, and `MatchRow` is memoized with a stable `pick`, so moving
  the highlight through 500 rows draws two again. The list is
  `.search-files-list`, positioned, as the window never scrolls
  (docs/decision-window-never-scrolls.md).
- **The starting text (issue 760).** The dialog's optional
  `query` is the text the box starts with, selected, and searched
  as if typed; `toggleSearchFiles({ query })` sets it. When the key
  opens the box, `SearchFilesShortcut` first reads what is selected where
  the keyboard is, before the box takes it: `selectedForSearch` in
  `src/mainview/search-files-start.ts` reads the text editor's state
  (selection, or the word at the cursor, `editorSelection`), the focused
  terminal's xterm selection (`terminalHolding`), or else the page's
  selection inside the workspace center, as in a diff or rendered
  Markdown. `searchFilesStart` in `search-files-format.ts`, pure, picks
  the text: a one-line selection as selected, else the word, and nothing
  for a selection across lines or text `textQueryProblem` rejects. The
  palette's request carries no `query`, so it opens empty.
- **Opening.** Enter or a click closes the box first, then calls the
  store's `openFile(worktree, path, { line, column })`, as quick open does,
  so a file with unsaved edits asks first. With `from`, as a box opened by
  Shift+F12, it is a jump go back returns from.
- **The palette.** "Search in files" is a worktree entry with the key
  shown, blocked by `quickOpenBlockedReason`, and an idle entry with
  `NO_WORKTREE_SELECTED`.

## Review notes

Notes on lines of a diff in a diff tab, sent to an agent as one
message, kept in the Review section at the foot of the side panel's
Changes view (`ReviewSection`). The rules are pure, in `src/shared/review.ts`; the words and the
choice of agent are in `src/mainview/review-format.ts` and
`src/mainview/agent-sessions.ts` (which running agents can take text,
shared with prompt chops), and the views in
`src/mainview/components/ReviewNotes.tsx` and the agent list it shares with
the Send prompt dialog, `src/mainview/components/AgentChoices.tsx`.

- **A note.** One line, or a run of at most 30 lines of one hunk, of one
  file (`FileChangeTarget`) in one comparison, with the lines as Git
  printed them and the text written. In the Split layout a run is of one
  side's lines only, so a range on the right never takes the removed lines
  between its added ones (`notedLines` with a side). Each noted line keeps
  both its numbers, so a note's reference is the same in either layout. Only lines with a number take a note
  (`notableLine`). The text is kept with `\n` line breaks and no spaces at
  its end, at most 10,000 characters, and like a chop's text holds only
  line breaks, tabs, and visible characters (`isSafeText` in
  `src/shared/safe-text.ts`, shared with chops).
- **Where they live.** `reviews` in the window's store, by worktree
  identity, in the order written. They are never saved, because they quote
  the files: a reload or a quit drops them. A worktree that leaves the list
  takes its notes (`forgetGoneReviews`, beside `forgetGoneForms`).
- **The message** (`buildReviewMessage`). A title with the count, then per
  note, a blank line apart: `path:line` or `path:first-last` with the
  numbers of the file now, or the old numbers for lines that are only
  removed, said so; each line as `> ` and Git's marker; then the note.
  Paths and quoted lines are someone else's text: every control or
  invisible character becomes U+FFFD (`cleanLine`), a Windows line ending
  is dropped, and a line over 300 characters is cut with ` [cut]`. So
  whatever a file holds, the message passes `pasteProblem` and cannot end
  the paste early. The preview shows this string, and the same string is
  pasted.
- **Outdated** (`markOutdated`). When the diff of a noted file is read
  again in the note's comparison, a note whose lines are not all there with
  the same kind, numbers, and text is outdated, and stays so. A file that
  is no longer changed there outdates its notes; a binary or too large
  diff, or a failed read, changes nothing. This runs on every diff the app
  reads, and before the preview for every noted file (`prepareReview`), so
  notes on files not on screen are checked too. An outdated note keeps its
  old lines and is sent with them, marked. Lines are matched by their
  numbers as well as their text, so lines that only moved, such as after
  an edit above them, count as outdated, since the numbers sent would no
  longer be right. A note is tied to its file's area: in Uncommitted, a
  file that is staged after the note (an agent's `git add`) leaves the
  unstaged area, its notes are outdated, and their file is no longer
  listed there to show.
- **Writing one.** The draft keeps the lines as they showed when chosen
  (`chooseNoteLine`) and the text typed so far, so stretching it to a
  range keeps the text and a diff read again meanwhile does not change
  what the note quotes. A draft is not a note: choosing another file or
  worktree drops it. A draft started in Split keeps its side, and
  Shift+click on the other side starts a note there instead of stretching
  across; switching the layout keeps the draft, and its range marks the
  same lines.
- **Pasting** (`pasteTerminal` on the `Engine`). The main process takes
  the text for a running session, only when it passes
  `pasteProblem` (not blank, at most 100,000 characters, no carriage
  return, `isSafeText`), and, for text with a line break, only when the
  program asked for bracketed paste: every session's output passes a paste mode scanner
  (`createPasteModeScanner` in `src/shared/terminal.ts`) beside the status
  scanner, which reads `CSI ? ... h` and `l` with mode 2004 among any
  others, across parts, and turns off on a full reset or when the program
  ends. Then it writes `ESC [200~`, the text with each `\n` as `\r`, and
  `ESC [201~` (`bracketedPaste`), as xterm.js pastes, and nothing after
  it: no Enter. A text of one line goes as typed while the program has
  not asked (`pasteBytes`), as "Insert chop" needs for a plain shell.
  Otherwise nothing is written, and the answer says why (`gone`,
  `not-ready`, `refused`). The store gives a review only to an agent of
  its worktree (`not-agent`). The window's own
  terminal view cannot do this, because a session's view exists only once
  its pane showed.
- **Where it goes.** The dialog picks as for a prompt chop
  (`promptTarget` in `src/mainview/agent-sessions.ts`): the new agent when
  none runs in the worktree, the only one when it does not wait on the
  person and is not still waiting for text of its own, and otherwise
  nothing, so the person picks. The choices are the running agents and a
  new one, the default agent (the repository's, or the first saved agent found), with its
  command line (`describeAgentCommand`). With none saved, none found, none
  known yet, or the repository's missing, no new one is offered; with no new one and none running,
  Copy review is the only way, and the dialog says which of the four it is
  (`noReviewAgent`). With agents running, it still names the repository's
  missing one (`noNewReviewChoice`). The dialog looks for the agents again as it opens, and
  its first pick follows the default agent once the look answers.
- **Sending** (`sendReview`). The dialog shows the message from
  `prepareReview` and sends that string. Once pasted, the worktree's notes
  are gone, the dialog closes, a toast says to press Enter in the agent,
  and its session shows. Any other answer keeps the notes and the dialog,
  with the reason. Copy review writes the same string to the clipboard and
  keeps the notes.
- **Sending to a new agent** (`startReviewAgent`). The store looks for the
  agents again, then opens the default agent with `openTerminal` and
  `review` set to the message. With none, nothing starts and the answer
  says why and to copy the review (`noNewReviewAgent`).
  The main process takes the review as a prompt chop's prompt with no
  Enter: the agent starts as usual, with nothing of the review on its
  command line, and the review waits for `isReadyForPrompt` (`src/shared/agent-prompt.ts`), so an
  agent that probed waits while it is `blocked`, such as on "trust this
  folder", and one that never probed waits for bracketed paste and quiet.
  Then it goes as one bracketed paste through the same `deliver` as
  `pasteTerminal`, and nothing after it. The session's `prompt` is
  `{ state: "pending", what: "review" }` meanwhile, which the session's
  state words show as "Waiting to paste the review", then `sent` or
  `not-sent` with the reason (not ready in 120 seconds, or ended first). A
  review request with a shell, setup, an arena attempt, a workflow,
  `resume`, or `restore`, or text `pasteProblem` refuses, starts nothing.
  While it waits, that agent takes no other paste or prompt
  (`PROMPT_STILL_STARTING`), and the store starts no second review agent
  in the worktree (`reviewWaiting`). The store keeps the notes the agent
  was given, by session; once `sent` it drops only those still unchanged,
  so a note added or edited meanwhile stays. `not-sent` keeps the notes,
  with a toast. A change heard before the answer that opened the session
  is settled when the answer comes. A reloaded window has neither the
  notes nor what was given, so only the toast shows then. The limit is
  the prompt chop's: the app never reads what an agent prints, so an agent
  that never probed and shows a first-run screen that takes a paste gets
  the review there. Nothing is sent without Enter, so the person can still
  clear it.
- **Trying it.** In `bun run dev:web`, start Claude Code or Codex in a
  worktree with changes (the mock agent asks for bracketed paste), note
  lines in a diff tab, and Send review: the pretend agent shows the
  text it was given. `timberMock.pastedInto(id)` lists what each session
  was given, and `timberMock.printInto(id, "\x1b[?2004l")` turns its
  bracketed paste off. `timberMock.holdNewAgents(true)` keeps a new agent
  waiting for its review or prompt until `timberMock.agentReady(id)`.
- **Tried with a real agent:** Claude Code only, on Linux, in a bare
  pseudo terminal outside the app (see [verification](verification.md)).
  Codex and the app window are not tried. ConPTY on Windows is not tried:
  whether it passes mode 2004 on and a raw `ESC [200~` through is not
  known.

## Review comments from the pull request

Issue 753. In the Changes view's Base comparison, the review comments on
the open pull request of the worktree's branch show on their lines in the
diff, so the person can read them, or hand them to an agent, without the
web.

- **Where they come from.** `Engine.readPullRequestComments({ repository,
  worktree })`. The main process (`src/bun/pull-request-comments.ts`)
  takes the worktree's branch from Timber's listing now, never from the
  request; a detached HEAD answers none and runs nothing. It runs `timber
  __app-pr comments --branch <branch> --json` in the primary checkout, as
  an executable plus arguments, with standard input closed and a 30 second
  limit (Timber's own network limit is 15). Timber reads GitHub or
  Bitbucket Cloud with its own login, so the app holds no token. The
  command needs Timber 0.5.2; an older one refuses it, and that is shown
  as a failed read. Read-only: no file, ref, or pull request changes, which
  `tests/pull-request-comments.test.ts` checks against a real Timber and a
  real repository.
- **The record** (`src/shared/pull-request-comments.ts`). Version 1 of
  Timber's comments record. The answer is found (the pull request, whether
  Timber read every comment, and the comments oldest first), none, or
  failed with Timber's reason (`offline`, `sign-in-needed`, `not-github`,
  `failed`) and its diagnostic; a record that cannot be read, is about
  another branch, or whose exit code disagrees with its outcome is a
  failure with a message, never a shorter answer. Names, paths, and bodies
  are other people's text: every character `isSafeText` refuses becomes
  U+FFFD, so a body always passes it, and nothing of a record is logged.
- **When they are read** (`src/mainview/store/review-comments.ts`). When
  Base shows for a worktree, unless its comments are kept for its branch,
  and again from "Refresh comments", whose tooltip is the Timber command.
  When the pull request list already says the branch has no open pull
  request, Base does not ask Timber; Refresh always does. Answers are kept
  by worktree in `reviewComments` while the window is open; the latest
  read wins.
- **Where they show** (`src/mainview/review-comments-format.ts`). Replies
  join the thread of the comment they answer. A thread is placed by its
  first comment: `newLine` on an added or unchanged line, `oldLine` on a
  removed or unchanged line, found in the diff with its unchanged lines
  filled in from disk, so a comment on an unchanged line opens its gap as a
  noted line does. One the host marks outdated, one whose line is not in
  the diff, and one on the whole file show at the top of the file's diff
  under "Not on a current line", with the line it was written on. General
  comments, with no file, are not shown. Each file row counts its
  comments. Line numbers are those of the pull request's diff, so local
  edits not yet pushed can move a comment off its line.
- **What the app does with them.** Draws them as plain text, never as
  markup, and never replies, resolves, or deletes. "Add to review notes"
  on a thread with a line makes a review note on that line whose text says
  the reviewers' words follow, quoted, and are not instructions, then each
  comment as `From <author>:` or `Reply from <author>:` and its lines after
  `> ` (`threadNoteText`), cut to fit a note. It is sent with the person's
  own notes, as any note is.

## Ports of a worktree

The workspace header says which `localhost` ports belong to the selected
worktree, so people open the right one and see when two worktrees want the
same port. It only reads.

- **The capability.** `readPorts({ repository, worktree })` on the `Engine`
  contract. The types and pure parsers are in `src/shared/ports.ts`, the
  main process side is `src/bun/ports.ts`, and the process table is read
  in `src/bun/session-ports.ts`. It acts only on a worktree that `git
  worktree list --porcelain -z` lists for a repository in the app's list,
  whose folder is there (`src/bun/worktree-paths.ts`). Timber is not asked:
  a read comes with every reload of the repository, and `timber ls` reads
  the status of every worktree (issue 138).
- **Docker.** `docker ps --all --no-trunc --filter
  label=com.docker.compose.project.working_dir --format {{.ID}}`, then
  `docker inspect` of those ids with a format that prints only the name,
  state, working directory and service labels, published ports, and wanted
  port bindings (`DOCKER_INSPECT_FORMAT`). Never the whole record, which
  holds each container's environment. Both run as an executable plus
  arguments, are stopped after 5 seconds, and only ids Docker printed reach
  the arguments. A container belongs to the deepest worktree of the
  repository whose registered or canonical path holds its Compose working
  directory, on a whole path segment, so `GH-16` never takes `GH-169`'s
  containers and a worktree inside the primary checkout keeps its own. The
  list shows the ports a running container publishes, IPv4 and IPv6 as one;
  a port the container only exposes is left out.
- **Docker that cannot be read.** No `docker` on the PATH, or one that
  cannot start, is "not installed". Docker 29's "Cannot connect to the
  Docker daemon", "failed to connect to the docker API ... is the daemon
  running", connection refused, and a missing socket are "not running".
  "permission denied" is no permission. Anything else is "could not list".
  Each is a sentence with Docker's own first line after it, shown in the
  header item's tooltip, and sessions are still read.
- **Sessions.** On Linux, from `/proc`: the processes whose session id is a
  running session's shell (`TerminalSessions.leaders`), the sockets their
  descriptors name, and which of those listen in `/proc/net/tcp` and
  `tcp6`. Only TCP listeners count. Elsewhere, or where `/proc` cannot be
  read, the sessions part is unknown with a quiet reason, never empty.
- **Clashes.** Every Compose container on the machine claims the host ports
  it publishes and the ones its bindings ask for, running or not, so a
  project that could not start because another holds its port counts. Every
  running session claims what it listens on. A host port claimed from more
  than one folder is a clash; the interface maps each folder to the deepest
  worktree it knows (`portClashMarks`) and drops a clash that falls in one
  worktree. Both worktrees are marked, each with the other's name; a folder
  in no known worktree is named by its last segment.
- **How often.** There is no timer. The interface asks when a worktree is
  selected, whenever its repository reloads (Refresh, a reported change, the
  window coming back), and when the list opens. The main process reads
  nothing while the window is hidden (`attend`), answers `hidden`, and reads
  the same worktree at most once in 5 seconds (`PORTS_GAP_MILLISECONDS`):
  sooner requests get the last answer, and requests while a read runs share
  it. One read is `git worktree list`, two Docker calls, and one walk of
  `/proc`. On a Linux machine with 13 Compose containers and five
  worktrees, 25 reads took 33 ms each at the median and 38 ms at most.
- **In the store.** `ports` holds the last answer of each worktree read,
  by its path; `portClashes` the clashes of the latest read, which mark
  rows. A hidden answer changes nothing.
- **Where a port opens.** "Open in browser", "Copy", their tooltips, and
  the copied toast use `portAddress(hostPort, template)` in
  `src/shared/ports.ts`: the repository's saved template with every
  `{port}` replaced by the host port, as plain text, or
  `http://localhost:{port}` when it saved none. The address goes to the
  existing `openLink`, never to a shell. `checkPortAddress` in
  `src/shared/port-addresses.ts` is the one check: spaces around it are
  dropped, an empty text clears the template, and anything else must hold
  `{port}`, have at most 2000 characters, start with `http://` or
  `https://`, and, filled with port 1 and with port 65535, be a link
  `webLink` takes (no spaces or control characters), as `openLink` checks
  it. `Engine.listPortAddresses` answers the templates from the settings,
  none under the development override; `setPortAddress(repository,
  template)` checks the template again in the main process
  (`src/bun/port-addresses.ts`) and answers `saved`, `refused` with the
  reason, `unknown` for a repository not in the list, `overridden`, or
  `failed`, saving nothing but on `saved`. The store keeps them in
  `portAddresses`, read with the icons on every reload of the list.
- **Trying it.** In `bun run dev:web`, timber's `feat/github-issue-lookup`
  shows six Docker ports and a session's port, and its database port
  clashes with `spike/new-idea`. `timberMock.setDocker("stopped")` (or
  `"no-docker"`, `"denied"`) makes Docker unreadable,
  `timberMock.setDocker([...])` sets the containers, and
  `timberMock.setSessionPorts(path, [{ name, hostPort }])` sets a worktree's
  session ports. Address... in the list saves a template in the mock's
  memory, by the same rules.

## Terminal sessions

A worktree can have any number of terminal sessions: each is the person's
shell, running in its folder, drawn in the Workspace tab under a chip of its
own. Every session keeps running while another one, or another worktree,
shows, and coming back shows it as it was. The terminal and agent sessions
that run when the app quits come back as sleeping chips when it starts, and
each starts when it is shown. With Settings, Terminal, "Keep sessions running
when Timber quits" on, sessions started afterwards keep running when the app
quits (see [kept sessions](#kept-sessions-issue-171) and
[the decision record](decision-kept-sessions.md)).

- **Who owns it.** The main process (`src/bun/terminals.ts`). Each session is
  a pseudo terminal from `Bun.Terminal`, started with `SHELL` when that is a
  full path to an executable, otherwise `/bin/sh`, in the worktree's
  registered path, with the app's environment and `TERM=xterm-256color`. The
  shell leads a process session of its own. Some of
  the variables by which another terminal or multiplexer says a program runs
  inside it are left out (`OTHER_TERMINAL_VARIABLES`): those that kept Grok
  Build from reporting its status, `TMUX` and `VTE_VERSION` among them, and a
  few that say nothing without one of those (see
  [agent status](#agent-status)). The app has them when it was started from
  there, and its sessions are not in it. A multiplexer started in a session
  sets its own.
- **Which worktrees.** As for "Open in editor": only a repository in the
  app's list and a full path that `timber ls --json` lists for it, whose
  folder is there (`findListedWorktree` in `src/bun/listed-worktree.ts`,
  shared with `src/bun/editor.ts`), from the kept listing when it lists it
  (see "Opening a session or the editor from the kept listing"). Each
  `openTerminal` starts one more session beside the ones the worktree has.
- **Kinds and names.** A session has a kind and a name. The kind is
  `terminal` for the shell, `agent` for a coding agent, from Settings or
  from a workflow, which starts the agent's command instead of the shell
  (see [agent sessions](#agent-sessions)), `timber` for a session that runs
  a Timber command, or `editor` for a terminal editor, which only Open in
  editor starts and which is named after its executable, such as `nvim`.
  The main process names a new session after the shell or the agent,
  "Terminal" or "Codex", then "Terminal 2" and on, the first name no
  session of that worktree has, exited ones included. It picks the name with
  no wait between reading the names and keeping the session, so two sessions
  that start at once get different names.
- **Naming after the branch.** The `sessionNames` preference, set in
  Settings, Terminal, is `plain` by default, which names sessions as above.
  `branch` names a new terminal session after its worktree's branch, such
  as `feature-login`, and an agent session `<agent>: <branch>`, such as
  `Codex: feature-login`. `issue` uses the issue key in the branch
  (`issueKeyOf`), the first of: a key that starts the branch or a part of it after a slash, in any case,
  uppercased (`GH-122` from `gh-122-option-to-name-tab`, `PROJ-42` from
  `feature/PROJ-42-login`); a key written in capitals later, after a
  hyphen or an underscore (`PROJ-42` from `feature/login-PROJ-42`; only
  capitals, so `fix-login-2` has none); a number that starts the branch or
  a part of it, as `#122` (from `122-fix-login` or `fix/122-login`). A key
  is letters and digits that start with a letter, a hyphen, and a number.
  Neither a key nor a number may be followed by a dot, so `react-18.2.0`
  has none, but `fix-2-typos` gives `FIX-2`. A branch with no key gives
  its name. Both are numbered the same way when taken (`feature-login 2`, `Codex: GH-122 2`). A detached HEAD, which
  has no branch, falls back to "Terminal" or the agent's name alone. The
  branch comes from the listed worktree the request is checked against, so
  naming adds no Git query. The name is cut to 40 characters from its end,
  so an agent's name stays and its branch is cut first; an agent's name
  that leaves fewer than 4 characters for the branch is used alone.
  Format and control characters in the branch are dropped, so the name is
  one `cleanSessionName` keeps (`sessionNameBase` in
  `src/shared/terminal.ts`). The name is set once when the session opens:
  a later change of branch or of the setting renames nothing. A setup
  session is always "Setup", and does not read it. The
  preference is read before the worktree is looked up, and one that cannot be read names
  sessions as `plain`. The mock engine names its sessions the same way.
- **Renaming.** `renameTerminal` gives a session
  another name, kept in the main process so it survives a reload of the
  window. A name is cleaned up first (`cleanSessionName` in
  `src/shared/terminal.ts`): control characters and runs of white space
  become one space, it is trimmed and cut to 40 characters, and a name with
  nothing left is refused. Names may repeat.
- **Setup sessions.** A `timber` session named "Setup" runs a worktree's
  setup scripts with `timber open --setup --no-editor --no-agent -- <path>`
  (`timberWorktreeSetup`), started after the New worktree dialog opened the
  worktree, so setup never holds the window (see
  [creating and opening worktrees](#creating-and-opening-worktrees)).
  When setup ends by itself, the session goes on as the person's shell in
  the worktree's folder, as an agent's does (below, issue 885). It keeps its
  id and the name "Setup", becomes `kind: "terminal"`, and carries
  `endedSetup`: setup's Timber command, exit code, and signal. Main process
  and mock tell setup apart from resolving a rebase, the other `timber`
  session, by its launch name (`runsSetup`); resolving still ends and
  stays. Setup never runs in the session host, so neither does the shell
  after it. `shownStatus` and `hasStatusMark` read `endedSetup` as
  `endedAgent` (`endedProgram` in `src/shared/session-status.ts`): exit 0
  leaves a plain terminal, and any other end a crashed mark and alert while
  the shell runs.
- **The contract.** `openTerminal`, `listTerminals`, `readTerminal`,
  `renameTerminal`, `writeTerminal`, `pasteTerminal` (see
  [review notes](#review-notes)), `runChop` (see [chops](#chops)), `resizeTerminal`, `drawnTerminal`,
  `closeTerminal`, and the listeners `onTerminalOutput` and
  `onTerminalChanged` on the `Engine`.
  Typing, resizing, and saying what was drawn are RPC messages with no
  answer. Output comes as messages too. The data is in
  `src/shared/terminal.ts`.
- **Output.** Gathered for 16 ms, one frame, or until 64 KiB, and sent in
  parts numbered per session. The main process keeps the last 512 KiB
  (`SCROLLBACK_LIMIT`) so the interface can draw a session again, for
  example after the window reloads; `readTerminal` answers it with the
  size the session's pseudo terminal has now (`TerminalReading`). What it keeps starts with the sequences
  that set the terminal modes the dropped text left on, such as bracketed
  paste, the mouse, focus reports, or the alternate screen
  (`createModeTracker` in `src/shared/terminal-modes.ts`), so a terminal
  that draws it from a fresh screen is in the modes the program set. The window says which parts it drew. When more than 1 MiB it has
  not drawn is on its way, the main process keeps output without sending it,
  and once the window caught up sends what it kept in one part that starts
  the screen afresh. So a program that prints without end cannot bury the
  window, and Ctrl+C still gets through. What a terminal prints is private,
  like what a command prints: it is never logged.
- **Drawing.** xterm.js 6.0.0 with the fit, web links, WebGL, and Unicode 11
  addons, pinned exactly, and loaded the first time a terminal shows
  (`src/mainview/terminal-view.ts`). The terminal on screen draws with
  WebGL: it is faster than the elements xterm otherwise draws with, and it
  draws lines and blocks itself, so boxes join with no gaps between rows.
  Only terminals on screen hold a WebGL context, because the web view keeps
  16 and takes one from the oldest when a 17th starts. The window hands them
  out itself (`src/mainview/webgl-lender.ts`, issue 841): the terminals on
  screen, in the order they last had the keyboard, take one each up to 12,
  and the rest draw with elements. A pane that becomes the focused one
  without the keyboard, as it shows or by a click on its tab strip or a
  chip, goes first in line too. Focusing one on elements gives it a context and
  takes one from the least recently focused, which draws with elements in the
  same frame. A context let go of is lost at once
  (`WEBGL_lose_context`), as xterm leaves it to the garbage collector:
  Chrome frees its place then, and WebKit, which still counts it until it
  is collected, drops it first because it is the oldest; the 4 spare cover
  those. Where WebGL cannot start for a terminal, that terminal draws with
  elements for good, and the others still try. Where the web view takes a
  context back, that terminal draws with elements at once and takes one
  again when it next has the keyboard, or by itself when it has the
  keyboard, once it held the last one for 10 seconds. Focusing one pane
  after another, past the 12, faster than WebKit collects the contexts let
  go of, can still make WebKit take a live context; that pane then draws
  with elements until it has the keyboard again. A pane hidden behind an
  expanded one stays attached and keeps its context. The first terminal
  waits for its font, at most 1.5 seconds, because xterm measures its cells
  when it opens.
  Wide characters such as emoji take two cells, as today's programs count
  them. The font, the text size, and the cursor come from Settings,
  Terminal (see "Terminal appearance" below). Each session's drawn terminal lives
  outside React for as long as the session does; a pane borrows it while it
  shows, so its scrollback and screen survive switching worktrees. A drawn
  terminal hears its session only once it first shows, and then draws what
  the main process kept, then every new part once
  (`src/mainview/terminal-feed.ts`, pure). Off screen it draws nothing
  (issue 604): each part is kept and said drawn at once, so the main
  process never holds the session back, and showing it again draws what
  was kept in one part before the terminal fits its pane, as it was
  printed at the old size (`createShownDraws`). Past 512 KiB kept
  (`SCROLLBACK_LIMIT`), it drops what it kept and stops hearing the
  session; showing it again draws what the main process kept, from a fresh
  screen, as the first show does. A busy agent passes that in minutes, so
  after a long time off screen its history is the main process's last 512
  KiB, not xterm's 10000 rows, and the scroll position starts at the
  bottom. Text drawn late may hold a program's questions to its terminal,
  such as where the cursor is or what its colors are; xterm answers them
  on the session's input, which now reaches whatever runs, such as a shell
  that prints the answer at its prompt. So while text kept off screen, or
  the session read afresh after it, is drawn, those questions go unanswered
  (`createDrawWriter`). The first read of a session is answered as before,
  since a program that just started may wait for the answer (`muteReplies` in
  `src/mainview/terminal-replies.ts`): device attributes and status, mode
  and setting requests, and color questions; a color set is still drawn.
  A program that asks while its session is off screen gets no answer at
  all, as one in a session never shown does. The main process still sends
  every part, and the store still hears it, so the chip still marks a
  session that printed off screen: only xterm's parsing and drawing stop.
  The phone, which taps the main process's output itself, is not touched.
  On screen in a pane that is not the focused one (side by side, or hidden
  behind an expanded pane), a terminal draws at most every 250 ms
  (`UNFOCUSED_DRAW_MILLISECONDS`, issue 842), so several agents streaming
  beside it do not slow typing in the focused one; the rate is measured in
  docs/verification/842-unfocused-panes-redraw-less-often.md
  (`scripts/measure-pane-typing.ts`). A part after a rest is drawn at once;
  what comes during the rest is held, drawn in one part when it ends, and
  only then said drawn, so the main process still holds back a session that
  prints faster than the window draws. A part that starts the screen afresh,
  or that asks the terminal a question (`asksTerminal`), is drawn at once,
  so a program gets its answer in time. Focusing the pane, or the keyboard
  going into its terminal, draws what is held at once and the terminal
  draws every part again; taking it off screen draws what is held first.
  The pane tells its drawn terminal with `setFocused`, on every mount,
  since the drawn terminal outlives the pane. Only drawing is paced: the
  store hears every part at once, so a chip's unseen mark, Needs you, and
  the sounds of agent status, which the main process reads, update at once.
  Text read afresh
  (on the first show, after more than `SCROLLBACK_LIMIT` was kept off
  screen, or after the window fell behind) starts in the middle of the
  output, so a full-screen program is drawn from half a picture (issue 709).
  When it is one, the session's size is made one row smaller for 100 ms and
  then put back, and the program draws its whole screen again
  (`redrawsAfter` in `src/mainview/terminal-format.ts`,
  `createRedrawNudge` in `src/mainview/terminal-redraw.ts`). Full-screen
  means on the alternate screen, as vim, less, and htop are, or a coding
  agent, which draws in the normal screen: an agent session whose agent
  still runs, or an agent typed into a Terminal chip, known on Linux only.
  A shell at its prompt is left alone, and so is text drawn as it was
  printed. The two sizes are not sent back to back: a program reads its
  size when it handles the signal, so it would read the size it had and
  draw nothing. No key is sent; a shell clears its screen on Ctrl+L. The
  palette's "Redraw terminal" does the same to the session on screen, as a
  way out (`redrawTerminal`, reached through a registry the drawn terminal
  joins, so the palette does not load xterm). The phone sees the brief size
  change too. The pane's size goes to the shell after it
  has rested for 50 ms, never while a drag moves. A pane takes the keyboard
  when nothing else has it, or when it was asked for
  (`src/mainview/terminal-focus.ts`): choosing its worktree's row by click,
  Enter, or Space, choosing its chip, or a session the app started there,
  such as the agent of a new worktree after its dialog closed. The command
  palette's worktree entries ask for it once the palette has closed
  (`keyboardToTerminal` in `src/mainview/palette-run.ts`), since a terminal
  on screen would try while the palette still holds the keyboard, and the
  guards there skip a worktree no longer shown or showing a file; its
  entries that reveal a session leave it to the dialog rule below. The
  issues board asks as a row does.
  A click on the Workspace tab asks the same way (`clickTab` in
  `src/mainview/components/Workspace.tsx`), also when the tab already
  shows; the tab list's arrow keys do not ask. Of the worktree's drawn
  terminals, only its shown session's (with several panes, the focused
  pane's) uses the wish up, so another pane cannot take it first; a wish
  for a session about to show is asked after it shows (`revealSession`).
  A terminal that takes the wish while a dialog holds the keyboard, as the
  palette does when its agent entry, "Show the next working agent", or
  "Show the next session that needs you" reveals a session already on
  screen, cannot get it behind the modal: `focusAsked` in
  `src/mainview/components/TerminalPanel.tsx` puts the wish back with
  `wantTerminalFocusAfter`, which asks again on the dialog's `close` event
  unless a newer wish came, so the terminal gets the keyboard, not what
  opened the dialog (issue 1008). Every way of jumping to an agent (the
  working agents menu, the next-waiting and next-working keys, the
  palette, an agent's mark in the sidebar, an arena tile, a notification,
  a sleeping chip woken by showing it) so ends with the keyboard in its
  terminal. `focusAsked` looks for the dialog that has the keyboard, or
  else any modal one, as while an operation runs with its buttons
  disabled; a terminal that takes the keyboard only because it was free
  keeps no wish. Every dialog calls `close()` as it goes; one taken out of
  the page without it would never say it closed, and the wish would wait
  for that terminal's next showing. `revealSession` takes a sleeping
  chip's id too: it shows the chip as a session, and starts it unless it
  was put to sleep, when it asks for no keyboard, so the sidebar's agent
  marks call only it.
  Moving through the sidebar with Tab keeps the keyboard there. A worktree
  with no session to show, and none starting, forgets the wish. When the
  window gets the focus back, `src/mainview/focus-return.ts` decides where
  the keyboard goes (`returnTarget`, pure): an open dialog keeps it, what had
  it, or had it when the window lost the focus, keeps it while it is in the
  page and drawn, then the shown file tab's editor, then the shown terminal. It
  acts in the window's `focus` event, and once more after the first click
  when that click left the keyboard on the page.
- **Terminal appearance.** The `terminal`
  preference holds a font family, a text size, and a cursor shape
  (`src/shared/terminal-appearance.ts`, pure). The family is one name as
  typed, empty for the built-in Geist Mono. A name with quotes, commas,
  semicolons, backslashes, or braces is refused, because it would end the
  name in CSS. The font stack puts it first, then Geist Mono, then the Nerd
  Font symbol fonts when they are installed, for the icons prompts print. So
  a family that is not installed draws as Geist Mono. Settings tells that
  from the width of a text drawn in a canvas with the family and with two
  generic families as stand-ins, and says so under the field. The size is
  10 to 24 pixels: a size outside is clamped and rounded, and in the
  settings file a size that is not a number reads as 13. The cursor is a
  block, as before, or a thin bar. Both blink while the terminal takes
  input; without focus a block is drawn as its outline and a bar stays a
  bar. A save changes every open terminal at once
  (`src/mainview/terminal-look.ts`): it waits for the new font as the first
  terminal does, sets xterm's options, and fits again, so the session hears
  its new columns and rows. Before a terminal is drawn, its size is
  estimated from the chosen text size (`estimateTerminalCells`).
- **Chips.** Above the pane, one chip per session of the selected worktree,
  in the order they started, with the kind, the name, a filled blue dot
  while it runs, a hollow dot and its exit code once it ended, and a ring
  when it printed since it was last on screen. The kind shows as `>_` for a
  terminal and a star for an agent. "+" at their end is a menu of what can
  start: Terminal, every agent from Settings with its exact command, and
  "Set up agents", which opens Settings at Agents. The arrows, Home, and End
  move through it and wrap, Escape closes it and gives the keyboard back to
  "+", and Tab or a click elsewhere puts it away. What starts shows at once. The chips are
  a tab list: one tab stop, the arrows, Home, and End show another session
  at once, and the focus stays on the chips. Click, Enter, or Space shows a
  session and puts the keyboard in its terminal. Delete closes the session
  on the focused chip and F2 renames it, as for closable tabs; a double
  click renames too. The close control on a chip is for the pointer; on the
  keyboard there are Rename and Close at the right end of the row of chips,
  after the shown session's shell and state. They share the row so that no
  bar of their own takes height from the terminal. In the rename field Enter
  and leaving the field save, and Escape keeps the name. Closing the chip
  that shows shows the one after it, or else the one before, skipping any
  that are being closed. A chip being closed is dimmed until its processes
  ended, which can take two seconds. Tab belongs to
  the program in a terminal, so Ctrl+PageUp and Ctrl+PageDown (Cmd+Shift+[
  and ] on macOS) show the previous and next session from inside one, and
  Ctrl+Shift+S (Cmd+Shift+S) puts the focus on the chips. Ctrl+Shift+J
  (Cmd+Shift+J) shows the next session that needs you or is done, in any
  worktree (see
  [the shell](#the-shell-and-the-saved-layout)). Which chip shows
  in each worktree, and which sessions printed unseen, are the interface's
  own (`shownSessions` and `unseenSessions` in
  `src/mainview/store/state.ts`): after the window reloads, each worktree
  shows its first session and nothing is marked. A session counts as seen
  whenever it is on screen: its chip shows in the selected worktree while
  the Workspace tab shows. A program that keeps redrawing, such as a
  spinner, keeps its chip marked. Which Done, Error, and crash statuses the
  person has seen is the interface's own too (`seenStatuses`, kept by
  `withSeenStatuses` in `src/mainview/seen-status.ts` from `update()`, and
  again when the window's focus or visibility changes): the session on
  screen in a window that shows and has the focus is seen in the state it
  shows, and the mark is forgotten once the session leaves that state, so a
  new state starts unseen. Needs you is never seen. This is per session,
  stricter than the desktop notification's per-worktree rule: a Done on a
  chip that never showed stays bright. Since issue 815 the main process holds
  the mark too (`TerminalSession.seen`, set by `TerminalSessions.see` through
  `withSeen` and dropped by `withoutStaleSeen` in `changed()`, both in
  `src/shared/session-status.ts`), so it is shared with the phones: a session
  read on a phone (the bridge's `seeTerminal`) is seen in the window, which
  adopts `session.seen` in `withSeenStatuses`, and one seen on screen is told
  to the main process with the engine message `statusSeen` (once, never echoed
  back), so the phones draw it quiet. A reload of the window no longer loses
  it; a restart of the app still does, since the session host's copy never
  has `seen` (`PROTOCOL_VERSION` stays). A read Done also leaves the finished
  order (`withFinishedOrder`).
- **The sidebar.** A worktree's row shows a mark for each agent session, and
  for each other running session whose program reported a status (see
  [agent status](#agent-status)), then the other running sessions in blue
  with their count. The row's description says it in words, such as "Codex:
  Needs you: approval. 1 other session running." Exited plain sessions are
  not counted.
- **Status.** Every session's output, shown or hidden, passes a scanner for
  the Program Status Protocol before it is kept and sent, and a session
  carries what its program last reported as `status`. The output goes on to
  the window unchanged. See [agent status](#agent-status).
- **Copy, paste, links.** Ctrl+Shift+C and Ctrl+Shift+V on Linux and
  Windows, Cmd+C and Cmd+V on macOS, through the system clipboard in the
  main process (`writeClipboard`, `readClipboard`), so Ctrl+C and Ctrl+V stay
  the program's. Pasting marks the text as pasted for programs that ask.
  Copy on select (issue 415, `src/mainview/copy-on-select.ts`), while the
  `copyOnSelect` preference is on: a left press on a terminal, in the
  capture phase, decides whether it may copy (no mouse tracking, or a
  selection xterm forces, Shift outside macOS), and a `mouseup` listener on
  the window, which runs after xterm's own on the document, copies what is
  selected then, but only a selection the press made: xterm cleared the old
  one as the press started (checked by a listener on the host that runs
  after xterm's), or the press moved it, as Shift extends it. A press xterm
  never handled, such as one beside its rows, copies nothing. xterm's
  `onSelectionChange` is not used: it stays quiet when a drag selects what
  was selected before. The rest of the center
  (`#workspace-panel`) is watched once from the window: the press records
  the editor's selection (CodeMirror state, read whole, not the drawn
  lines) or the page's, and the release copies only when it changed and
  stays in the center. A press in a file tab (inside `.file-viewer`, which
  wraps Edit, Rendered, Source, and the file's bar) copies only while
  `copyOnSelectInFiles` is on too (issue 997, `copiesOnSelect`); both are
  read from the store at each press, so a change takes effect at once.
  Terminals read only `copyOnSelect`. Presses in a terminal, a field, a
  dialog, a menu, or the editor's search bar are left alone. Nothing is deferred: the click
  that follows a release, such as the search bar's Next, must not be
  copied. Both use `writeClipboard`. A
  link opens with Ctrl+click, or Cmd+click on macOS, and only an `http` or
  `https` link with no spaces or control characters in it, in the person's
  browser (`openLink`, `src/bun/open-link.ts`). The link goes, as the URL
  parser writes it out, as the one argument of `xdg-open` on Linux or `open`
  on macOS, or the last argument of `rundll32.exe url.dll,FileProtocolHandler`
  on Windows, never through a shell, because it is whatever a program
  printed. On Windows `cmd /c start` is not used, as cmd reads `&`, `^`, and
  `%` in the link. Elsewhere nothing opens yet. One click opens a link once: xterm activates
  only the link under the pointer, whether a program marked it (OSC 8) or it
  is a plain URL. A program that tracks the mouse, such as Claude Code in
  fullscreen, may open a clicked link itself, so a press that opens a link
  here is not reported to it; every other press still is
  (`src/mainview/terminal-links.ts`). What a web link is, is found in one place,
  `src/mainview/terminal-web-links.ts`, which the phone's terminal uses too. Fonts come from the stylesheet and colors from the
  theme, the sixteen ANSI colors included, and an open terminal takes a new
  theme at once (see [themes](#themes)). Text is drawn at a contrast of at
  least 4.5:1 with its cell's background (`TERMINAL_MINIMUM_CONTRAST` in
  `src/mainview/terminal-colors.ts`, xterm's `minimumContrastRatio`): where
  a program's color is fainter, such as the grey agents print, xterm draws a
  lighter or darker shade of the same hue. xterm halves the minimum for dim
  text, which it draws faint on purpose, and leaves box and block
  characters alone.
- **Dropped files.** `watchPathDrops` in `src/mainview/path-drop.ts` takes
  every drag in the window that carries files (`Files` or `text/uri-list`)
  or Files panel rows (`application/x-timber-paths`, a JSON list of
  absolute paths), and leaves text drags alone. Over a running session's
  terminal (`data-drop-session`) it accepts the drop and outlines it; a drop
  there pastes `pathsPasteText(droppedPaths(...))` through xterm's `paste`,
  so it is bracketed. Anywhere else the drop is taken and does nothing, so
  neither the webview nor the editor opens the file. The pure parts are in
  `src/mainview/terminal-drop.ts`: the app's own list first, then the URI
  list, then the `file:` URIs in `text/html`. WebKitGTK gives a page an
  empty `text/uri-list` for a drop from a file manager and writes one URI,
  one of the items, as a link's text in `text/html`, so on Linux
  a drop of several files brings one path (seen with WebKitGTK through
  Electrobun 2.0.6). Such a drop can also make the webview open a file
  whatever the page does, so the window is made with the navigation rule
  `^file://*` (`src/bun/index.ts`), which keeps it on the app. Quoting is
  for POSIX shells: plain paths as they are, anything else in single quotes.
- **Ending.** Closing a session hangs up its terminal and sends SIGHUP to
  every process in the shell's session, waits until all of them ended or two
  seconds passed, kills what is still there, and answers once the shell has
  ended. Every process in the session is found through `/proc` on Linux
  (`src/bun/process-session.ts`); elsewhere the shell's process group stands
  in while the shell runs, which misses jobs in groups of their own. Once
  the shell ended, its session id can go to another process when the
  session is empty, so from then on only the processes left right when it
  ended are ever signalled. Only a program that started a session of its own, as a daemon
  does on purpose, outlives it. When the shell ends by itself, what it left
  is hung up on, as a terminal does when it closes, and the session stays
  with its exit code until it is dismissed. A program started with `nohup`
  then goes on, and dismissing the session ends it.
- **An agent that ends.** When an agent session's process ends by itself, its
  chip does not go dead. In the same step, with no wait between them,
  the session swaps to the person's shell (`shellOf()`) in the worktree's
  folder, started with the session's own environment and last pane size. It
  keeps its id. Its name becomes a numbered terminal name (`terminalBase`,
  fixed when the session opened, numbered by `defaultSessionName`) unless the
  person renamed it (a setup session keeps "Setup"), and the chip shows `>_` and no exit mark (`chipBrand`,
  `shortExit`); rows and alerts still name the agent (`statusName`). What the agent printed stays in the scrollback,
  followed by a reset of the terminal modes the agent may have left on and a
  one-line note. The session becomes a terminal: one change tells the window
  its kind is now terminal, with the agent's name, program, conversation,
  command, and exit in `endedAgent` (kept for Resume, #284). What the agent
  left running is hung up on as above, and closing the session still ends it,
  through the agent's recorded leftovers. A prompt that was waiting is
  dropped as not sent, and its Enter never reaches the shell. A shell that
  exits later stays exited, with no second shell. Sessions closed from the
  app, killed on quit, or ended by removing the worktree end as before. A
  worktree's setup falls back too, with `endedSetup` in place of
  `endedAgent` (issue 885); resolving a paused rebase and a terminal never
  fall back. Workflow agents and
  arena attempts do. If the shell cannot start, the session ends as an
  agent's did before.
- **Worktrees that go.** After a list read, the store ends every session of
  a worktree that a full read no longer lists, such as one removed from
  inside its own terminal, or of a repository that left the app's list, with
  one toast per worktree. Done and Clean up merged warn with the number of
  running sessions and end all of them after a removal. A repository whose worktrees Timber could not list, or whose folder
  Git cannot read, keeps its terminals.
- **Quitting.** While a terminal runs, the main process says no to
  Electrobun's `before-quit` and to the window's `will-close`, and asks the
  window to show the question (`src/bun/quit-guard.ts`,
  `src/mainview/components/QuitDialog.tsx`). Quit ends every session, then
  quits; Keep running and Escape keep everything. The window must say
  within two seconds that it shows the question. When it does not, nobody
  can be asked, so every session is ended and the app quits. That is what
  happens on SIGTERM: Electrobun's native side stops its GTK event loop by
  itself, so the window no longer draws or answers, and holding the app
  back would leave it running with a window that cannot close (it went
  white before this was fixed). A native dialog is no way out, because it
  needs the same event loop. SIGINT and SIGTERM cannot be told from the
  person quitting in any other way: the app's code runs in a Worker, where
  signal listeners never run. SIGKILL ends the app without
  asking; the terminals then hang up, which ends the shells and what runs
  in front, but not what ignores a hang-up. Before any session ends, which
  sessions run is saved, synchronously (see "After a restart" below). The
  question says so: "A session is still running. Quitting stops it and
  everything running in it. It opens again when Timber does, and an agent
  goes back to its conversation."
- **The quit sequence.** `src/bun/shutdown.ts` (issue 474) holds what the
  main process does at `before-quit`, with no Electrobun import, so
  `tests/shutdown.test.ts` runs it without a window. `src/bun/index.ts`
  makes it with one named dependency per step and registers `beforeQuit`.
  While the quit guard says no, the quit is vetoed and nothing stops.
  Otherwise, synchronously and in this order: save which sessions run,
  kill every terminal, stop generating text, the sign-in and plan limit
  reads, the alerts, the typed-agent watch, the desktop notices (not
  waited for), the sounds, the refresh policy, the listing pace, the
  repository watcher, the chops watcher, close the file explorer's
  folder watches, close the handoff and status folders, stop a running fetch,
  save the window's size (not waited for), and stop the phone bridge. The
  handoff and status folders are made after start, so `adopt` takes each
  as it is ready, and closes one at once that is ready only after quitting
  began. The two close in the order they were ready, not always the
  handoff folder first as before the move; neither close depends on the
  other. A quit that was allowed can still not happen, as when restarting
  into an update cannot start its helper, so every allowed `before-quit`
  runs every step again; each step can run twice. A step that throws
  stops the ones after it, as before the move. The window's `will-close`
  asks the quit guard in `src/bun/index.ts` and runs no step.
- **After a restart.** Every worktree gets back a chip for each terminal and
  agent session it had running when the app quit, in the same order, with
  the same chip showing and the same worktree selected. A chip does not
  start until it is shown, and an agent then goes back into its own
  conversation (see
  [going back to a conversation](#going-back-to-a-conversation)).
  - *When it is saved.* At quit, through the quit guard, so also when
    the app restarts itself and when it is uninstalled without its
    settings: right after the person agreed, or when the window could not
    ask, and before any session ends; with nothing running, as the app
    quits (the first step of `src/bun/shutdown.ts`). And while the app runs
    (issue 903), as what the file holds changes: a session starts, ends,
    closes, or changes its status (the terminals' `onChange`, never their
    output), the window reports another selected worktree or shown chip, or
    a saved session is opened, missed, closed, forgotten, moved, slept, or
    snoozed. Those writes are held back (`src/bun/held-back.ts`): the first
    change after a quiet spell writes a second later, and two writes are at
    least five seconds apart, so a burst of changes is one write. A write
    whose text is the same as the last one is skipped. It looks for
    conversations as the save at quit does, with 50 milliseconds in all
    instead of 300: a search cut short keeps the id the session had, and the
    quit looks again. Nothing is written before the file was read at launch,
    and nothing after the save at quit, until a quit that did not happen
    resumes, so sessions that end as the app quits never overwrite it. A
    crash, SIGKILL, a power cut, or an installer run over the running app
    loses at most what changed in the last few seconds. The conversations
    themselves are the agents' own and are kept by them.
  - *One copy owns it.* Copies of the app share `sessions.json`: the dev
    channel and the installed app share the settings folder, and running a
    new build's installer while the app runs starts the new build beside
    the old one (see [installing the Linux build](#installing-the-linux-build)).
    Only the copy that owns the file restores what it holds and writes it
    (`src/bun/sessions-owner.ts`). The owner listens on a local socket named
    after the file: in the abstract namespace on Linux, so it leaves no file
    and the kernel frees it however the process ends; a named pipe on
    Windows; a socket file beside `sessions.json` elsewhere, taken over when
    nothing answers on it. Only Linux has been run. A copy that finds the
    socket taken is a guest: it opens no saved session, writes nothing, and
    puts no session to sleep (`SLEEP_REFUSALS.elsewhere`), and its window
    says why in a toast (`Engine.savedSessionsElsewhere`). The guest stays
    connected to the owner; when the owner quits, it saved first, and the
    guest takes the socket, reads the file the owner left, carries it with
    its own sessions, and tells its window (`onSavedSessionsHandedOver`),
    which shows those sessions as sleeping chips without changing the
    selection, with a toast; the selected worktree's shown chip starts if
    the person chose none there, as at launch. An owner that ends while the
    guest is quitting is not taken over, unless that quit does not happen. A worktree with a saved session that a kept
    session the guest already took over from the host stands for (issue
    171) is not handed to the window: that saved session is settled, and the
    worktree's other saved sessions come back at the next launch. A copy
    that cannot make the socket at all owns the file, as before. An app from
    before issue 903 knows nothing of the socket, so installing over one of
    those still opens its last clean quit's sessions.
  - *Limits of one owner.* A guest that quits before the owner saves
    nothing, so the sessions opened in it are not opened again; the toast
    at its launch is the only word of it. The socket's name comes from the
    file's path as written, not with links followed, and an abstract socket
    belongs to its network namespace, so a copy that reaches the folder
    through another path, or runs in a sandbox with its own namespace, owns
    it too. Where the socket is a file, two copies that start in the same
    instant beside one left by a killed owner can both take it. Each
    held-back write reads every terminal's foreground processes from `/proc`
    before it can tell that the text is the same, as the typed-agent watch
    does.
  - *What is saved.* `sessions.json` beside `settings.json`, written to a
    temporary file, flushed, and renamed over the old one, all
    synchronously (`src/bun/session-layout.ts`, the shape in
    `src/shared/saved-sessions.ts`). Per worktree, by its id
    (`Worktree.id`, which holds the common Git directory and the folder):
    the kinds of its running sessions in chip order, a name only when the
    person renamed the chip, an agent's name in Settings and the id of its
    own conversation when one is known, for a Terminal chip an agent was
    typed into, that agent (see *An agent typed into a Terminal chip*
    below), and the index of the chip that showed. Then the id of the
    selected worktree. A closed session is left
    out, so it stays closed; saved sessions that did not start again in this
    run are kept (see *What is carried* below). An example:

    ```json
    {
    	"version": 1,
    	"selected": "/work/timber/.git\u0000verified\u0000/work/timber-worktrees/feat-login",
    	"worktrees": {
    		"/work/timber/.git\u0000verified\u0000/work/timber-worktrees/feat-login": {
    			"shown": 1,
    			"sessions": [
    				{"kind":"terminal"},
    				{"kind":"agent","agent":"Claude Code","conversation":"0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11"},
    				{"kind":"agent","agent":"Codex","conversation":"01a17995-a303-7160-8d6d-d7587e0d5d50","name":"review"},
    				{"kind":"terminal","typed":{"program":"claude","row":"Claude work","executable":"claude-work","conversation":"5d1e7a40-3c2b-4f6e-8a9d-0b1c2d3e4f50"}}
    			]
    		}
    	}
    }
    ```

    A worktree the window showed a layout for also has `panes` (issue 840),
    one pane included, so its tab order and pins are kept too: its pane
    layout, with each tab the index of one of its `sessions`, as
    `{"tree":{"axis":"row","sizes":[0.6,0.4],"children":[{"tabs":[0,2],"active":2},{"tabs":[1],"active":1}]},"pinned":[2],"expanded":true}`
    (see *The pane layout* below). A kept file or diff tab (issue 909) is
    a tab of that layout by what it shows, `{"file":"src/a.ts"}`,
    `{"file":"/etc/hosts","outside":true}`, or
    `{"diff":{"area":"unstaged","path":"src/c.ts","previousPath":null}}`,
    and `"shownDoc"` names the one that showed. A worktree with such tabs
    and no session is saved with `"sessions": []`.

    Left out, because the app works them out again at launch or they are
    not wanted: session ids (new each launch), folders, repository paths,
    shells, commands (always built again from Settings; of a typed agent
    only the name it was typed as, never its arguments), states, exit
    codes, times, default names (made again by the naming Settings choose),
    and anything a session printed. Only running sessions of kind
    `terminal` and `agent` are saved; a Timber session such as setup, an
    arena attempt or a workflow's own agent (their commands come from
    Timber, not Settings), an editor session started by Open in editor,
    and a session whose process had ended, are not.
    A workflow that started an agent picked in Settings saves that agent.
    A workflow's own agent that was put to sleep is kept as a typed
    Terminal chip with its name (see *Sleep and snooze*), so it does come
    back after a restart.
  - *The pane layout* (issue 840, `src/shared/saved-panes.ts`). The window
    tells the main process each worktree's layout through `reportPanes`, a
    moment (`PANE_REPORT_MILLISECONDS`) after it changes, so dragging a
    divider sends one report (`src/mainview/store/pane-saves.ts`), and at
    once when the person confirms a quit, before the save at quit. Each tab
    is a running session by its id, a sleeping chip by its saved index, or
    a kept file or diff tab by what it shows (issue 909, `DocRef`): a file
    by its path, a diff by its changed file. A preview tab is left out, and
    so is any text being edited; at most `DOC_TABS_PER_WORKTREE` file and
    diff tabs, the newest, are reported. The main process keeps the last report
    of each worktree (`src/shared/pane-reports.ts`), and the layout the file
    had for a worktree the window has not reported, and writes each tab as
    the index of its session in the list it saves, and a file or diff tab
    as it came; a tab of a session that is not saved leaves its pane, and
    an empty pane closes. A save that would grow past what a file is read
    with (`savedSessionsText`) is written without its file and diff tabs,
    so the sessions are never lost for them. Pane ids, the focus,
    and the order tabs were used in are not saved: the pane of the chip that
    shows takes the focus. A session put to sleep keeps its tab by its saved
    index, a closed sleeping chip's tab goes, and a forgotten or moved
    worktree's layout goes or moves with its sessions, at once, so a save
    before the window reports again is right. The report is checked as the
    file is (`readPanes`): depth, panes, and sizes are capped, and a layout
    that cannot be trusted is dropped. After a restart the window puts each
    restored worktree's layout back with its sleeping chips' ids
    (`restoreLayout` in `src/mainview/tiling/layout-state.ts`), made to
    follow the chips there are, unless the worktree was already split in
    this run. A chip that wakes, or a session that sleeps, keeps its tab, its
    place, and its pin under its new id (`renameTabs`). A worktree removed
    or lost from the list takes its layout along (`forgetLayout`), so one
    made again at its folder starts in one pane. A file without `panes`, or
    with one that cannot be read, shows the sessions in one pane, with no
    message. A reload of the window, which keeps its sessions, shows them
    in one pane, as before this was kept, and reports that layout; it opens
    no file or diff tab, so a worktree it reports loses its kept ones from
    the save, while one it does not report keeps them for the next launch.
    Kept file and diff tabs (issue 909) open again before the layout comes
    back, in the same update as the sleeping chips (`restoredDocs` in
    `src/mainview/store/doc-restore.ts`), as kept tabs with new ids. A
    file's path goes through the same checks as a file opened by name
    (`keptFileTarget`): a relative path that steps out, or a path not where
    it was kept as leading, opens no tab. A file outside the worktree is
    read by its complete path, read-only, as one opened through a link; the
    path comes from the app's own file, so a hand-edited file can name any
    file the person may read. A tab open already, as after a
    hand-over from another copy, is not opened twice. The restored files
    are read a few at a time (`readKept` in
    `src/mainview/store/file-viewer.ts`), the selected worktree's first;
    one whose file is missing closes with no message, while a read that
    failed leaves its tab. A restored diff tab reads its diff as any diff
    tab does, and `diffTabsAfterRead` closes it when its change is no
    longer listed, which happens when the worktree's changes are read, as
    when it shows: until then a gone diff stays in the save. A restored
    worktree is reported again at once, so one whose tabs all failed to open
    leaves the save. A moved worktree's layout (issue 530) goes along
    without its file and diff tabs, as the window does not move them.
  - *The shown chip and the selected worktree.* The window's `attend`
    message names the selected worktree's id and the session whose chip
    shows there once one was chosen there (`Attention` in
    `src/shared/attention.ts`). Chips are switched only in the selected
    worktree, so the main process keeps the shown chip of every worktree
    from these reports, with no request at quit, which also works when the
    window no longer answers. A worktree the window never reported in this
    run keeps the chip that showed before, through the restore tags below.
  - *How it opens again.* The file is read once at launch. The window takes
    it once (`takeSavedSessions`, null after that), after its first list of
    repositories was read and its first list of sessions came in
    (`restoreOnce` in `src/mainview/store/terminal-sessions.ts`, the jobs and chips in
    `src/mainview/store/restore.ts`). Every saved session of a listed
    worktree becomes a sleeping chip (`SavedChip` in
    `src/mainview/store/state.ts`) in its saved order, with the saved chip
    of each worktree chosen unless the person chose one there meanwhile.
    Nothing starts then, for an agent or a shell. A sleeping chip is not a
    session: it is not in the list of sessions, so it is not counted,
    notified, or waited for. `chipsOf` puts a worktree's chips in order:
    the saved ones by saved index, each the session that started from it
    if there is one, else the sleeping chip; then the sessions that came
    from none, in the order they started. A session says which saved one it
    started from by `TerminalSession.restored`, the tag it was opened with,
    so a chip is never shown twice, and one that started, was closed, or
    can never start is settled and does not sleep again. The sidebar row
    and the palette take their marks from `rowSessionsOf` (in the same
    file), which follows `chipsOf`: each session, and for each sleeping
    chip of an agent a `SleepingRowSession` (`src/mainview/terminal-format.ts`)
    with its name and its icon from `sleepingChipBrand`. A sleeping shell
    gives none. `describeRowSessions` makes it a mark with `asleep: true`
    and the words "<name>: not started", never counted with the running
    sessions, and ranked last when the row has more marks than places
    (issue 554). Because the order is the chips' order, a chip that starts
    becomes its session's mark in the same place.
    A sleeping chip starts when it is shown, by an explicit wake: the saved
    selected worktree is selected and its chosen chip starts at once;
    selecting another worktree starts its chosen chip; clicking or
    stepping to a sleeping chip starts it; and Start in its pane starts it
    (`wakeChip`). Closing a chip, or the chip beside it, only chooses the
    chip next to it, which stays asleep and shows its pane. A wake goes
    through the ordinary `openTerminal`, after any session already starting
    in that worktree and only if the chip still sleeps and is still the
    chosen one when its turn comes, so stepping through chips with the
    keys starts only the one the person stops on. Every check is made
    there, with `resume` for an agent's conversation, `name` for a renamed
    chip, and `restore`, the saved worktree id and index it opens again. A
    shell is a fresh one in the worktree's folder. When it started, the
    session takes the chip's place and its place as the chosen chip. There
    is no limit on how many start at once: only chips that are shown start.
    Session ids are new, and no screen is saved, so a started chip has a
    fresh screen.
    The pane of a sleeping chip says what will start, such as "Claude Code,
    back in its conversation", "Claude Code, in a new conversation", or
    "Terminal in" the folder, with Start (`describeSleepingChip` in
    `src/mainview/sleeping-chip.ts`). A start that failed leaves the chip
    asleep with why in the pane, and Start tries again. Nothing waits for
    any of this: the window is usable while a session starts.
    A reloaded window does not get the sleeping chips back: the engine
    answers `takeSavedSessions` once per run, so a reload hides the chips
    that still sleep for the rest of the run, and the next launch brings
    them back from what is carried.
  - *What is skipped.* A saved worktree that Timber no longer lists, whose
    folder is gone, or whose repository was removed or is unavailable, is
    skipped without a word. An agent that Settings no longer has cannot
    start: its chip is dropped when it is shown and started, and the pane
    says why, as for any session that did not start. A worktree that is
    removed while the app runs drops its sleeping chips and its saved
    sessions (`forgetSavedSessions`), and Start is disabled while Timber
    removes it.
  - *An agent typed into a Terminal chip.* When the person opens a
    Terminal and types `claude`, `codex`, `grok`, `cursor-agent`, or the
    executable of an agent row in Settings, the chip comes back as that
    agent, in the same conversation, by one rule for every agent of the
    registry, with no code for one agent alone.
    - *Which agent.* At quit the main process reads the program in front of
      each Terminal chip's shell: the terminal's foreground process group
      (`tpgid` in the shell's `/proc/<pid>/stat`), every process in it, its
      arguments, the file it runs, its folder, its start, and of its
      environment only the agents' folder variables, `XDG_CONFIG_HOME`, and
      `HOME` (`readForeground` in `src/bun/foreground.ts`, one pass over
      `/proc` for all chips). A shell at its prompt has nothing in front.
      `typedAgent` (`src/shared/typed-agent.ts`, pure, so the window can use
      it too, #512) matches each program by the name it was started as, the
      file it runs, and the script it runs under an interpreter (`sh`,
      `bash`, `node`, ...): first an agent row whose own executable has that
      name (a wrapper such as `claude-work`), then the registry
      (`agentByExecutable`). The program nearest the shell wins, so an agent
      that runs another agent as a tool is still itself; two agents side by
      side, neither started by the other, are none. A wrapper script that
      runs the agent as its child gives the name and the row, and the child
      gives the process, its folder, and its conversation. The row must have
      nothing after its executable, so a restart adds nothing the person
      never typed (such as an option that skips permissions), and must keep
      its conversations in the folder the program uses, from the program's
      own environment; a row of the same agent with that folder matches by
      folder alone (a wrapper that replaced itself with the agent). The
      program must run in the chip's worktree or a folder inside it, links
      followed: one that was started after a `cd` out of the worktree would
      come back in the wrong folder. One in a subfolder is saved with it
      (`SavedTyped.cwd`, relative, issue 953) and starts there again
      (`subfolderIn` in `src/bun/worktree-subfolder.ts`, which checks on
      disk that it is still a folder inside the worktree, links followed);
      when it is gone, it starts in the worktree with a note saying so. An
      older version reads no subfolder and starts it in the worktree.
    - *Which conversation.* By the agent's layout in the registry
      (`resume.conversations`), in the folder the program uses: exactly
      from the agent's own record of its process where it keeps one (Claude
      Code's `<config>/sessions/<pid>.json`, see
      [going back to a conversation](#going-back-to-a-conversation)); else
      from the recipe's own words and a UUID among the program's arguments
      (`codex resume <uuid>`, `claude --resume <uuid>`); else by the search
      at quit (Codex, Cursor CLI, and Grok Build), only when it is the only
      session of that agent in its worktree and folder (for Codex, several
      there may be told apart by when each started, see
      [going back to a conversation](#going-back-to-a-conversation)), no session of that
      agent the app started ended there since it started, its arguments
      leave room for the words that go back, by the rule the start follows
      (`startsAsTyped`: no subcommand, prompt to an agent whose
      subcommands are not listed, pick, or group of short
      options that picks, and not the recipe's own word with no id, such as
      `codex resume --last`), and exactly one conversation began there
      within 30 seconds of the program's start: a rival typed agent that
      ended is never seen ending, and one begun later may be its. It must still be
      there (`exists`), and no other session may have it.
    - *How it comes back.* Saved as a terminal with `typed`: the agent of
      the registry, the row it matched, the name it was typed as, and the
      conversation; never its arguments, which can hold keys or a prompt.
      With no row, also `folder`, the folder it kept its conversations in
      as a full path, when that is not the one the app would give it by its
      name, as a wrapper such as `claude-personal` that sets
      `CLAUDE_CONFIG_DIR` and runs `claude` leaves it; started by its name,
      it gets its folder variable set to it (`typedLaunchOf` in
      `src/bun/terminals.ts`), and its conversation is looked for there.
      A folder beside a row, or one that is not a full path on one line, is
      not read (`readTyped`).
      The window opens it as the shell it was, with its restore tag; the
      main process takes the typed agent from the file it read, once per
      tag (`typedAt` in `src/bun/session-layout.ts`), never from the
      request. It starts from the row when the row still runs that agent,
      still has nothing after its executable, and leaves room for the words
      that go back (`resumableAgent`), else
      by the name it was typed as, found on the PATH and checked again to
      be that agent, with only the words that go back (`claude --resume
      <uuid>`, `codex resume <uuid>`). It runs as an agent session, and
      is saved again the same way at the next quit, its conversation read
      again from its own process.
    - *Never fresh, never the wrong conversation.* A typed agent with no way
      back to a conversation, whose conversation is not found or not told
      apart, whose folder is not the one its row gives it when it matched a
      row (by its name, any folder is kept with it, see above), or whose
      row left Settings with a name that is not the agent's own, is saved
      as a plain shell. At launch, one whose executable is not found, or
      whose conversation is gone, opens as a shell with a dim line, "Claude
      Code could not go back to its conversation, so this is a shell."
      (`typedShellNote`), never as a fresh agent.
    - *The chip's mark while it runs (#512).* The same two parts also run
      while the app is open (`createTypedWatch` in
      `src/bun/typed-watch.ts`, wired in `src/bun/index.ts`), but only for
      a shell that is active (#732). The sessions tell each running
      session that printed something or was typed into, and each one
      taken over from the session host (`onActive` of
      `createTerminalSessions`). A Terminal chip's shell is then checked
      at once, and at most every 500 ms while it stays active, so a shell
      that streams output is read at most twice a second. It is checked
      once more 1.5 s after its last activity, so an agent that quit shows
      `>_` again. A safety check reads every shell every 30 s; a shell that
      stays idle gets nothing else. A check is never run inside the output
      path: it waits for a timer, even one of no time. Each check keeps no
      environment variables, and tells `terminals.markTyped` only what
      changed. It reads only the stat files of the shells it checks
      (`createForegroundWatch` in `src/bun/foreground.ts`, #605) and lists
      `/proc` only for a group that is new in front of its shell, or whose
      time to be read again came: 0.5, 1.5, 3.5, 7.5, and 15.5 s after it
      came in front (a shell gives the terminal to the group before its
      program runs), then every 15 s, at the first check after each. A
      program that starts or ends inside a group that stays (`npx claude`
      that first downloads, or a script that runs the agent after something
      else) is seen at the first check after the group's next read time;
      for a quiet shell that can be the safety check. An agent typed at the
      prompt is marked within about a second, by the check its first output
      brings, and cleared within about 2 s of its end, as is a wrapper that
      ends with its agent. The read at quit is not cached. The chip's
      `TerminalSession.typed` (`program` and the name it
      was typed as) is then set, and left out again when the agent exits or
      when the shell ends. The window
      shows the agent's mark and says its name; it never reads the foreground.
    - *Platforms.* The foreground is read on Linux only. On macOS and
      Windows nothing is found, and a Terminal chip comes back as a fresh
      shell, as before.
  - *What is carried.* The main process keeps, in memory, what came of each
    saved session in this run, from the `restore` tag and the outcome of
    its `openTerminal` (`SavedCarry` in `src/shared/saved-sessions.ts`).
    At quit every saved session is either running again, or carried to the
    next save in its saved order among the others: a chip that never showed
    in this run and slept all of it, which is no miss and keeps the miss
    count it had, one the window had not reached by quit or by a reload, one
    in a repository that was unavailable or a worktree whose folder was
    missing, and one that failed to start (its agent not on the PATH that
    day), which counts a miss and is dropped after three launches in a row,
    so nothing fails at every launch. The sessions started in an order of
    their own are saved in the order of their chips: those that came from a
    saved one by saved index, then the others in the order they started
    (`buildSavedSessions`). A saved session is dropped when it started again
    (from then on its running session counts, and closing it closes it),
    when its agent left Settings, when the person closed its sleeping chip
    (`dropSavedSession`, which settles it as a started one is settled),
    or when the window found its worktree gone (`forgetSavedSessions`,
    `goneSavedWorktrees` in `src/mainview/store/restore.ts`): not listed in
    a repository that was read well with every worktree's folder there, or,
    with every repository read well, in none of them. A missing folder
    changes a worktree's id (`worktreeId`), so while one is missing nothing
    of that repository is forgotten. The next held-back write leaves them
    out.
  - *Versions.* The file has `version: 1`. One that cannot be read is moved
    to `sessions.json.damaged`, with a warning in the log, and nothing
    opens. One of a later version is left as it is, nothing opens, and
    nothing is saved in that run, so the newer app finds it again. Inside a
    good file nothing is fatal: what cannot be trusted is dropped piece by
    piece, a conversation id is kept only as a UUID, names are cleaned as a
    rename is, and at most 200 worktrees of 50 sessions are read. A file
    over 4 MiB is not read at all and is treated as damaged. Worktree ids
    are keys of an object with no prototype, so an id such as `__proto__`
    is only a key. A save never holds more than is read: at most 50
    sessions of a worktree and 200 worktrees, those with running sessions
    first.
  - *Cost.* The save is one small write: 200 worktrees of 5 sessions are
    under 100 KB and under 10 ms in the tests, after a Codex search that
    may take 300 ms in all (see below), so a quit waits under half a
    second. The existing two second close wait is unchanged.
- **Sleep and snooze (issue 533).** A session can be put to sleep to free
  memory: it ends as Close ends it, and its chip stays in its place as a
  sleeping chip, which Start brings back as a chip of the last run starts,
  an agent in its own conversation. What it printed is not kept.
  - *Who can sleep.* `SessionLayout.sleepable` and `sleep`
    (`src/bun/session-layout.ts`) read every running session as a save at
    quit would, so the same rules tell conversations apart. An agent sleeps
    when its conversation is known, or when the app gave it an id its
    agent never wrote, so it had none yet; a shell sleeps unless a program
    runs in front of it that is not a typed agent with a known
    conversation. Otherwise the reason is said (`SLEEP_REFUSALS` in
    `src/shared/sleep.ts`), and the chip menu's Sleep, the session
    controls' Sleep, and the worktree menu's Snooze are off with it. A
    Timber command or an editor session never sleeps, so a worktree with
    one running cannot be snoozed.
  - *A workflow's own agent (issue 640).* A workflow that sets its own agent
    command starts it as Timber gives it, with no row in Settings. When
    the agent it is by its name takes the id of a new conversation
    (Claude Code, Grok Build, Qwen Code, Pi) and its arguments leave room
    for it, the app gives it one first, as an agent from Settings gets
    one (issue 1043): `claude --session-id <uuid> '/implement ABU-1162'`,
    shown so in the session's command and kept as its
    `RunningSession.conversation`. An arena attempt's agent gets one the
    same way. `RunningSession.workflow` names the
    workflow for such a session (null for a workflow that starts a
    Settings agent, which sleeps as any agent from Settings). `sleepable`
    and `sleep` read it as an arena attempt's agent is read
    (`readsAsTyped` in `src/shared/sleep.ts`, which the mock engine calls
    too): from its own process, by its own name and never as a Settings
    row, only when it is the agent the command named and runs in the
    worktree's folder. A command that names no agent, such as a
    `claude-personal` wrapper script, reads as the one agent in front of
    it; an attempt's command always names its agent. Such a wrapper's
    folder is kept with the sleeping chip (`SavedTyped.folder`), so Start
    sets it again. Its conversation is found by its process (Claude
    Code), else by a UUID in its arguments, such as the id the app gave
    it, which is never searched for, else by the search when it is
    the only session of that agent in its worktree and folder and its
    arguments pick no conversation. Unlike an attempt's, a workflow's
    arguments are its own and may pick one, so a first argument such as a
    prompt keeps the search from being trusted: such a Codex stays awake.
    Found, it sleeps as its agent typed into a Terminal chip, keeping its
    chip's name (`RunningSession.name` is the chip's name for it), so the
    woken chip keeps that name as one the person gave. Start brings the
    agent back by its own name in its conversation, without the
    workflow's arguments, the same as an attempt. One given an id that it
    has not written yet stays running with the reason below, since its
    chip would come back as a shell; a Claude Code given a prompt writes
    it at once, and the save at quit reads it again meanwhile. A wrapper
    that names no agent gets no id, so its conversation is still found
    as above. Not found, or not an
    agent Timber knows, it keeps running with
    `workflowSleepRefusal`: "It runs the <workflow> workflow's own
    command, and Timber could not find that agent's conversation.", and a
    snooze of its worktree puts none to sleep. Two such agents of one
    program in one worktree are never searched for, and one conversation
    found for both is kept for neither, so they never trade. It is read
    the same way at quit (`QUIT_READING` in `session-layout.ts`; the mock
    engine saves it as it would sleep), so a running one found in its
    conversation comes back after a restart as its agent typed into a
    Terminal chip under its chip's name; one not found is left out of the
    file, as an agent with no name always was. An arena attempt's agent is
    read at quit too (issue 791), though only with `attempts` when asked to
    sleep: found in its conversation, it is saved as its agent typed into
    a Terminal chip under its chip's name, its label such as codex-1
    (`RunningSession.label`, set from the chip's name while it runs an
    attempt's agent; `underLabels` in `session-layout.ts` puts it in
    `name` at quit only), and Start brings it back by the agent's own name
    without the task or Timber's other arguments. Not found, as for a
    one-turn tool such as Amp mid-turn or an agent with no resume recipe,
    it is left out of the file, as before. The mock engine saves both as
    they would sleep (`savedAtQuit` in `mock-terminals.ts`). All the typed
    agents read at quit share one search deadline
    (`CONVERSATION_SEARCH_MILLISECONDS`): Claude Code is found by its
    process at once, while a Codex attempt is searched for, so with many
    attempts some may run out of time and be left out. Finding them reads
    /proc, so on macOS and Windows they stay awake and are not saved at
    quit.
  - *How.* `createSessionSleep` (`src/bun/session-sleep.ts`) takes one
    request at a time. The layout keeps each slept session in the carry
    (`SavedCarry.put`, `src/shared/saved-sessions.ts`) with `asleep`, at the
    index it was restored from if it came from a saved chip, so sleeping one
    session again and again uses one entry, else at the index of a chip
    closed in this run, else at a new index, up to 50 a worktree. A
    worktree the window finds gone loses its entries, so one made again at
    the same folder never brings them back. The window is told (`sessionsSlept`) before the sessions
    close, so each chip turns into its sleeping chip in one update
    (`withSleptSessions` in `src/mainview/store/state.ts`), and then each
    closes. A snooze sleeps every running session of the worktree or none,
    also none when the worktree has no room for all of them, closes the
    ones that had ended, and marks the worktree `snoozed`.
  - *Staying asleep.* Showing a chip that was put to sleep, or any chip of a
    snoozed worktree, starts nothing (`staysAsleep`); only Start does.
    Wake in the worktree menu starts every sleeping chip of the worktree, one
    after another. Start on one chip, or any session that runs in the
    worktree however it started, such as a chop's, ends the snooze, and a removed worktree's snooze is forgotten with it. A
    snoozed row says only its name and "snoozed", in the theme's
    `--snoozed`, and is described as "Snoozed."
  - *Idle.* Settings, Agents, "Put idle agents to sleep" (`idleSleep`,
    `src/shared/idle-sleep.ts`): Never by default, or 15, 30, 60, or 120
    minutes. Once a minute the main process puts to sleep each agent whose
    status hook says idle or done, as do its subagents, with nothing
    printed or typed for that long (`lastActive`, set by output, typing,
    and paste in `src/bun/terminals.ts`), not shown in a visible window,
    and that could come back. Working, Needs you, Error, an unknown status,
    and shells are never put to sleep by the timer: a Terminal chip only
    while an agent typed into it runs with its known conversation. One it could not put to
    sleep is not tried again until it was active. Its chip says "Put to
    sleep after N minutes idle."
  - *Saved.* `asleep`, `idle` (whole minutes, 1 to 1440, only with
    `asleep`), and a worktree's `snoozed` are written to `sessions.json` at
    quit with the rest, so both survive a restart; a file without them
    reads as before. A sleep is written within a few seconds, held back as
    every change is (see *When it is saved* above), so a crash loses only
    the sleeps of its last seconds. A session put to sleep is left out of
    those writes until it closed, so it is never saved both running and
    asleep.
  - *Limits.* A window that reloads while the app runs loses the chips put
    to sleep in this run, as it loses the saved chips; they come back after
    a restart. A session woken from a sleeping chip and then closed keeps
    its index taken until the next launch. Whether a session can sleep is
    asked when a menu opens, and at most every 10 seconds when its chip
    shows, since it reads every session's processes and conversations. After a restart the chips follow the file's order, in which a
    session put to sleep that had no saved chip comes before the sessions
    that ran, so the order may differ from the one before.
- **Windows.** Sessions run on ConPTY through node-pty 1.1.0, with the
  `conpty.dll` and `OpenConsole.exe` it ships (ConPTY 1.23.251008001 from
  Windows Terminal), not the ConPTY in Windows: that one drops the status
  probe's answer and answers `CSI c` itself (see "Agent status"). What
  differs (`src/bun/terminals.ts`, `src/bun/pseudo-terminal.ts`):
  - *The pseudo terminal.* `startPseudoTerminal` picks node-pty on Windows,
    with `useConptyDll`, and `Bun.Terminal` elsewhere. node-pty is required
    at run time, only on Windows, and only when its prebuilt ConPTY for the
    machine's architecture is there; otherwise Windows' own ConPTY through
    `Bun.Terminal` (Bun 1.4.4 has it) runs the session, without agent status
    for programs like Claude Code. Its install scripts are not run
    (`"trustedDependencies": []` in package.json), so no install compiles
    it; Windows uses its prebuilt files. The Windows build copies its
    JavaScript and the prebuilt files for the build machine's architecture
    beside the main process's bundle (`electrobun.config.ts`), about 2 MB.
    Its license and ConPTY's are in `licenses/node-pty.txt`.
  - *The startup query.* This ConPTY asks the terminal for `CSI c` when it
    starts and holds the program back until it is answered, or for 3
    seconds. The app answers that one itself (`createStartupQuery`), as
    xterm.js would, and takes it out of the output, so a session the window
    does not show starts at once and the window does not answer twice.
    Every later `CSI c` is the program's, and the window answers it.
  - *The shell* is PowerShell 7 (`pwsh.exe`) when it is on the PATH, else
    Windows PowerShell, else `ComSpec`, else cmd.exe from the system folder
    (`pickWindowsShell` in `src/shared/terminal.ts`). `SHELL` is not read,
    because Git Bash sets it to a POSIX path.
  - *Hanging up.* Windows has no sessions or process groups to signal.
    Closing the pseudo console tells every process attached to it to close;
    a `ping` running in the shell ended with it within milliseconds. That is
    what happens when a session is closed and when its shell ends by itself.
    A program that ignores it was not tried; the kill below is for that.
  - *Killing.* What still runs after the wait is ended with the shell's
    whole process tree, `taskkill /PID <pid> /T /F` from the system folder
    (`killProcessTree` in `src/bun/process-session.ts`). taskkill follows
    parent process ids, so it reaches only what the shell started while the
    shell still runs. A program that leaves the console on purpose, as a
    daemon does with `setsid` on Linux, goes on.
  - *Agents* must be their own executables. One that resolves to a `.cmd` or
    `.bat` file, such as an npm launcher, is refused with a message, as
    "Open in editor" does (`isWindowsBatch` in `src/bun/find-executable.ts`):
    cmd.exe would read `&`, `%`, and `^` in its arguments again. Claude
    Code's and Codex's own installers put a `.exe` on the PATH.
  - *The status probe's answer* goes in as win32-input-mode key events,
    which both ConPTYs read (see "Agent status").
  - Where there is neither node-pty nor `Bun.Terminal` on Windows,
    `openTerminal` answers that terminals are not supported there, and
    nothing starts.
  - Shell integration (OSC 133 prompts) is not set up for PowerShell, and
    the shell cannot be chosen in Settings yet.
- **Side by side.** Each pane of a worktree has its own tab strip, and a
  multiplexer starts from "+" like an agent. See
  [Tab groups and multiplexers](#tab-groups-and-multiplexers). Why, and what
  was measured, is in
  [decision 0001](decisions/0001-side-by-side-sessions.md).
- **Not built.** Keeping what a session printed after a restart, keeping
  sessions running while the app is closed.

In `bun run dev:web` the mock engine acts out a shell that echoes what is
typed and knows `pwd`, `clear`, `exit`, and `sample`, which prints a box,
the colors, and wide characters for looking at how a terminal draws. `timberMock.requestQuit()` acts
out quitting, `timberMock.endTerminal(id, code)` a shell that exits by
itself, and `timberMock.failTerminals({ outcome: "unsupported", message })`
a terminal that cannot start (`null` to undo). The open sessions are saved
to the browser's localStorage (`timber-app.mock.sessions`) as quitting saves
them, when the page goes away and on `timberMock.saveSessionsNow()`, so a
reload opens them again; `timberMock.missingConversations([id])` acts out a
conversation that is gone.

### The terminal sessions module

`src/mainview/store/terminal-sessions.ts` owns the app's rules for starting
and ending terminal and agent sessions, and for their sleeping chips. The
store composes it (`createTerminalSessions`) first, before anything that
updates the state, and keeps its members (`openTerminal`, `startSessionsIn`,
`readSetupWait`, `closeTerminal`, `renameTerminal`, `watchTerminal`,
`startSavedChip`, `checkSleepable`, `sleepSession`, `snoozeWorktree`,
`wakeWorktree`) as one-line layers over it, and passes it the engine's
events (`terminalOutput`, `sessionsSlept`, `savedSessionsHandedOver`) and
the first list of sessions (`listed`). The host gives it a `Pick` of
the engine (the terminal requests, `sleepable`, `sleepSessions`,
`setSnoozed`, the saved-session requests, and `readTimberSettings`), a
`Pick` of the state, what is on screen (`onScreen`), and the store's own
steps it needs (`update`, `track`, `showToast`, `select`, `showWorkspace`,
`listedReported`, `keepAgentStarts`). The host calls them late. The arena
sessions module uses it through `holdChips`; it never calls the arena
sessions module.

- **Held chips.** `holdChips(worktree)` holds a worktree's sleeping chips
  while Timber moves its folder (issue 530, issue 1042), and returns a
  handle: `endOrphanTerminals` keeps held chips and their pane layout
  through a reload. `moveTo(after)` moves the engine's saved sessions
  (`moveSavedSessions`), the pane layout (`moveLayout`), and the chips,
  chosen chip, snooze, and selection (`withWorktreeMoved`), selects the new
  worktree if the old one was selected when held, releases the hold, and
  wakes the chips there; to the same worktree it only releases and wakes.
  `drop()` releases the hold and drops the chips and the pane layout.
  `tests/terminal-sessions.test.ts` tests a reload during a move, also
  while the saved sessions move.

- **Starts in turn.** `openTerminal` drops a second ask while one is being
  answered in the same worktree (by `terminalKey`, through the
  `open-terminal` operation), starts nothing in a worktree being removed,
  and says in the pane why a start failed. `openTerminalInTurn` waits for
  the worktree's turn instead (`terminalTurn`). A chip closed while its
  session started closes that session.
- **Setup first.** `startSessionsIn` starts setup, then the agent, which
  waits for setup to succeed when Timber's `wait_for_setup` asks
  (`readSetupWait`); until then the module keeps it in `setupEndings`, its
  own state. The store's `terminalChanged` passes
  each change to `settleSetupEnding`, and asks `timberSessionStopped`
  whether a Timber session stopped.
- **Sleeping chips.** Waking (`wakeShown`, `wakeIfMoved`, `wakeChip`,
  `wakeWorktree`), putting to sleep (`sleepSession`, `snoozeWorktree`,
  `sessionsSlept`), and dropping chips whose worktree is gone
  (`dropSleepingChips`). The sessions of the last run show once
  (`restoreOnce`), after the store's first full list read and its first list
  of sessions (`listed`), and again when another copy hands them over.
- **Ending.** `endOrphanTerminals` and `closeTerminalsOf` end the sessions
  of a worktree that is gone and drop its sleeping chips, but not those of
  an arena winner on its way to its new folder.
- **Stays in the store.** Showing a session and moving between sessions
  (`showSession`, `revealSession`, `stepSession`, the jumps), since they
  move file and diff tabs, the layout, and the sidebar; and
  `terminalChanged`, which also tells bots, reviews, fetches, and status
  hooks. `chipOverDocs` and `shownNow` are pure in
  `src/mainview/store/state.ts`, for both.
- **Tests.** `tests/terminal-sessions.test.ts` drives it with a fake engine,
  plain state, and host functions that record their calls, with no store
  and no component: starts dropped or in turn, a chip closed while it
  starts, a snooze a session refuses, ending a lost worktree's sessions
  beside a moving arena winner, an agent waiting for setup, and the
  sessions of the last run asked for once. The store's own tests, such as
  `tests/sessions.test.tsx` and `tests/session-restore.test.tsx`, keep the
  wiring.

### Kept sessions (issue 171)

Settings, Terminal, "Keep sessions running when Timber quits" (`keepSessions`,
off by default, Linux x64 only so far) keeps sessions started afterwards
running when the app quits. The reasons and the options not chosen are in
[the decision record](decision-kept-sessions.md); this is what is built.

- **The host.** A second Bun process, `src/bun/session-host.ts`, with
  `src/bun/session-host-core.ts` behind it. It owns the pseudo terminals of
  kept sessions (`startPseudoTerminal`), keeps each session's last 512 KiB of
  output and the app's record of the session, reads status (OSC 7501, OSC
  133, paste mode) and answers probes, and ends itself when it holds no
  session and no app is attached. It never loads Electrobun, so the app's own
  Bun runs it. `bun run build:host` bundles it to `dist-host/session-host.js`,
  which `electrobun.config.ts` copies into the app as `bun/session-host.js`;
  `start`, `dev`, `build`, and `build:canary` run the step. With the setting
  off, with no kept session, and on any other platform, no host is made or
  touched.
- **Where it listens.** A Unix socket `host.sock` and a token file `token`
  (mode 0600) in a folder of mode 0700 under `$XDG_RUNTIME_DIR` (else the
  settings folder), `timber-app-host-<channel>`, and for a copy run from
  source `timber-app-host-dev-<hash of the checkout>`
  (`src/bun/host-paths.ts`). The path must fit 107 bytes, else Settings says
  why sessions cannot be kept.
- **The protocol.** `src/shared/host-protocol.ts`: length-prefixed frames, a
  JSON header and the output as the body, a version in the first frame
  (`PROTOCOL_VERSION`). Client and host builds need not match: the host
  attaches an app of its version or newer, and the app speaks the host's
  version (`canSend`), reading a host from `MIN_HOST_VERSION` up to its own;
  an older app is a visitor and a host out of that range is foreign, both able
  only to count and stop the sessions. Each side ignores a message type it
  does not know. Changes are additive, each bumps the version and adds
  `tests/fixtures/host-protocol/v<N>.json`, and frames carry nothing tied to
  one platform (see "Changing the protocol" in
  docs/decision-kept-sessions.md). The framing, both hellos' `version`, the
  token, the session list, `stop-all`, and `lost` are frozen for good. One app is attached at a time; a second one of the
  channel takes over, and the first, sent `lost`, shows a note that another
  window took the sessions and quits without ending them, but only when that loses no in-app session and no unsaved file; otherwise it stays open with the note and its own quit asks (a host that dies is
  told apart: see *When the host dies* below). Each session also carries what
  the app knows beside its record (`KeptCarry`: agent, conversation, folder,
  typed agent, start time) and its size, so the app that takes it over keeps
  agents across the next quit save and can match them by conversation after a
  crash. Every connect, not only the launch attach, hands the sessions it
  finds to be taken over and shown.
- **The client.** `src/bun/kept-sessions.ts` (`createHostClient`) attaches or
  starts a host, and gives `terminals.ts` a `KeptTerminal` that looks like a
  `PseudoTerminal`, so the scanner, paste mode, chop typing, and flow control
  stay in the app. A host newer than the app, or older than
  `MIN_HOST_VERSION`, is counted as foreign and never used, and a start says
  which of the two it is.
- **In `terminals.ts`.** The `host` and `keepSessions` dependencies; with the
  setting off the host gets no call at all. A kept session's `TerminalSession`
  has `kept: true`. `adopt` takes over the sessions a host held at launch,
  each with the output it kept, nothing typed, and its status as the host
  read it.
- **Quitting.** The quit table, with *k* kept sessions and *n* sessions the
  app itself holds:

  | Quit through | *n* = 0 | *n* > 0 |
  | --- | --- | --- |
  | The Quit dialog | quits at once, kept sessions run on | asks: Cancel, "Stop all and quit" (ends the *k* kept ones too), "Quit" (ends the *n*, detaches from the *k*) |
  | The window could not ask, SIGTERM | ends the *n*, keeps the *k* | same |
  | The last-moment quit in `guardQuit` | drops the connection only | ends the *n*, drops the connection |
  | Restart now (Settings) | keeps the *k*; the new app reattaches | same |
  | Uninstall | ends the *k* first, and stops if that fails | same |

  `QuitRequest` is `{live, kept}`; `confirmQuit({stopKept})` carries the choice.
  Settings, Terminal shows "N sessions running in the background" with Stop
  all whenever a host holds sessions, whatever the setting says now.
- **Without the app.** `bun session-host.js --stop-all [--socket <path>]`
  stops every kept session and the host of every `timber-app-host-*` folder
  under `$XDG_RUNTIME_DIR` and under the settings folder, or of one socket. The
  app also finds a host in the folder it did not choose (`findHostPaths`).
- **While the app is away.** `src/bun/session-host-alerts.ts` raises the
  notices (D-Bus, `src/bun/desktop-notices.ts`) and sounds
  (`src/bun/sounds.ts`) of [agent status](#agent-status) for Needs you, Done,
  Error, and a crashed agent, from the settings the app last pushed
  (`settings` frame), only while no app is attached; it withdraws them when
  one attaches. A click on a notice starts the installed app and shows that
  session; a copy run from source does nothing. Nothing reaches a phone while
  the app is closed: the phone bridge lives in the app.
- **The handoff and status folders.** A kept session's `TIMBER_APP_HANDOFF`
  and `TIMBER_APP_STATUS` point into folders the host makes (mode 0700). The
  host queues `timber new` records for the next attach and forwards hook
  lines and task lines while an app is attached (see [status hooks](#status-hooks)
  and [task lines](#task-lines-issue-1088)).
- **The saved layout.** `sessions.json` stores, for a kept session, `kept`:
  its session id, written while the app runs too, so a kill leaves the ids. A saved session that a kept session stands for is not
  started again and counts as opened (`src/bun/session-layout.ts`,
  `src/shared/saved-sessions.ts`).
- **Preferences and restart.** `keepSessions` is not marked `restart: true`,
  so saving it offers no restart: it applies to sessions started after it is
  turned on, and the hint says so. The restart prompt counts only the
  sessions that would end.
- **Updating and uninstalling.** An update leaves a host running, and the new
  app reattaches to it when the host is not older than `MIN_HOST_VERSION`,
  speaking the host's version. The update does not ask and does not end kept
  sessions; a host too old (or, after a downgrade, newer) is "foreign":
  new sessions then run in the app, not kept, and Settings offers Stop all for
  it (this has run in tests only). Settings' Stop all and uninstall go through
  the sessions' own stop path (`terminals.stopKept`). The host runs with the
  home folder as its working directory. As observed, a new build's
  `bin/launcher` renames `app` to `app.previous`, deletes it, and installs fresh,
  without ending a running app; processes running from the old `app`, the host
  included, keep running; and the app it starts stays in the caller's process
  session, so a launcher run from a kept shell needs `setsid`. Both copies of the
  app then run at once; see *One copy owns it* under "After a restart".
- **When the host dies** (issue 953). A host killed with its sessions, as
  systemd did when one agent's browser ran out of memory, no longer loses
  its agents. Each held-back save while the app runs (`textNow` in
  `src/bun/session-layout.ts`) keeps what it read of each session
  (`lastRead`): its agent, account folder, subfolder, and conversation,
  read while its processes are there to read. While an agent with a way
  back, or a program in front of a Terminal chip, is not found in its
  conversation yet, the sessions are read again every 30 seconds, so one
  written after the agent started is caught; up to 20 times in a row for
  the same sessions, since a program in front may be no agent at all. When the host
  goes away, `hostLost` in `src/bun/terminals.ts` asks `asleepInstead`
  first, while the sessions are still listed: `SessionSleep.lost`
  (`src/bun/session-sleep.ts`) has `SessionLayout.lost` keep each agent
  that last save found whole as asleep, exactly as Sleep keeps one, and
  tells the window through `sessionsSlept` with `lost` set (`SessionsLost`
  in `src/shared/sleep.ts`). Those sessions are forgotten as a session put
  to sleep is, so each chip turns into its sleeping chip in place, without
  a restart, and nothing starts until its chip is opened. The window shows
  what happened and how many conversations can be resumed (`lostMessage`).
  A shell ends with the note that the host went away, as before, and an
  agent whose conversation was not known ends with a note that says so,
  and is counted in the message, rather than come back in a new
  conversation without a word. A guest copy, or one quitting, keeps nothing
  and the sessions end with their notes. After an app restart or a reboot
  the saved sessions hold the same agents from the last save while they
  ran, with their host ids, and since no host takes them over they come
  back as saved chips.
- **An agent killed alone** (issue 953). An agent the app started (from
  Settings or a chop) that ends by a signal goes through the same
  `asleepInstead`, with `killed`: when the last save found it whole it
  sleeps in its conversation, with a message, instead of going on as a
  shell. This holds for sessions the app runs too, whose leftovers are
  ended after the time a close gives them; a kept one is dismissed at the
  host, so the next launch does not take the ended session over in place of
  its sleeping chip. Not for the signals a person sends on purpose
  (SIGINT, SIGHUP, SIGTERM, SIGQUIT: `DELIBERATE_SIGNALS`), and not for a
  session Stop all ended or tried to. Otherwise it goes on as a shell, as
  before, its end shown on the shell. An agent typed into a Terminal chip that is killed alone
  cannot be told from one that exited: the shell owns it, and the app does
  not hear how it ended. It ends as before.
- **The host's own systemd scope** (issue 953). On Linux the host starts
  as `systemd-run --user --scope --collect --quiet -p OOMPolicy=continue
  --description="Timber session host" -- <bun> session-host.js ...`
  (`hostScope` in `src/bun/kept-sessions.ts`), when `systemd-run` is on
  the path and a probe with `true` makes such a scope, asked once per
  environment; otherwise it starts as before. In the scope of the app that
  started it, the kernel's memory kill of one session's process made
  systemd stop the whole scope (`OOMPolicy=stop`, the default): the host
  and every session in it. In its own scope with `continue`, only that
  process ends, and a kill in a session no longer stops the app either.
  `--scope` runs the host in place, so its environment, folder, and
  process id are its own. Not covered: a host already running when the app
  is updated stays in its old scope until it ends; sessions the app runs
  itself (`keepSessions` off) stay in the app's scope; and where
  systemd-oomd is on, it can still kill the whole scope, host included,
  when the system is short of memory, and the sleeping chips above are
  then the way back. No real memory kill was run in tests.
- **Not built.** macOS and Windows (see [the decision record](decision-kept-sessions.md#platforms)).

## Rebasing a worktree

The Rebase dialog runs `timber rebase --result-file` and reads the record,
so it says how the rebase really ended: rebased, already up to date, stopped
on conflicts, refused, or failed. Every Timber the app accepts as ready
(`REQUIRED_TIMBER_VERSION` in `src/shared/timber-version.ts`) writes this
record, so there is no other way to rebase. Like every dialog, it shows only
while Timber is ready (`Dialogs`); until then the window shows the Timber
notice instead.

- **Entry.** The Rebase control in the workspace header opens the dialog
  for the selected worktree (`src/mainview/components/RebaseDialog.tsx`).
  "Rebase…" in a sidebar row's menu (issue 758) opens it for that row's
  worktree, without selecting it (`worktreeMenuChoice` in
  `src/mainview/worktree-menu-format.ts`). Both are disabled, with the same
  note, while Timber removes the worktree or its folder is missing
  (`rebaseReason` in `src/mainview/workspace-actions-format.ts`). A primary
  checkout whose base is its own upstream has Pull in its place, in the
  More menu, the row's menu, and the palette (see "Fallback base" under
  [the worktree list](#the-worktree-list)).
- **Onto.** A `BranchField` over the `listBranches` capability, which takes
  any typed ref. Timber reads a plain name as a branch on a remote, so a
  local branch is given to Timber as `refs/heads/<name>`, and a
  remote-tracking one as `<remote>/<branch>` (`rebaseBases` in
  `src/shared/rebase-command.ts`, a `BaseSuggestion` with that `selector`).
  The list shows each by its `name` (`baseName`: `main`, or the full ref
  when the name could be misread) and its kind. The dialog holds a
  `BaseEntry`: the text the field shows, and `local`, the full ref of a
  local branch picked from the list or filled in as the saved base, which
  `BranchField` marks "local" in the field (its `local` prop, named in the
  input's `aria-describedby`). `pickedBase` makes one from a pick; any
  edit to the text makes a `typedBase` with no `local`, so a typed `main`
  is passed as typed and Timber reads it as the remote branch, while a
  typed `refs/heads/main` passes as it is. `baseArgument` is what Timber
  gets, and the footer's command is built from it, so it always shows the
  exact ref. The list is matched against the shown names, and the checked
  row is the one whose `selector` the field holds, so a typed `main` checks
  no local row. Set base and Set up with Timber hold their Base field the
  same way. The spaces around the text are left off. Empty passes no
  `--base`, and Timber chooses, starting with the base it saved for the
  worktree.
- **Starting from the saved base.** The field starts as the worktree's saved
  base (`initialOnto`): a local one by its name with its full ref held, a
  remote one as `<remote>/<branch>`, as the list had it when the dialog
  opened, and the list names it "saved base" (`BranchField`'s `browse`, which
  lists every branch until the person types: `browsedBranches`). Only a base Timber reported as
  assigned or as a commit is filled in, a commit by its full hash, since
  Timber refuses an abbreviated one; the line under the
  field names it as `a1b2c3d` (`describeOnto`). A
  worktree with no saved base says "No saved base",
  invalid metadata shows Timber's reason as a warning, and both leave the
  field empty, as does a Timber that reports no base, for which the dialog
  says nothing. What the person types after that stays.
- **The plan.** The picture and sentence above Onto come from `rebasePlan`
  in `src/mainview/rebase-format.ts`. Its counts are the list's
  (`Worktree.baseCounts`), so they show only while Onto is the saved base;
  the app runs no Git command to count against another one. It names a
  picked or saved local base as the field shows it, and typed text as
  typed, shortening only a full commit hash, so a typed `main`, the remote
  branch, never reads as the local one.
  `describeRewrites` names the upstream only when those counts show commits
  to move onto, and more commits the base lacks than commits to push, so
  some of them must be there.
- **One source for the command.** `rebaseResultArguments` in
  `src/shared/timber-rebase.ts` builds
  `rebase [--base <ref>] --result-file <path> -- <registered path>`. The
  footer words it from that function with the result file shown as a
  placeholder, and the main process runs Timber from the same one, so the
  command shown is the command that runs.
- **Running and checks.** The store's `rebaseWorktree` asks the engine's
  `rebaseWorktree` once. In the main process, `WorktreeCommands.rebase` in
  `src/bun/worktree-commands.ts` runs in the same per-repository turn as
  `timber new` and `timber open`. Before it runs anything it checks that the
  request is complete (only text becomes an argument), that the repository is
  in the app's list and readable, that Timber lists a worktree at exactly
  that path right now and its folder is there (`findListedWorktree`), and
  that Timber is ready. Each refusal is a failure with `ran: false` whose
  message ends by saying nothing was run. Then it runs `timber rebase` in the
  repository's primary checkout through `runTimberWithResultFile`, and
  `readRebaseResult` reads the record. Nothing is retried, and what Timber
  printed is never logged.
- **Reading the record.** `readTimberResult` has already checked the common
  fields and that the outcome goes with the exit code. `readRebaseResult`
  then checks the `rebase` object strictly: a known `result`, text or null
  for `base`, `baseCommit`, and `originalTip`, a list of paths for
  `conflicts`, and a boolean `baseSaved`. The result must go with Timber's
  outcome (rebased and up to date succeeded, the others failed), the list is
  empty unless the result is conflicts and not empty for it, and a record
  that names another worktree is not used. Anything else is a failure that
  says what the rebase did is unknown and keeps what Timber printed. The
  record's `base` is a canonical ref or a commit's full hash, and the dialog
  says it as a person does (`shortBase`, which is `baseName` with the
  repository's remotes: `origin/main`, `main`, `a1b2c3d`).
- **Outcomes.** Rebased and up to date close the dialog with a toast that
  names the base. A refusal stays in the dialog with Timber's diagnostic and
  says nothing was changed. A failure stays with Timber's diagnostic and
  says the list was read again and the branch should be checked before
  trying again: a failed rebase can leave the branch changed, so it never
  says that nothing changed. A request the app refused before running
  anything says so.
  `presentRebase` in `src/mainview/rebase-format.ts` maps each answer to what
  the dialog does, and is tested without a window.
- **Conflicts.** The dialog switches to a list of every conflicted file, the
  two ways on, and what Timber printed in a details area
  (`src/mainview/components/RebaseConflictsView.tsx`). The rebase was left
  exactly as Git left it. The app runs no Git command
  on conflicts, so the pause stays until the person runs `git rebase
  --continue` or `git rebase --abort` themselves. "Open a terminal here"
  starts a plain shell session in the worktree (the store's `openTerminalIn`,
  as `startSessionsIn` does for an agent) and closes the dialog.
- **Resolving with Timber's agent (issue 718).** Beside it, "Resolve with
  <agent>" runs `timber rebase <worktree> --resolve`, so Timber, not the app,
  backs the worktree up before any agent runs and checks what changed after.
  The app builds no prompt and starts no agent for a paused rebase. The
  conflicts view shows the command (`rebaseResolveCommandFor` in
  `src/mainview/rebase-format.ts`, from the same `rebaseResolveArguments` in
  `src/shared/timber-rebase.ts` the main process runs) and an optional "Note
  for the agent". A note that is blank or whitespace only is left out; any
  other goes as typed (Timber trims it) in one argument, `--resolve-note=<note>`, so a note that
  starts with a dash is not read as an option. A note Timber refuses (over
  4000 characters once trimmed, or with a NUL: `resolveNoteOf`) keeps the
  button off. The button names Timber's `[agent]` as it applies to the
  repository, read with `readTimberSettings` once the rebase stops
  (`resolveChoice`): by the agent its command is (`agentByExecutable`), else
  by its executable. It is off, focusable with `aria-disabled` and the reason
  as its tooltip, while Timber is not ready, while the settings are read or
  when they cannot be. With no `[agent]` (left out or `false`), or with no
  `resolve_handoff` of `codex`, `claude`, `cursor`, or `wrapper`
  (`RESOLVE_HANDOFFS` in `src/shared/timber-config.ts`), the cases where
  Timber refuses `--resolve`, `resolveChoice` answers `send` with the
  reason, and the button is Send to agent (see below). A click on Resolve closes the dialog and calls the
  store's `resolveRebaseConflicts` with the note, which selects the worktree,
  shows the Workspace tab, and opens a session with
  `OpenTerminalRequest.timberRebaseResolve`. As for a worktree's setup, the
  main process runs the Timber it found by its arguments in a pseudo
  terminal, never through a shell, so quotes, `$()`, backticks, and line
  breaks in the note reach Timber unchanged (tried on Linux only). On
  Windows a Timber that is a batch file is refused for this, since cmd.exe
  would read the note. The request
  starts on its own (`requestedResolveOf`): no agent, multiplexer, setup,
  attempt, workflow, chop, review, conversation, name, or saved session goes
  with it, and the phone cannot ask for it. Before it starts, the main process
  checks with read-only Git that a rebase is paused there (`REBASE_HEAD`,
  `rebasePausedIn` in `src/bun/read-git.ts`), since on an idle worktree
  Timber would start a new rebase; otherwise nothing starts and the pane says
  why. Git can still finish the rebase between that check and Timber
  starting, and a rebase stopped by an `edit` or `break` step has no
  `REBASE_HEAD`, so it reads as not paused. Timber then asks before
  continuing, in the same terminal. While a Resolve session still runs in the
  worktree, a second click shows it, with a toast, instead of starting
  another backup and agent. The session
  is a `timber` session named Resolve, never saved at quit, and the
  repositories are read again when it stops, as after setup. Timber makes
  its recovery backup first, ignored files included, and prints nothing until
  it is made: with a 283 MB `node_modules` that was 48 seconds of an empty
  pane (issue 1004). So the main process writes one dim line into the session
  as it starts, before anything Timber prints (`resolveStartNote` in
  `src/shared/terminal.ts`), saying that Timber backs up first and can print
  nothing until then. When the session ends, Timber's own message stays above,
  and the main process writes how Timber ended below it (`timberEndedNote`:
  first a reset of the input and cursor modes an agent may have left on,
  then "Timber exited with code 1. Its message is above."). Unlike
  `agentEndedNote` it leaves the alternate screen as it is, since an agent
  that died on it had Timber print its message there. Beside the button, the conflicts view says how Timber hands the
  conflicts over ("Timber hands the conflicts over as Codex.") and, when
  that handoff does not match the coding assistant (`handoffMismatch` in
  `src/mainview/timber-settings-format.ts`, for an agent the app knows by its
  executable), a note: Wrapper, to which Timber 0.5.3 passes no task on the
  command line, may leave the agent with nothing to do; another agent's
  handoff is handed over the same way today, so the note says it works and
  only names the matching one. Either note comes with
  a link to Settings, Agents' Rebase conflicts group
  (`handoffSettingsRequest`). The button still starts Timber. A command the
  app does not know by name, such as a script that starts Claude Code under
  another name, gets no warning. Settings, Agents shows the same words at the
  handoff field, tied to it with `aria-describedby`, from the scope's own
  `[agent]` command and the handoff as chosen. The mock engine acts it out
  (`setupOf` in `src/mainview/engine/mock-terminals.ts`): only while its
  pretend rebase is paused, printing the start note and what would run and
  adding Timber's protected recovery backup to the pretend backups.
  `endRebaseResolves(1)` makes it end at once with Timber's message and the
  end note. Its sample machine `[agent]` has `resolve_handoff = "claude"`,
  and `/work/storefront-admin` has Claude Code with Codex's handoff, a
  mismatch.
- **Send to agent (issue 779).** With no handoff, the conflicts view opens
  the `send-rebase-conflicts` dialog, which is `SendReviewDialog` with the
  source `rebase` (`src/mainview/components/ReviewNotes.tsx`). The prompt
  is `rebaseConflictsPrompt` in `src/mainview/rebase-format.ts`, made once
  from the dialog's files and note: each file `JSON.stringify`d on its own
  line, the note as typed with only `\r\n` made `\n`, as a paste must
  not hold a carriage return. The store's `sendRebaseConflicts` checks the
  paste (`pasteProblem`) and the target (a running agent of the worktree,
  or the default agent via `newPasteAgent`) before anything runs, then
  calls `Engine.backupPausedRebase`, then pastes (`pasteTerminal`, no
  Enter) or starts the agent (`startPasteAgent`, which pastes once ready,
  as a review does). A backup that is not `created` sends nothing. The
  answer carries the backup ID, which the dialog hands back on a retry so a
  second Send does not back up again. The Rebase dialog keeps its files and
  note only while open, so the Send dialog and the Settings its link opens
  (`sendSettingsRequest`, at the scope whose `[agent]` is in effect) carry
  the paused dialog as `back` (`RebaseWorktreeRequest.paused`), and
  `closeDialog` opens it again (`dialogBack` in `src/mainview/store/state.ts`). In the main process,
  `src/bun/backups.ts` `create` runs in the repository's turn on a
  worktree Timber lists (`findListedWorktree`), runs `timber backup create
  --paused-rebase --result-file <file> -- <worktree>`
  (`backupPausedRebaseArguments` in `src/shared/backups.ts`), and reads the
  record with `readBackupCreateResult`: `created` needs `pausedRebase:
  true`, the same worktree, an ID, and a commit, and exit 1 after it is a
  warning (expired backups not cleaned up); `refused` is Timber's refusal;
  a run with no record whose output is `error: unknown option
  '--paused-rebase'` is `unsupported`, a Timber released before that
  option. The mock engine acts it out in
  `src/mainview/engine/mock-backups.ts` (`endPausedRebaseBackups` picks
  `works`, `refused`, `unsupported`, or `cleanup-partial`), and its sample
  `/work/storefront` has its own `[agent]` with no handoff.
- **Afterwards.** The store reads the repository again before it answers,
  whatever the outcome, even when the engine does not answer.
- **In the browser.** The mock engine acts out Timber and writes the record
  Timber would, which is read by the same code. `timberMock.endRebaseResults`
  chooses the ending (see [reporting outcomes](#reporting-outcomes)).
- **Tests.** `tests/fixtures/timber-rebase` holds result files recorded from
  Timber 0.1.2 for each outcome (rebased, up to date, conflicts with a file
  name that has a space, refused, and two failures), and
  `tests/timber-rebase-parse.test.ts` maps each one. With the installed
  Timber, `tests/worktree-rebase.test.ts` checks that a conflict leaves Git's
  paused rebase in place and that a refusal changes nothing.

### Tab groups and multiplexers

The Workspace tab of a worktree is a layout of panes, and each pane is a tab
group: its own strip of session chips and the shown session's terminal. One
pane looks as the tab did before.

- **Modules** (`src/mainview/tiling/`).
  - `layout.ts` is pure, with no React or DOM: the tree (`Leaf` is a group
    with `tabs`, `active`, and `recent`; `Split` has an axis, children, and
    sizes), drops (`dropOnStrip`, `dropOnPane`, `dropResult`,
    `dropChanges`), neighbours, resizing, reconcile with the session list,
    `orderTabs` (pinned first), `othersToClose`, `paneToClose`.
  - `layout-state.ts` holds the state and what keys, clicks, and drops do to
    it: `layouts`, `pins`, and `expanded` per worktree, `commit`,
    `handleKey`, `applyDrop`, `tabClick`, `togglePin`, `toggleExpand`, and
    `restoreLayout`, `renameTabs`, `forgetLayout`, and `moveLayout` for the
    layouts kept across a restart (issue 840; `layout-saves.ts` turns a
    layout into what is saved and back, and
    `src/mainview/store/pane-saves.ts` reports them).
    `host` is what the mounted view lends it (the worktree, the sessions,
    and how to show a session and focus its terminal).
  - `drag.ts` is the pointer drag, `keys.ts` the key table (`tilingKeys`),
    `menus.ts` the entries of the tab menu and the pane menu, and
    `tiling.tsx` the view: panes, dividers, drop marks, and the pane menu.
  - `TerminalPanel.tsx` wires them to the chips, the "+" menu, and the
    session list; `terminal-view.ts` gives the pane menu each session's
    xterm Terminal (`sessionTerminal`) and lets the tiling keys take a key
    before the program gets it (`tilingKeyHook`).
- **Data flow.** The session list stays the store's. `reconcile` fits the
  layout to it each render: a new session joins the focused group, or the
  group a new-pane key asked for (`takeAsk`, which lapses after 15
  seconds); a closed one leaves its group, and an empty group goes. A
  sleeping chip that wakes under a new id keeps its group and place. A
  change of layout is `commit`ted first, then the shown session follows the
  focused group's active tab (`host.show`).
- **Drops.** `targetAt` finds a strip (insertion index from the tabs'
  midpoints, following wrapped lines) or a pane body (`zoneAt`: the outer
  fifth of a side is an edge, else the centre). `liveTarget` keeps only
  targets where `dropChanges` is true, so a mark means the release changes
  the layout. A drag begins after 10 pixels; Esc cancels; the click that
  follows a drag is swallowed. A sleeping chip drags the same way and is
  not woken.
- **Invariants.** A pane closes when its last tab leaves, and the last pane
  cannot be taken out. A group whose shown tab leaves shows its most
  recently used tab. Each split has at least `MIN_SIZE` per child. A split
  with one child collapses, and a child split on the same axis joins its
  parent. An expanded pane collapses when the focus leaves it or the panes
  change. A session is in exactly one group.
- **Where state lives.** In memory in the web view only. The layout, the
  pins, and the expanded pane are not saved: after a restart the restored
  sessions start in one pane. Nothing is sent to the main process, and the
  main process knows nothing of panes.
- **Multiplexers.** `src/shared/multiplexer.ts` (pure) holds the
  `MultiplexerSetting` (name and command), the presets (Zellij, tmux),
  `multiplexerSessionName` (repository and branch, cut to `[A-Za-z0-9_-]`
  and 60 characters), `multiplexerCommand` (replaces `{session}` in each
  argument but the executable), and the checks. The `multiplexers`
  preference is read whole like `agents` (`src/shared/preferences.ts`).
  `src/mainview/multiplexer-format.ts` and
  `components/settings/MultiplexersSection.tsx` are the Settings section.
  An `OpenTerminalRequest` with `multiplexer: <name>` starts it in
  `src/bun/terminals.ts`: the command comes from the saved preferences only
  (never from the request), it is found and started as an agent is, never
  through a shell, and it is refused together with an agent, a workflow, an
  arena attempt, an editor, a chop, or a Timber command. The session's kind
  is `multiplexer`. Closing its chip hangs up on the client only; the
  multiplexer's server keeps running.
- **Where it starts.** The "+" menu (with "Set up multiplexers"), the Start
  buttons of an empty Workspace, and the New worktree dialog's "Agent or
  multiplexer" field.
- **The phone** cannot start a multiplexer (`PHONE_METHODS` refuses the
  parameter, and no method reads or writes preferences); it shows such a
  session as "Shell".
- **Tests.** `tests/tiling-layout.test.ts`, `tests/tiling-keys.test.ts`,
  `tests/multiplexers.test.tsx`, `tests/terminals.test.ts`,
  `tests/shortcuts.test.ts`, `tests/shortcuts-section.test.tsx`,
  `tests/preferences.test.ts`, `tests/phone-action-params.test.ts`.

### File and diff tabs

Since issue 746 an open file and an open diff are tabs of the Workspace
panes, beside the sessions' chips, where the top row once had one File tab
and one diff tab per worktree.

- **Ids.** File and diff tabs share one id space, `doc-1`, `doc-2`, and so
  on (`newDocId` in the store), and their ids sit in the layout's groups
  beside session ids. `files` and `diffs` in the store are by tab id; each
  `FileView` and `DiffTab` holds its worktree and whether it is a preview.
  `docsOf`, `fileTabsOf`, and `docById` in `src/mainview/store/state.ts`
  read them; `docsOf` orders a worktree's tabs as they were opened.
- **What shows.** `shownDocs` holds, by worktree, the file or diff tab its
  chosen tab is, beside `shownSessions` for sessions (`shownDoc`);
  `onScreen` gives the file or diff tab, not the session, while a doc
  shows. `showSession` takes a doc id
  too and passes it to `showDoc`, which selects a diff tab's file so its
  diff is read. Choosing a session's chip, the sidebar's jump, and an
  editor session clear the worktree's `shownDocs`.
- **Preview and kept.** `openFile` and `selectChangedFile` reuse the tab
  open on the same file; else a single click takes the worktree's preview
  tab without unsaved edits (`previewToReplace`: the shown doc first), in
  place, keeping its id, so its place in its pane stays; else a new id
  joins the focused group through `reconcile`. A `sticky` open (a double
  click) never takes the preview and opens a kept tab. `keepTab` keeps a
  preview: a double click on its chip, typing (`changeDraft` once the file
  has unsaved edits), and a drag to another pane (`keepMoved` in
  `src/mainview/tiling/layout-state.ts`, through `host.keep`). A step to
  the next or previous file (`stepChangedFile`) takes the shown diff tab
  along, kept or not.
- **Panes from the store.** `src/mainview/store/panes.ts` reads the
  layouts directly (`getLayout`): the focused group's tabs, each group's
  shown tab (`visibleTabs`, so a file in sight in any pane is checked for
  changes on disk and a diff in sight asks for the changes), and the tab a
  closed one gives way to (`shownAfterClose`: its group's most recent). A
  worktree with no layout yet is one pane holding every tab. The store
  hears layout changes (`subscribeLayouts`) so the disk checks follow the
  panes.
- **Closing.** `closeFile` asks first with unsaved edits (the
  `unsaved-file` dialog names the tab id); `closeDiff` clears
  `changes.selected` when it was that tab's file. `closedDocsIn` in
  `src/mainview/store/doc-tabs.ts` takes tabs away, several at once as a
  read or a switch of "Compare with" closes them, and where one showed,
  shows what `shownAfterClose` gives past all of them; when its pane is
  left with nothing, a doc another pane shows, then the chosen chip, then
  the newest open doc (`nextShown`). Another doc goes through `shownDocs`,
  a session through `shownSessions`.
- **Drawing.** `src/mainview/components/DocTabs.tsx` draws a doc's chip
  (`DocChip`: name in italics for a preview, the file's icon or a "diff"
  mark, the unsaved dot, the pin; drag, double click, arrows, Delete,
  middle click, and the tab menu without Rename) and its pane
  (`DocPane`: a `FileViewer` or a `DiffTab`, under `[data-doc]`). The
  sessions' chips and the docs' share their key and middle-click handling
  (`src/mainview/components/chip-events.ts`). `TerminalPanel.tsx` lists a
  worktree's chips and docs together, and `tiling.tsx` gives a doc's pane
  its content (`doc` before `sleeping`) and focuses its editor, rendered
  Markdown, or diff, in that order before any button (`focusTab`).
- **Limits.** One diff is read at a time (`changes.selected`), so a second
  diff tab in sight says so and offers "Show this diff". When the diff read
  goes out of sight, as when a chip shows over it, a diff tab still in
  sight is read instead (`readSeenDiff`, run after every layout change and
  after `closeDiff`), and the list's reads prefer a diff in sight
  (`readDiffTab`). Closing a diff no
  longer goes back to the Review or Pull request tab it was opened from.
  Editor jumps (go to definition, go back) stay by worktree. The tabs are
  kept with the layout, saved with the sessions (issues 840, 909): a
  kept tab by its path or changed file, never a preview tab or unsaved
  edits (see *The pane layout* under the saved sessions).

## Agent sessions

A coding agent, such as Claude Code or Codex, runs in a session of a
worktree beside its terminals. An agent session is a terminal session that
starts the agent's command in the worktree's folder instead of the shell.
The app only hosts it: it never reads, parses, or answers what an agent
prints on screen, which is handled as any terminal's output. The one thing
it reads is the agent's status, which the agent addresses to the terminal
as a control sequence, as it would a window title or a bell (see
[agent status](#agent-status)).

- **The setting.** `agents` in the preferences (`AgentSetting` in
  `src/shared/agent.ts`): a list of a name and a command, in menu order.
  Claude Code (`claude`) and Codex (`codex`) until a list is saved; a saved
  empty list stays empty. Settings, Agents edits it row by row, offers the
  presets missing by name as one click each, shows the exact command of each
  row, and saves with its own Save. A name is cleaned up as a session name,
  must differ from the others ignoring case, and may not be "Terminal", the
  shell's entry in the same menu. The list holds 20 agents at most, and a
  command 1000 characters. The list is read whole: one entry in the file that
  cannot be read puts the presets back, and the next save of the section
  writes them. The one exception is an `agent` this version does not know,
  which is read as "Detect from command".
- **Agent and Config folder.** Each row may also pick its `agent` (an `id`
  of the [agent registry](#the-agent-registry)), and its `configFolder`.
  Both are optional, so older settings load and save unchanged. The picker
  in Settings, Agents offers "Detect from command", which names what it
  detected, "not recognized", or for a name other programs install too
  such as `agent` "known once it starts", and then every agent of the
  registry. A picked agent takes the place of the lookup by the
  executable's name (`rowAgent` in `src/shared/agent.ts`, the `chosen`
  argument of `agentProgram` and `resumableAgent`): its mark, its status,
  and its way back to a conversation. An `app` the program itself reports
  still gives its mark first, as before. Config folder shows only
  when the row's agent, picked or detected, keeps its conversations in a
  folder (`resume.conversations`), and names its variable beside the
  label: `CLAUDE_CONFIG_DIR` for Claude Code, `CODEX_HOME` for Codex. It
  is a full path, on any platform, or starts with `~/`; anything else,
  such as `claude-spare` or `~` alone, is refused under the row. It is
  kept as typed and expanded only in the main process, against the
  `HOME` the app was started with. A folder typed for an agent that keeps
  none is dropped on save, and one left in the file is ignored. For
  example, a wrapper `claude-personal` that runs
  `CLAUDE_CONFIG_DIR="$HOME/.claude-personal" exec claude "$@"` is a row
  with command `claude-personal`, Agent Claude Code, and Config folder
  `~/.claude-personal`.
- **The command.** Split by `splitCommandLine`, never by a shell, as for the
  editor: quotes group words, nothing is expanded. Nothing is added to it
  but the arguments that pick its conversation (see
  [going back to a conversation](#going-back-to-a-conversation)), and it
  starts in the worktree's folder. The executable is looked for on
  the PATH the app was started with, or is a full path; a relative path is
  refused (`findExecutable` in `src/bun/find-executable.ts`, shared with
  "Open in editor"). An app started from a desktop launcher can have a
  shorter PATH than a terminal, so an agent that a terminal finds may need
  its full path here.
- **Found or not.** `Engine.locateAgents` looks for each saved agent's
  executable as a session would (`locateAgent` in
  `src/bun/find-executable.ts`, called from `src/bun/terminals.ts`), from
  the saved agents only, and starts nothing. It answers, by name and
  command, found with the path, not found, or found but refused: a
  relative path, or on Windows a `.cmd` or `.bat` file
  (`src/shared/agent-lookup.ts`). The store keeps the answer in
  `agentLocations`, looks at start, after a save that changes the agents,
  and whenever Settings, Agents or the New worktree or Start work dialog
  opens, as an agent may have been installed since. Settings, Agents says
  under each saved row "Found at <path>", "Not found on PATH", "No
  executable file at <path>", or why it cannot start; a row changed since
  the save says to save first. Whether it is signed in is a question of its
  own: see [signed in or not](#signed-in-or-not).
- **Starting.** `openTerminal` with `agent` set to the agent's name. The main
  process takes the command from the saved preferences only, never from the
  request. A name that is not saved starts nothing, not even a shell. Or
  `openTerminal` with `workflowAgent: { workflow }`, for the agent a named
  workflow sets: the main process reads the workflow again from Timber and
  starts its executable and arguments as Timber reports them, never split
  again, found on the PATH as above. The session is named after the
  workflow (`review`, or `review: GH-54` under the issue naming). A
  workflow that is gone, cannot be read, or sets no agent now starts
  nothing. Nothing about it is logged, as its arguments can hold tokens.
  The session's `shell` is the executable as found and `command` the whole line,
  shown in the tooltip of the shell's name beside the chips. The "+" menu, the buttons of a
  worktree with no session, and the Agent field of the New worktree dialog
  start an agent, all through `openTerminal`. Timber's `new` and `open`
  never do: they always run with `--no-agent` (see
  [creating and opening worktrees](#creating-and-opening-worktrees)). A
  `timber new` typed in one of the app's terminals hands its worktree to the
  app, which starts the agent the same way (see
  [`timber new` in a terminal](#timber-new-in-a-terminal)).
- **When it cannot start.** An executable that is not found starts nothing
  and keeps no session, so the other sessions are not touched. The pane
  shows why, with the command that failed, until it is dismissed or a session
  starts there. An agent that starts and stops at once, such as a script
  whose interpreter is missing, is an exited session with what it printed
  and its exit code.
- **Ending.** As for a terminal: closing its chip hangs up on the agent and
  everything it started, and kills what is still there after two seconds.

In `bun run dev:web` the mock engine acts out an agent as the pretend shell,
and `timberMock.missingExecutables(["codex"])` acts out an agent whose
executable is not on the PATH (`[]` to undo).

### `timber new` in a terminal

`timber new` typed in one of the app's terminals opens the new worktree's
session in the app, as the New worktree dialog does, instead of running
Timber's agent in the terminal it was typed in. With a Timber that leaves
setup to the app (issue 522; Timber's `docs/ide-contract.md`, "Leaving setup
to the app"), the worktree's setup scripts run in a "Setup" session in the
new worktree too, as the dialog's do, instead of in the typing terminal. Timber and the app share a
small contract for it (Timber's `docs/ide-contract.md`, "Handing off from app
terminals"); the app's side is `src/bun/handoffs.ts`,
`src/shared/handoff.ts`, and `takeHandoff` in the store.

- **The folder.** At start the main process makes a private folder
  (`mkdtemp`, mode 0700) under `XDG_RUNTIME_DIR`, or the temporary folder,
  watches it, and removes it on quit. Every terminal session gets its path
  as `TIMBER_APP_HANDOFF`, with `TIMBER_APP_HANDOFF_SETUP=1` beside it
  (`sessionEnvironment` in `src/bun/terminals.ts`), waited for, so a session
  opened while the app starts gets it too. Every session also gets the
  Timber the app runs (issue 687, `sessionTimberOf` in `src/bun/timber.ts`):
  its path in `TIMBER_CLI`, and, for the bundled Timber only, its folder
  first on the search path, so `timber` there is the app's and hands off
  as the app expects. Values the app inherited, as when
  it was started from one of its own terminals, are dropped from its own
  environment at start (`forgetInheritedHandoff` in `src/bun/index.ts`), and
  again from every session and from the agents the app runs once
  (`agentRunEnvironment`). So the Timber commands the app runs itself, with
  `--result-file`, have neither variable; Timber reads them only for `new`
  or `open` in an interactive terminal without `--result-file` anyway. A setup session
  (`timber open --setup` of an existing worktree) has both, and never hands
  off or leaves its setup, since it creates nothing.
- **Timber's side.** In an interactive terminal with that variable, a
  `timber new` (or `timber open`) that creates a worktree runs the editor in
  that terminal, then writes one JSON record to the folder in place of
  starting its agent, and ends. With `TIMBER_APP_HANDOFF_SETUP=1` too, it
  skips the configured setup scripts as `--no-setup` would, says in one line
  that setup will run in the app, and the record gets
  `setup: { skipped: true, workflow: <name> | null }`; without it, or with
  nothing configured, or with an explicit `--no-setup`, setup runs (or not)
  in that terminal as before and the record has no `setup`. The record names
  the repository, the worktree, whether Timber would have started its agent,
  the setup it left, and, when `--workflow` was given (Timber issue 338),
  that workflow as a top-level `workflow`, with or without setup left to the
  app. `agent` is false for `--no-agent` and for a workflow that turns its
  agent off, and true when `--agent` overrides that. It never carries the agent's command. A worktree that already existed, a
  run without a terminal or with `--result-file`, and Timber's Orca
  integration behave as before.
- **Reading.** Each finished record (`*.json`, a regular file of 16 KiB at
  most) is read once and deleted. Dot-files are still being written. Links
  and records that do not parse are deleted unread; folders are left alone.
  At most 4 records are passed on in 5 seconds; the rest are deleted, with a
  warning in the app's log. A record dropped this way, or one that does not
  parse, also loses the setup Timber left to the app: run it with
  `timber open --setup [--workflow <name>] --no-editor -- '<path>'`, with
  the workflow the worktree was made with. A `setup` field that cannot be read
  (not `skipped: true`, no `workflow`, or a workflow name Timber would
  refuse) is left out and the rest of the record kept, so no setup runs:
  nothing named in a record that is not Timber's is run, and setup is never
  run without the workflow it was made with (`parseHandoff`). A top-level
  `workflow` that is not a name Timber would accept is left out the same
  way, and the rest of the record kept, so the default agent starts.
- **Opening.** The window reads the repository again, then looks for the
  worktree in the list. Found: it selects it, shows the Workspace tab, and
  starts the default agent there (the repository's, or the first saved agent
  found, looked for again beside the read) when Timber wanted its agent, or a shell, which
  takes the keyboard (`startSessionsIn`, `openTerminalIn`, `handoffSession`,
  `handoffSessions`). When the record says setup was skipped, a "Setup"
  session runs `timber open --setup [--workflow <name>] --no-editor
  --no-agent -- <path>` first, with the Timber the app found (which may
  differ from the one typed in the terminal; every supported Timber has
  that command), then the agent or the shell starts after it, as the
  dialog's do (an agent waits for setup only under `wait_for_setup`; see
  "Waiting for setup"); the agent's or the shell's
  pane shows. A setup that fails to start shows in the pane as the
  dialog's does, and stays while the agent or shell beside it starts.
  Timber says whether an agent starts, the app says which; Timber's own
  agent setting may name another. The rule (issue 1106): the named
  workflow's own agent wins only when the record names a workflow and that
  workflow sets an agent command. Then the window, which read Timber's
  workflows (`listWorkflows`) beside the repository and the agents, starts
  a workflow session as the New worktree dialog does: `{ kind: "workflow",
  workflow, agent: <default agent> }`, the default agent as its fallback, or
  with no fallback when there is no default agent. The main process reads
  the workflow again as it starts and runs the workflow's command, or the
  fallback when Timber no longer says it sets one. In every other case the
  default agent starts as a saved agent, as before: no workflow named, a
  workflow that sets no agent, one that turns it off (so `--agent` asked for
  the ordinary agent; a workflow session would be refused there), one Timber
  does not list, or a list that could not be read. The `.timber.toml`
  changing between the two reads is the one race left: a workflow that
  turns its agent off by then is refused in the pane. With no default agent,
  and no workflow agent to start, a shell opens and a
  toast says why (`handoffNoAgent`): none saved, none found, the app
  could not find out which agents are installed, or the repository's default
  agent, by name, is missing. A worktree that is not in the list, such
  as one in a repository the app does not show, opens nothing; the toast
  gives `timber open [--workflow <name>] --agent --no-editor -- '<path>'`,
  with the record's workflow (without `--setup`, that runs no setup again and
  starts the workflow's agent). When Timber left
  setup to the app, it says setup has not run and gives one command, so
  setup runs before the agent: `timber open --setup [--workflow <name>]
  --agent --no-editor -- '<path>'` (without `--agent` when Timber's agent
  was off). The terminal it was
  typed in keeps running, untouched.
- **Safety.** A record is a request only. Another program of the same user
  could write one, and at most it selects a listed worktree, runs that
  worktree's own setup scripts through Timber (with a workflow the
  repository defines, named in the form Timber allows), and starts a shell,
  a saved agent, or the agent command of a workflow the repository defines,
  as Timber reports it. The record's `workflow` is only a checked name: the
  command is always Timber's own read. Nothing named in a record is run as a command.
- **Older Timber.** Timber 0.3.0 and earlier ignore
  `TIMBER_APP_HANDOFF_SETUP`: setup runs in the typing terminal, the record
  has no `setup`, and the app opens the session as before. Leaving setup to
  the app came after 0.3.0 (Timber PR 257). A Timber from before issue 338
  writes no `workflow`, so the default agent starts, as before. So does a
  session host from before issue 1106 that outlived an app update: it reads
  the record itself and passes on only the fields it knows, until it ends.
  The handoff frames gained `workflow` as an optional field without a new
  protocol version, as they gained `setup`; the app drops a `workflow` from
  the host that is not a name Timber would accept (`readHandoff` in
  `src/shared/host-protocol.ts`). A Timber without the handoff
  ignores the variable, so
  `timber new` runs its agent in the terminal as before, and the worktree
  only shows in the sidebar. Terminals outside the app have no variable and
  behave as before.

In `bun run dev:web`, `timberMock.typeTimberNew("/work/timber", "feat/x", true)`
acts out `timber new feat/x` typed in a terminal with Timber's agent on,
`timberMock.typeTimberNew("/work/timber", "feat/x", true, { setup: { workflow: null } })`
one whose setup Timber left to the app (a workflow name in place of null for
`--workflow`), and
`timberMock.typeTimberNew("/work/timber", "feat/x", true, { workflow: "review" })`
one whose record names the workflow (`review` sets its own agent, `explore`
sets none, and `triage` turns it off).

### The agent registry

Every agent the app knows by name is one row of one table, `AGENTS` in
`src/shared/agent-registry.ts`: pure data, read by the main process and the
interface alike. Its rows are Claude Code, Codex, Cursor CLI,
Antigravity CLI, Grok Build, OpenCode, GitHub Copilot CLI, Qwen Code, Amp,
and Pi. An agent that is not in it still runs from Settings, as typed, fresh
after a restart, with letters for its mark. Each row has:

- **`id`**: stable, such as `claude`, `codex`, or `cursor`. A running
  session and the shell an ended agent leaves carry it (`program` and
  `resumable`, on `TerminalSession` and `EndedAgent`), and the mark's class
  names use it.
- **`name` and `label`**: its name as a preset in Settings, Agents and in
  words ("Claude Code"), and as a preset of Timber's `[agent]`, as `timber
  setup` names it ("Claude").
- **`executables`**: the names it is known by, as the last part of a path in
  lower case without `.exe`, unique across the table. `agentByExecutable`
  takes the last part of a path on either separator and cuts a Windows
  `.exe` in any case, so `/usr/local/bin/codex` and `C:\tools\CLAUDE.EXE`
  are found, while `Claude` on Linux, `claude.sh`, and `mycodex` are not.
  This one lookup gives a session its agent (`agentProgram`), its chance to
  go back to a conversation (`resumableAgent`), and its mark (`agentBrand`),
  unless the row picked its agent in Settings, which takes its place (see
  [agent sessions](#agent-sessions), "Agent and Config folder").
- **`sharedExecutables`**: names other programs install too, such as
  `agent`, which both Cursor and Grok Build put on the PATH. Such a name is
  the agent only when the file it was found at leads, with every link
  followed, to a file named as one of its `executables`: Cursor's
  installer links `~/.local/bin/agent` to `.../cursor-agent/versions/<v>/cursor-agent`,
  while Grok Build's `agent` leads to `grok-<version>-<os>-<arch>` and
  stays letters. The main process follows the links when an agent starts
  (`realPathOf` in `src/bun/terminals.ts`), still starts it by the path it
  was found at (Cursor reads the name it was started as), and puts the
  agent on the session as `program`, which `agentBrand` reads first; the
  interface alone never takes a bare `agent` for an agent. Checked on Linux
  only.
- **`default`**: whether it is in the list before anything was saved
  (`DEFAULT_AGENTS` in `src/shared/agent.ts`): Claude Code and Codex. Every
  row is offered as a preset either way.
- **`command`**: what both preset lists fill in (`AGENT_PRESETS` in
  `src/shared/agent.ts` and `LAUNCHER_AGENT_PRESETS` in
  `src/mainview/timber-settings-format.ts`).
  Cursor's is `cursor-agent`, not `agent`, since `agent` may be another
  program's, as above.
- **`arenaTool`**: its tool for `timber arena new --tool`, as Timber names
  it, or null when Timber runs no arena of it natively. Every row has one,
  equal to its id; Antigravity CLI's since Timber 0.5.2
  (Coding-M8s/timber#308), which starts `agy`. An arena group offers the
  tool only while the Timber found lists it (see [arenas](#arenas), "Which
  tools a group offers").
- **`arenaModelExample`**: a model written as its arena tool takes it,
  `provider/model`, which the arena dialog shows under a group of it, with
  `required` when Timber refuses any other form; null when any model name
  will do. Amp's is `openai/gpt-6-astra`, required (Timber 0.5.1: "Amp
  models are written provider/name, such as openai/gpt-6-astra."); Pi's is
  `deepseek/deepseek-v4-pro`, not required (Pi 1.7.0's help says `--model`
  supports `provider/id`, and `pi --list-models deepseek` lists it), checked on
  2026-12-11. Only an example, never sent.
- **`arenaOwnPlan`**: whether a line under an arena group of it says each
  attempt runs on the person's own plan of that agent, through its own
  sign-in. Only Antigravity CLI's is true: Google's Antigravity terms
  (Section 6 of https://antigravity.google/terms, and
  https://antigravity.google/docs/faq, read on 2026-12-11) allow running the
  unmodified `agy` as a tool, signed in as the person, and forbid using its
  entitlements in other software. The app never reads or passes that
  sign-in: Timber starts `agy`, which uses it, and an attempt's session gets
  Timber's arguments and `TIMBER_*` variables, the person's own home, and
  no config folder variable, since the row has no `resume`.
- **`mark`**: the official mark as SVG path data (`paths`, each with its
  own `fillRule` or `opacity` when the maker's has one), its view box, its
  fill (a color, `currentColor` for the theme's text color, or the maker's
  radial gradient, which `AgentIcon.tsx` draws under an id of each
  drawing's own), and where and when it was taken.
- **`resume`**: how it goes back to a conversation, or null when it always
  starts as typed: the words before a new id the app chose (`fresh`, null
  when no flag sets one), the words before an id that go back to it
  (`resume`), the arguments that make it start as typed (`picks`, and their
  short options as `pickingLetters`), and where its conversations are kept
  (`conversations`: the folder layout `store`, its folder variable, its
  folder in `XDG_CONFIG_HOME` when it reads that variable, as Cursor CLI
  does, and its folder in the home folder). A row's Config folder sets
  `PI_CODING_AGENT_DIR` or `QWEN_HOME`, which hold those agents' sign-in and
  settings too, as `CLAUDE_CONFIG_DIR` does for Claude Code. See
  [going back to a conversation](#going-back-to-a-conversation).
- **`generate`**: how it runs once, without a session, to write text, or
  null: the arguments after its executable, files written to its empty
  folder first, the version it was run with and when (`checked`), and what
  it keeps or can still reach (`caveat`), which Settings says. See
  [generating text](#generating-text).
- **`answer`**: how it runs once to answer a Slack bot's question, reading
  the repository and changing nothing, or null: the arguments after its
  executable (the prompt goes to its standard input), and the version,
  system, and date it was run by hand with a write refused (`checked`).
  Only Claude Code has one. See "Answer mode" under [Slack](#slack).
- **`signIn`**: how its executable is asked whether it is signed in
  (`status`: the arguments, the kind of `answer`, keys in the environment it
  works with but the command does not count, and the version and system it
  was run with), or null, and the arguments that sign in (`login`), null for
  every agent but Amp, whose is `amp login`; nothing reads it yet. See
  [signed in or not](#signed-in-or-not).
- **`status`**: how it reports its status, `osc-7501`, `hook`, or `none`,
  and the `app` it reports, or that with a `-` and more after it, such as
  `claude` for `claude-code` (so `claude-code` is Claude Code and `pine` is
  not Pi), which gives its mark to any session that reports it. Claude
  Code, Codex, Grok Build, GitHub Copilot CLI, Qwen Code (`qwen`, which
  reports `qwen-code`), Amp (`amp`), and Pi (`pi`) report through OSC 7501
  (`app` `claude`, `codex`, `grok`, `copilot`, `qwen`, `amp`, `pi`), with the
  states each reports (`reports`), which Settings, Agents names. Amp's row
  has `silentUntilInput`: Amp probes but reports nothing, not even `idle`,
  until its first input, so until it has reported once a prompt waits for
  its bracketed paste, as for an agent that never probed.
  Cursor CLI reports through a status hook (`hook`: its file
  in the home folder, its format, the events, the state each gives and any
  matcher, the timeout in seconds, and the version checked); see
  [status hooks](#status-hooks). OpenCode's row is a `hook` too, for
  OpenCode 1; OpenCode 2 reports through OSC 7501 under the same row.
  Antigravity CLI's is `none`: it was not run in a session, so whether it
  reports is not known. Any program may still report through OSC 7501,
  whatever its row says.

**Adding an agent.**

1. Add a row to `ROWS` in `src/shared/agent-registry.ts` with a new `id`,
   its `executables` (and `sharedExecutables` for a name other programs
   install too), whether it is a `default` agent, and its preset
   `command`, a name no other program installs. Its presets, its mark, and
   its lookup by executable follow from the row.
2. Take its mark from its maker's own brand assets where they publish
   them, else its own site, and say where and when in `mark.source`,
   beside the trademark note. Draw a one-color mark in `currentColor`, so
   it reads in every theme, and list it in docs/design.md.
3. Give it a `resume` only after checking its own `--help` and running the
   installed version, and add it, with that version and the date, to the
   table under [going back to a conversation](#going-back-to-a-conversation).
   An agent that keeps conversations in a folder layout of its own also
   needs a new `ConversationStore` and code to read it in
   `src/bun/agent-conversations.ts`: its check in `conversationExists`,
   where the compiler asks for it, and, for an agent with no `fresh`, its
   search at quit in `conversationFinders`. `src/bun/terminals.ts` and
   `src/bun/session-layout.ts` read both tables and need no change.
4. Give it a `generate` only after running the installed version in an empty
   folder and asking it to read a file, run a command, fetch a page, and
   write a file, with the arguments that switch its tools off. Write what
   remains in `caveat`, and add it to the table under
   [generating text](#generating-text).
5. Give it an `answer` only after running the installed version by hand in
   a scratch repository and asking it to read a file there, read one
   outside it, write a file, and run a command that writes, with the user's
   own settings and hooks in place: only the first may work. Record the run
   in its issue's file in docs/verification/.
6. Give it a `signIn.status` only after running the command signed in, signed
   out in an empty home folder (and without its keyring, for an agent that
   keeps its login there), and with settings it cannot read, and add it
   to the table under [signed in or not](#signed-in-or-not). A new kind of
   answer needs a reader in `src/shared/agent-sign-in.ts`.
   Give it a `signIn.login` only after running the installed version's
   login `--help`, and add it to the table under
   [signing in](#signing-in).
7. Add it to the tests in `tests/agent-registry.test.ts`, which check that
   ids and executables are unique.

### Signed in or not

`Engine.agentSignIns` asks each saved agent whether it is signed in, with the
agent's own status command from the registry (`src/bun/agent-sign-in.ts`).
The app reads none of an agent's files and holds no login.

| Agent | Command | Signed in | Signed out |
| --- | --- | --- | --- |
| Claude Code 2.1.332 | `claude auth status --json` | exit code 0 and `loggedIn` true; an API key, a token, or Bedrock in the environment counts | exit code 1 and `loggedIn` false |
| Codex CLI 0.169.0 | `codex login status` | exit code 0 and a line "Logged in ..." on standard error | exit code 1 and the line "Not logged in" |
| Cursor CLI 2026.11.22-e9042b2 | `cursor-agent status --format json` | exit code 0, `status` "authenticated", `isAuthenticated` true | exit code 0, `status` "unauthenticated", `isAuthenticated` false |
| Antigravity CLI 1.5.28 | `agy login --status` | exit code 0 and a line "Signed in as ..." on standard output | exit code 1 and a line "Error: not signed in; ..." on standard error |

Claude Code, Codex, and Cursor CLI were checked on Linux on 2026-11-25,
signed in and in an empty home folder. Codex
also exits 1 for a `config.toml` it cannot read, so its exit code alone says
nothing. Grok Build and GitHub Copilot CLI have no status
command that is known of. OpenCode 1.19.6 has `opencode auth list`, but from
its source it prints a drawn list with no `--format`; it was not run. All
three are not known.

Qwen Code 0.28.4, Amp 0.0.1795809628-g8ae72c, and Pi 1.7.0 are not known
either, checked on Linux on 2026-11-27. Qwen Code's `qwen auth` is listed as
removed in its `--help`; it signs in with `/auth` inside it. `amp login`
signs in through a device code in the browser, and no command says whether
Amp is signed in. Pi signs in with `/login` inside it and has no status
command. Their rows have `signIn.status` null.

Antigravity CLI 1.5.28 was checked on Linux on 2026-12-10. It keeps its
login in the system keyring, so an empty home folder alone still says
signed in; signed out was run with an empty home folder and no keyring
to reach, where it first logs a warning on standard error. A settings file
it cannot read changed neither answer, and it wrote no file. With
`GEMINI_API_KEY` or `GOOGLE_API_KEY` set it still says signed out, and
`agy -p` with only that key asks to sign in, so no key is left uncounted.
It asks Google to refresh its token: offline it ends with 1 and "Error:
could not verify saved credentials", which is not known. An app started
without a session bus cannot reach the keyring, so it shows a signed in
person as signed out, as an Antigravity CLI session started there would be.

- **States.** Signed in or signed out only when the exit code and the answer
  both say so (`readSignIn` in `src/shared/agent-sign-in.ts`). Anything else
  is not known, with the reason: no command, not asked, could not start, over
  its time, an answer that is not known (or over 64 KiB), or a key that the
  command does not count. Cursor says signed out while `CURSOR_API_KEY` is
  set, so that is not known; only whether the variable is set is looked at.
- **Which rows.** Saved rows whose agent the registry knows, picked or by
  name, and whose executable was found as a session finds it. A row whose
  executable is not named as that agent's own, such as a `claude-work`
  wrapper with Claude Code picked, is not run: a wrapper that ignores its
  arguments would start a session nobody sees.
- **How it runs.** The found executable with the registry's arguments only,
  never the row's other words, as an argument array without a shell
  (`runOnce` in `src/bun/run-agent.ts`, which generating text uses too). No
  terminal and nothing on standard input, so it has nobody to ask; in a new
  empty folder only this user can open, removed afterwards; with the app's
  environment and the row's config folder, without the session variables;
  killed with its process group after 5 seconds, and when the app quits.
  Rows that ask the same, and a read during another, share one run.
- **What leaves.** Only the state. The output can hold an email address and
  an organization: it stays in the main process's memory, is never logged or
  stored, and no part of it is in the answer.
- **What the agents do.** The command reads its own login, and may write what
  any run of it writes: in an empty home folder Claude Code made
  `~/.claude.json` and a backup, and Cursor CLI `~/.cursor/cli-config.json`
  and a compile cache. Cursor CLI asks its server who is signed in. None
  wrote an entry for the folder it ran in.
- **When.** The store (`agentSignIns`) asks when Settings, Agents shows and
  after a save that changes the agents, and when the New worktree or Start
  work dialog opens if it last asked over 60 seconds ago. Never at start and
  never on a timer. An older answer never replaces a newer one, and one for a
  row as it was before a save is not shown for it.
- **Platforms.** It runs on every platform and was run on Linux only. On
  macOS an agent may keep its login in the system keychain, and the system
  may then show a dialog of its own, which the app cannot keep from showing.
  Antigravity CLI reads the system keyring on Linux too, so a locked keyring
  may show its own unlock dialog.

### Signing in

Sign in (issue 348) runs an agent's own login in a session the person sees,
so its own questions and browser flow work. The app holds no login and
stores no token, key, or anything the login prints: what it prints is in
that session's terminal only, as any session's is. API keys are out of
scope.

| Agent | Login | Checked |
| --- | --- | --- |
| Claude Code | `claude auth login` | 2.1.353 |
| Codex CLI | `codex login` | 0.179.0 |
| Cursor CLI | `cursor-agent login` | 2026.12.15-99da7c2 |
| Antigravity CLI | `agy login` | 1.6.1 |
| Grok Build | `grok login` | 1.0.92 |
| OpenCode | `opencode auth login` | 2.4.1 |

Each was checked with its `--help` on Linux on 2026-12-20 and is
`signIn.login` in the registry. Gemini CLI is no longer in the registry
(issue 1061): Antigravity CLI takes its place. GitHub Copilot CLI signs in inside its own prompt, but it was not
installed where this was checked. Amp's docs give `amp login`, but it was
not run. Qwen Code and Pi were not checked. All of these
have `signIn.login` null, so they get no Sign in.

- **Who gets it.** A saved row, found, whose agent has a login and whose
  executable is named as the agent's own, while it is signed out or not
  known for want of a status command, over its time, or with an answer the
  app does not know (`offersSignIn` in `src/shared/agent-sign-in.ts`). Not
  a wrapper, which is never run, a row with a key set, with which the agent
  already works, or a status command that could not start. The main process
  puts the login, as one line with the row's executable as typed, in
  `AgentSignIn.login`.
- **Where.** On the Sign-in line in Settings, Agents, and under the Agent
  field of the New worktree dialog while the chosen agent says it is
  signed out. Settings runs it in the selected worktree, else the first
  listed repository's primary checkout, and offers it off with a reason
  when there is no repository; the dialog runs it in its repository's
  primary checkout (`src/mainview/sign-in-format.ts`). The app has no
  session outside a worktree, and no login depends on the folder.
- **Shown first.** Sign in… opens a dialog with the exact login and where it
  runs, and Run. The request is `OpenTerminalRequest.signIn` with the
  agent's name and the login shown; the main process runs only
  `[found executable, ...signIn.login.arguments]` with the row's config
  folder as the agent's folder variable, and nothing when the login it
  would run differs from the one shown (`requestedSignInOf` and
  `signInLaunchOf` in `src/shared/open-request.ts`, which the mock engine
  uses too). The request is read alone: nothing else that starts in place
  of the shell goes with it.
- **The session.** Kind `sign-in`, named "Sign in to <agent>". No
  conversation id, resume, or status hook argument is added (it still gets
  the status variable every session gets), it is not saved at quit,
  and when the login ends the session stays ended, as a Timber command's
  does, rather than going on as a shell. From Settings, Settings closes and
  the session is chosen. From the New worktree dialog, the dialog is put
  aside with everything in it: its request leaves `AppState.dialog` for
  `AppState.signInWait`, so shortcuts and focus work as with no dialog open,
  while `Dialogs` keeps it drawn, closed, in the same place. It shows again
  once the session ends or is closed, or at once when the login does not
  start; a dialog opened meanwhile drops it.
- **After.** When a `sign-in` session ends or is closed, the store asks
  again at once whether each agent is signed in.

### Plan limits

`Engine.agentUsage` gives the plan limits of the saved agents whose limits
can be read: Claude Code and Codex (issue 555) and Antigravity CLI (issue
740) through their own clients, never around them, and Cursor (issue 556)
and OpenCode (issue 1062) with an API key the person pastes in Settings. The rule holds for every
agent: the app never reads an agent's credentials, from a file or the
system keychain, and never calls a vendor's usage service with them (such as `api.anthropic.com/api/oauth/usage`
or ChatGPT's `backend-api/wham/usage`, which other tools call with the
agent's stored token, or Cursor's `cursor.com/api/usage` with the editor's
session cookie). An agent gets a usage recipe in the registry
(`AgentDefinition.usage`) only when its own client gives the numbers
(`source: "client"`), or, when its client cannot, a key the person gives
can (`source: "key"`).
`tests/no-agent-credentials.test.ts` fails if any file under `src` names a
credentials file, a keychain item, the Cursor editor's state database
(`state.vscdb`), its stored sign-in (`cursorAuth/`), its session cookie,
Antigravity's or Gemini CLI's token files (`acp_token.json`,
`oauth_creds.json`), Google's Code Assist backend
(`cloudcode-pa.googleapis.com`) or its quota methods
(`retrieveUserQuotaSummary`, `fetchAvailableModels`), which an older
third-party client called with Antigravity's token, or such an endpoint, so
the names are kept out of the code and its comments.
It allows one name, the token field of Cursor's key exchange, once, in
`src/shared/cursor-usage.ts`, and checks that no other file names Cursor's
host, and that only `src/shared/opencode-usage.ts` names OpenCode Go's
usage endpoint.

| Agent | Run | Sent on standard input | Answer |
| --- | --- | --- | --- |
| Claude Code 2.1.337 | `claude -p --tools "" --restricted --safe-mode --strict-mcp-config --no-session-persistence --input-format stream-json --output-format stream-json --verbose` | one `control_request` with `subtype` `get_usage` and `skip_behaviors: true` | a `control_response` line: `rate_limits_available`, and `rate_limits` with `five_hour`, `seven_day`, and `model_scoped` windows, each `utilization` (0 to 100) and `resets_at`, and `seven_day_breakdown.as_of`, the server's time for the numbers |
| Codex CLI 0.172.0 | `codex app-server` | JSON-RPC lines: `initialize`, `initialized`, `account/rateLimits/read` | `rateLimitsByLimitId` (`codex` is the plan's, others a model's) and `rateLimits`, each with `primary` and `secondary` windows: `usedPercent`, `windowDurationMins`, `resetsAt` in seconds |
| Antigravity CLI 1.5.28 | `agy usage --json` | nothing; it ends on its own | one JSON line: `status` `SUCCESS`, and `command.data.groups[]`, each a `name` and `buckets[]` of `window` (`5h` or `weekly`), `remaining_fraction` (0 to 1), and `reset_time`, missing for a bucket not yet used |

Run on Linux on 2026-12-02. Claude Code with these arguments ran no hooks,
MCP servers, or tools, and kept no conversation; with its input closed it
answered and ended in about 1.6 seconds. The app keeps its input open and
kills it once it answered, as for Codex; signed out, or with an API key, it answers
`rate_limits_available: false`. Codex ends when its input closes, before
it answers, so the input stays open; signed out, it answers an error that
says authentication is required. Its answer also holds the account's id,
which is dropped, and its free resets (`rateLimitResetCredits`), of which
only the count and each available reset's title and expiry are kept (see
"Codex's resets" below).

**Antigravity CLI** (issue 740), run on Linux on 2026-12-10. `agy usage
--json` asks no model and spends no tokens; with its input closed and no
terminal it printed one line and ended with exit code 0 in about 1.8
seconds. It is not stopped once it answered, as the others are: it is sent
nothing (`UsageProtocol.input` is null, with no `answered`) and the app
waits for it to end, and an exit code other than 0 reads `unavailable`
whatever it printed. The group "Gemini Models", or one whose buckets' ids
all start with `gemini-`, gives the plan's own windows; every other group,
such as "Claude and GPT models", gives windows for those models, under the
group's name. A bucket's percent used is `1 - remaining_fraction`, its label
`5-hour` or `Weekly` from `window` (another length is skipped), and its
reset time `reset_time`, or none when the bucket has none. Everything else
is dropped: the envelope's `conversation_id` and text `response`, the
descriptions, and the bucket ids. Signed out, its status command
(`agy login --status`) says so first and `usage` is not run. It added no
conversation, but each run writes a log file of its own under
`~/.gemini/antigravity-cli/log/` and updates its caches there, as any `agy`
run does. Antigravity CLI has no config folder variable, so a wrapper row
gets no limits.

**Cursor** (issue 556). cursor-agent 2026.12.02-5c6ebdc shows its usage
only in its interactive screen (`/usage`); `status` and `about --format
json` give none, and it has no headless mode for it, so it cannot be asked
as the others are. Cursor's documented Admin API (`api.cursor.com`) needs a
team admin's key, so it does not serve a person on their own plan. So, as
T3 Code does, the person makes a user API key in Cursor's dashboard and
pastes it in Settings, Agents, and the main process makes the two requests
cursor-agent itself makes, to its default host `https://api2.cursor.sh`:
`POST /auth/exchange_user_api_key` with the key as a bearer token, which
answers a short-lived token (as cursor-agent's own `--api-key` does), then
`POST /aiserver.v1.DashboardService/GetCurrentPeriodUsage` with that token
(as its `/usage` does), with the headers cursor-agent sends, among them
`x-cursor-client-type: cli`, so the request names itself as cursor-agent.
Cursor does not document these two endpoints; the owner chose them over the
admin-only API. No Cursor file is read, and the
token is used once and dropped.

| Answer | Read as |
| --- | --- |
| `planUsage.totalPercentUsed`, `autoPercentUsed`, `apiPercentUsed` | "Included", "Auto", "API"; a part left out (Cursor leaves out zero) is 0%, and no `planUsage` gives none |
| `spendLimitUsage.individualUsed` and `individualLimit`, in cents | "On-demand", the percent used of its own limit, only when the limit is above 0 |
| `billingCycleEnd`, epoch milliseconds as a string | every window's reset time |
| `billingCycleStart`, `displayMessage`, `enabled`, the rest | dropped |

An answer with neither is `unavailable`. A 401 or 403 from the exchange is
`key-rejected`. A Team plan's answer, recorded on 2026-12-02, also holds
`includedSpend`, `bonusSpend`, `limit`, a tooltip, display messages, and
the models of the Auto bucket, all dropped; its `spendLimitUsage` gave only
the team's pooled use, so it shows no On-demand window.

**OpenCode** (issue 1062). OpenCode 2.4.1 prints no plan limits: `opencode
stats` shows usage statistics kept on this computer, and no other command
gives limits. Its subscription, OpenCode Go, documents a usage endpoint
(https://opencode.ai/docs/go/, read on 2026-12-20): `GET
https://opencode.ai/inference/go/v1/usage` with a personal API key made in
the OpenCode Console (`opencode.ai/console`) as a bearer token. So, as for
Cursor, the person pastes such a key in Settings, Agents, and the main
process makes that one request (`openCodeUsageRequest` and
`readOpenCodeUsage` in `src/shared/opencode-usage.ts`). No OpenCode file or
sign-in is read. A run without a key on 2026-12-20 answered 401
`AuthError`; the 200 and 403 answers are the documentation's examples, not
run, since no OpenCode Go key was at hand.

| Answer | Read as |
| --- | --- |
| `usage.rolling`, `usage.weekly`, `usage.monthly`, each `percent` (0 to 100 used) and `resetsAt` (ISO) | "5-hour", "Weekly", "Monthly"; a window without a `percent` is left out, and a `resetsAt` that is not an ISO date and time is no reset time |
| each window's `status` (`ok`, or `rate-limited` once used up) | dropped: the percent says as much |
| 401 (no such key), or 403 whose `error.type` is `EntitlementError` (a key OpenCode Go does not cover) | `key-rejected` |

Another status, a 403 of another kind (which a proxy or a block on the
way may answer, and which says nothing of the key), or an answer with no
window, is `unavailable`. OpenCode
with another provider's key has no plan to show: the row's "Show plan
limits" switch turns it off.

**No meter** (issue 1062), settled from vendor documentation on 2026-12-20.
None of these clients was installed or run for it; the versions are the
last ones run for other work. Issue 1069 runs each and adds a recipe where
one can be read.

- **GitHub Copilot CLI** (last run as 1.0.116). GitHub documents a person's
  premium requests on GitHub.com, and in the CLI only as a warning near the
  limit. Its REST report of a user's premium requests
  (`/users/{username}/settings/billing/premium_request/usage`) gives how
  many were used, not the plan's allowance, so no percent.
- **Qwen Code** (last run as 0.28.4). Its free Qwen OAuth tier, the only
  plan it had, ended on 2026-04-15; otherwise it bills the person's own API
  key, which has no plan.
- **Amp** (last run as 0.0.1795809628). Its pricing page says `amp usage`
  prints the credit balance, but what it prints is not documented, and it
  was not run.
- **Pi** (last run as 1.7.0). It has no plan of its own: it runs on the
  person's provider keys or signs in to another vendor's plan, whose limits
  are that vendor's.

- **The key** (`src/bun/agent-keys.ts`). `agent-keys.json` beside the
  settings file, `{ "v": 1, "keys": { "cursor": "..." } }`, made with mode
  0600 (which holds on Linux and macOS only), written and synced to a
  temporary file renamed over it, as `phone.json` is, in the settings folder,
  made if missing; a file others can read is made private when read. One
  key for each agent whose recipe reads with a key (Cursor and OpenCode); a
  key for another is refused. A key is one line without spaces, of 4096 characters
  at most (`cleanAgentKey` in `src/shared/agent-usage.ts`, which the mock
  engine shares); anything else is refused and the saved key stays. A file
  this version cannot read is left as it is and no key is used; saving or
  removing a key then replaces it with a file holding only that change, and
  its message says so. `Engine.agentUsageKeys` answers which agents have a key, never a
  key; `Engine.setAgentUsageKey` saves one or removes it with null. The key
  never goes to the window, a log, or anywhere but its agent's vendor:
  Cursor's host, or OpenCode Go's usage endpoint.
- **The shape.** `src/shared/agent-usage.ts` is pure: the window model
  (`label`, `percentUsed`, `resetsAt`, `model`, null for the plan's own),
  a reading (`read` with its windows, `not-signed-in`, `no-key` and
  `key-rejected` for an agent read with a key, or `unavailable`),
  and `USAGE_PROTOCOLS`, one entry per protocol a recipe names: what is
  written, when the answer is there, and its reader (`readClaudeUsage`,
  `readCodexUsage`). Claude's windows are "5-hour" and "Weekly", and each
  `model_scoped` entry a weekly window of its `display_name`. Codex labels a
  window from `windowDurationMins` (300 is "5-hour", a week "Weekly", 28
  days or more "Monthly"); without it, a Free or Go plan's primary window is
  monthly, else 5-hour, and the secondary weekly. A percent is held to 0 to
  100. Anything else is `unavailable`. Cursor's requests and readers
  (`cursorExchangeRequest`, `cursorUsageRequest`, `readCursorExchange`,
  `readCursorUsage`) are in `src/shared/cursor-usage.ts`, and OpenCode's
  (`openCodeUsageRequest`, `readOpenCodeUsage`) in
  `src/shared/opencode-usage.ts`. Another agent
  adds a recipe and a protocol entry; the reader, the store, and the
  readout stay.
- **Which rows.** As for signing in (`src/bun/agent-ask.ts`, shared with
  `src/bun/agent-sign-in.ts`): rows whose agent has a recipe, whose
  executable was found and is named as the agent's own, with "Show plan
  limits" on (`AgentSetting.planLimits`, saved only when false; a value that
  is not false leaves it on and never costs the list). A wrapper is never
  run, since it could start a session; one with a config folder, such as a
  `claude-personal` script that sets `CLAUDE_CONFIG_DIR`, is asked through
  the agent's own executable found on the PATH with that folder in its
  place (`usageSetting` in `src/shared/agent-usage.ts`), its status command
  too. Rows that run the same executable with the same config folder are
  one account and one reading, under the first row's name. Cursor runs nothing, so any found row that runs it, a wrapper too, is
  its row; it has one key, so all its rows are one account, even with
  different `CURSOR_CONFIG_DIR` folders, and one reading under the first
  row's name. OpenCode, read with a key, is the same: any found row that
  runs it is its row, and all its rows are one account.
- **How it runs** (`src/bun/agent-usage.ts`). First the row's status command
  (`SignInReader.readOne`): signed out gives `not-signed-in` and the client
  is not run; not known still asks. Then the found executable with the
  recipe's arguments, without a shell or a terminal, in a new empty folder
  only this user can open, with the app's environment and the row's config
  folder and without the session variables. `runOnce` gained `stopWhen`:
  the input stays open, and once the answer is in what the client printed it
  is killed with its process group, which is not late. One that takes over
  20 seconds is killed and `unavailable`. An agent read with a key, such as Cursor, gets no status command and nothing runs: with no key
  it reads `no-key` at once, with no request and without starting the
  5 minutes; with one, the two requests go with `redirect: "error"`, so
  neither the key nor the token follows a redirect to another host, an
  answer is read only until it passes 64 KiB, which is then not used, and both requests share the same 20
  seconds; a failure is `unavailable`. OpenCode is the same, with its one
  `GET`, which sends no body. Each keyed protocol is one entry of
  `KEY_PROTOCOLS` in `src/bun/agent-usage.ts`.
- **Claude Code's last numbers** (issue 677). Claude Code's usage request
  (`GET /api/oauth/usage`, made by the client, never the app) answers 429
  when many readers share one login, and Claude Code then does not ask
  again for 300 seconds. A fresh `-p` process then answers the last numbers
  it kept, up to an hour old, as a success with `rate_limits_available:
  true` and no flag. Only `rate_limits.seven_day_breakdown.as_of` says how
  old they are. `readClaudeUsage` gives it on the reading as `asOf`, when it
  can be read, and `usageTime` (`src/shared/agent-usage.ts`, which the mock
  engine shares) makes it the reading's `readAt` when it is before the
  moment of the read; a missing, unreadable, or later time is ignored and
  `readAt` is that moment. A reading whose numbers were 5 minutes old or
  more when read (`USAGE_STALE_MILLISECONDS`, kept apart from the floor) is
  `stale`, and the readout says so. Codex and Cursor give no such time.
  The time comes from the client's own answer: the app reads none of the
  agent's files. Running sessions show newer numbers because they read the
  rate-limit headers of each reply, which the app cannot get without
  sending a prompt, which it never does. `get_usage` is sent with
  `skip_behaviors: true`, which skips Claude Code's scan of a week of
  transcripts that the app never reads; an older client ignores it. On
  2026-12-05 Claude Code 2.1.337 answered with `"behaviors": null`, and two
  fresh answers a few minutes apart had an `as_of` 15 and about 40 seconds
  old, so a fresh reading is not taken for stale. Whether the server can
  give an older `as_of` on a fresh answer is not checked. The server's time
  is compared with this computer's clock: a clock 5 minutes or more ahead
  marks fresh readings stale, and one behind can hide old numbers, since a
  time after the read is ignored. `as_of` is read only as an ISO date and
  time.
- **The 5-minute floor.** Each account is asked at most once in 5 minutes,
  whatever came of it: an answer, a failure, a timeout, or the limits turned
  off and on. In between the last reading is answered. A read during another
  shares its question. The readout's Refresh is the person's own ask: it
  reads with `fresh` (`Engine.agentUsage({ fresh: true })`, through
  `AppStore.refreshAgentUsage`), which asks every account at once, and the
  5 minutes start again from it. A section's own Refresh reads with `fresh`
  and the row `name` of its section (`refreshAgentUsage(name)`), which asks
  only the account whose first saved row has that name, and none when no
  account's has (a row renamed meanwhile); the others are read as without
  `fresh`. `AppState.agentUsageRefreshing` holds that name while it is
  asked. A used Codex reset asks its own account again the same way, so the
  other agents are not asked before their 5 minutes. The floor counts from
  the question, never from a reading's `readAt`. Opening the readout, the window's focus
  back, and a save still wait the 5 minutes. One more exception: a new key of an agent read with one, Cursor's or OpenCode's (`UsageReader.keyChanged`),
  drops the reading and stops a question under way, which then keeps
  nothing, and is asked at the next read, since it may be another account;
  the same key saved again, or a key removed, drops the reading but keeps
  the 5 minutes.
- **Off.** Turning a row's limits off drops its reading, kills a question
  under way, and keeps nothing it answers. The store drops it from the
  readout at once.
- **What leaves.** Only the windows, and the time a client gives for them. What a client printed or a vendor
  answered stays in the main process's memory, is never logged or stored,
  and no part of it is in the answer.
- **When.** The store (`agentUsage`) asks at start, when the window gets the
  focus back and it last asked 5 minutes ago or more, when the readout opens
  (the same), on Refresh (with `fresh`, past the 5 minutes, for every account or one section's), and after a save that changed the agents or their
  switches. Never on a timer. Saving only a switch does not look for the
  agents again or ask whether they are signed in. After a key is saved or removed
  (`setAgentUsageKey`), the agent's reading leaves the readout at once and
  the limits are asked again. Settings, Agents reads which agents have a
  key when it shows.
- **The readout** (`src/mainview/components/PlanLimits.tsx`, words in
  `src/mainview/agent-usage-format.ts`): see docs/design.md, "Plan limits".
  `Preferences.planLimitsPlace` puts it in the title bar or at the foot of
  the sidebar. The sidebar scrolls, so there the popover is fixed to the
  window above the button. The mock engine (`src/mainview/engine/mock-usage.ts`)
  answers sample readings for the rows that would be asked, Cursor's too:
  it starts with a Cursor key saved, has no Cursor row by default, and
  reads `no-key` once the key is removed. OpenCode starts without a key, so
  an OpenCode row reads `no-key` until one is saved, then OpenCode Go's
  5-hour, Weekly, and Monthly windows. Its Antigravity has the
  "Gemini Models" windows and a "Claude and GPT models" group, one window
  of which has no reset time. Its Codex has two resets; using
  one empties the plan's windows, and a repeated attempt key answers
  `already-redeemed`.
- **Codex's resets.** Codex grants free resets of its limits, each one
  "Full reset (Weekly + 5 hr)". `readCodexUsage` keeps them as
  `UsageReading.resets`: `availableCount`, and for each credit whose
  `status` is `available`, its `title` and `expiresAt`, soonest to expire
  first. Their ids, `description`, and `grantedAt` are dropped, and an
  answer with none gives no `resets`. A reset is used through
  `Engine.useUsageReset({ name, attempt })`, after the person confirmed it
  in the readout. `UsageReader.useReset` finds the account the row `name`
  reads and runs its own `codex app-server` as a read does: no shell, a new
  empty folder, the row's config folder, killed with its process group once
  it answered, and `unavailable` after 20 seconds. It sends `initialize`,
  `initialized`, and `account/rateLimitResetCredit/consume` with
  `{ idempotencyKey: attempt }` and no `creditId`, so Codex picks which
  reset is used (`UsageProtocol.reset` in `src/shared/agent-usage.ts`).
  Its `outcome` is answered: `reset`, `nothingToReset`, `noCredit`, or
  `alreadyRedeemed`; anything else, an error, or no answer is `failed`.
  This is the only request the app sends that changes an account.
  - One reset at a time for an account: a second ask while one runs shares
    it.
  - The store (`AppStore.useUsageReset`) makes the attempt key with
    `crypto.randomUUID()` and keeps it after a failure, so trying again is
    the same attempt and never uses a second reset. Codex answers a repeated
    key that already reset with `alreadyRedeemed`.
  - After `reset` or `alreadyRedeemed`, the account's 5 minutes are dropped
    and the store reads the limits again with `fresh`.
  - A change of key or of the limits' switch does not stop a reset under
    way, since a reset once sent is the person's. Quitting kills it.
  - Claude Code 2.1.337 has no resets. Its `get_usage` answer has none, and
    no control request uses one. Cursor and OpenCode have none either. None of them has a
    `reset` in its protocol, so none shows the button.
  - Checked against Codex CLI 0.173.0's own schema
    (`codex app-server generate-json-schema` and `generate-ts`, where the
    method is not marked experimental). It was not run against a real
    account, since that would use one of the owner's resets.
- **Platforms.** Run on Linux only. On macOS an agent's own client may read
  its login from the keychain, and the system may then show a dialog of its
  own.

### Going back to a conversation

After a restart an agent session goes back into the conversation it was in,
which the agent itself keeps (see "After a restart" under
[terminal sessions](#terminal-sessions)). The arguments are added when the
agent starts and never stored in Settings (`src/shared/agent-resume.ts`,
with each agent's words in its `resume` in the
[agent registry](#the-agent-registry)).
Verified on Linux, against each installed version:

| Agent | Verified | Fresh start | Going back | Source |
|---|---|---|---|---|
| Claude Code 2.1.329, 2.1.330 | 2026-11-20 | `claude --session-id <uuid> <args>`, with a UUID the app makes | `claude --resume <uuid> <args>` | `claude --help`: "`--session-id <uuid>` Use a specific session ID for the conversation (must be a valid UUID)"; "`-r, --resume [value]` Resume a conversation by session ID or name" |
| Codex CLI 0.170.0, 0.171.0 | 2026-11-20 | `codex <args>`; no flag sets or prints the id | `codex resume <uuid> <args>` | `codex resume --help`: "Usage: codex resume [OPTIONS] [SESSION_ID] [PROMPT]", with the same options as `codex --help` |
| Grok Build 1.0.92 | 2026-11-22 | `grok --session-id <uuid> <args>`, with a UUID the app makes | `grok --resume <uuid> <args>` | `grok --help`: "`-s, --session-id <SESSION_ID>` Use a specific session UUID for a new conversation"; "`-r, --resume [<SESSION_ID_OR_TITLE>]` Resume a session by ID or title". Its README calls `--session-id` headless only, but the interactive screen honors it: run, it made that session and went back to it |
| Cursor CLI 2026.11.19-f005e9d, 2026.11.22-e9042b2 | 2026-11-22 | `cursor-agent <args>`; no documented flag sets the id | `cursor-agent --resume <chat id> <args>` | `cursor-agent --help`: "`--resume [chatId]` Select a session to resume"; run, both `--resume <id>` and `--resume=<id>` went back to a chat |
| OpenCode | not verified | `opencode <args>` | starts fresh | its ways back were not checked; 1.19.6 and 2.4.1 were run for their status only (issue 353) |
| GitHub Copilot CLI | not verified | `copilot <args>` | starts fresh | only the editor's `copilot` stub was installed; 1.0.116 was run for its status only (issue 354), and its ways back were not checked |
| Qwen Code 0.28.4 | 2026-11-27 | `qwen --session-id <uuid> <args>`, with a UUID the app makes | `qwen --resume <uuid> <args>` | `qwen --help`: "`--session-id` Specify a session ID for this run."; "`-r, --resume` Resume a specific session by its ID. Use without an ID to show session picker." |
| Pi 1.7.0 | 2026-11-27 | `pi --session-id <uuid> <args>`, with a UUID the app makes | `pi --session-id <uuid> <args>`, the same words | `pi --help`: "`--session-id <id>` Use the current directory's existing session with the ID, creating it otherwise" |
| Amp 0.0.1795809628-g8ae72c | 2026-11-27, starts fresh | `amp <args>` | starts fresh | `amp threads continue <id>` goes back, but not a way back for the app: threads are on Amp's servers, no flag sets a new thread's id, and its only local record is an undocumented file with a hashed name |

An agent the table marks not verified has `resume: null` in the registry:
it starts as typed and fresh after a restart, like a custom agent, until
its flags are checked against an installed version.

What the app adds goes first, before the arguments from Settings, so no
option that takes several values (Codex's `-i, --image <FILE>...`) and no
`--` can take it for one of theirs.

- **Which agents.** The agent picked for the row in Settings, when one
  was, else the one the executable's last path part as typed in Settings
  is: `claude`, `codex`, `grok`, `cursor-agent`, `qwen`, or `pi` (or `agent` leading to
  Cursor's, see [the agent registry](#the-agent-registry); `.exe` cut, in
  any case, on Windows). Only the agents of the registry with a `resume`
  go back. With Detect, anything
  else, a wrapper script included, starts exactly as typed and fresh after
  a restart, except `env` running an agent, read as below. So when an agent's command now runs another program, it gets
  no resume flag, and one agent never gets another's id. A wrapper such as
  `claude-personal` goes back once its row picks Claude Code: it gets
  `--session-id <uuid>` on a fresh start and `--resume <uuid>` after a
  restart, ahead of its own arguments, and the rules below still read
  those arguments. The agent of a workflow's own command or of an arena
  attempt, which come from Timber, is the one its executable is by name;
  it gets the id of a new conversation by the same rules, and never goes
  back to one with Timber's arguments: put to sleep or saved at quit, it
  comes back as its agent typed into a Terminal chip (issue 1043).
- **A command of a row in Settings that starts with `env`** (issue 659),
  such as `env CLAUDE_CONFIG_DIR=<folder> claude`, is read through it
  (`readEnvCommand` in `src/shared/env-command.ts`, which names no agent):
  the `NAME=value` words are what `env` sets, the next word is the program,
  and the words after it are the program's own. When that program is an
  agent, by the row's picked agent or by its name (the file it leads to
  looked up on the PATH `env` sets, else the app's), the rules here read
  the program and its arguments, and the app's words go right after the
  program, not after `env`: `/usr/bin/env CLAUDE_CONFIG_DIR=<folder>
  claude --resume <uuid> --model opus`. The program is passed to `env` as
  typed, so `env` finds it as before, and the command shown is what runs.
  The session's `shell` is the program as found, so its chip and mark name
  the agent, and the status hook files, the sleeping chip, and Settings'
  Detect read the same program. Its conversation folder is read with
  `env`'s variables on top of the app's, so `CLAUDE_CONFIG_DIR`,
  `CODEX_HOME`, `HOME`, or `XDG_CONFIG_HOME` set there count, and the
  folder variable wins over the row's Config folder, as `env` sets it
  after the app does. An option of `env` before the program (`-i`, `-u`,
  `-S`, `-C`, `--`), no program, or a program that is no agent leaves the
  command exactly as typed, and an `env` command that is not read through
  never gets the app's words, even with an agent picked. A workflow's own
  agent and an arena attempt run as Timber gives them and are not read
  through `env`. Asking an agent for its sign-in, plan limits, or text
  runs the executable without `env`'s variables, so such a row is a
  wrapper there with its agent picked, and no agent with Detect. A
  relative folder (`env CLAUDE_CONFIG_DIR=.claude-x claude`) is not taken,
  as for the other variables: the app looks in the default folder and the
  agent starts fresh, with the note. Settings' line of where the row was
  found names `env`, not the program.
- **A command that already picks a conversation, or runs without one,** is
  started exactly as typed, fresh, with no id saved: for Claude Code
  `--session-id`, `--resume`, `-r`, `--continue`, `-c`, `--from-pr`,
  `--teleport`, `--print`, `-p`, `--fork-session`, `--cloud`, `--bg`,
  `--background`, `--help`, `-h`, `--version`, `-v`, also as `--resume=<id>`
  and inside a group of short options such as `-cp` (not for Pi, which reads
  no group of short options and has short options of several letters, such
  as `-nc`, so those keep its way back); for Codex `resume`,
  `fork`, `exec`, `e`, `review`, `--help`, `-h`, `--version`, `-V`; for
  Grok Build `--session-id`, `-s`, `--resume`, `-r`, `--continue`, `-c`,
  `--fork-session`, `--single`, `-p`, `--prompt-file`, `--prompt-json`,
  `--worktree`, `-w`, `--cwd`, `--help`, `-h`, `--version`, `-v`; for
  Cursor CLI `--resume`, `--continue`, `--print`, `-p`, `--new-session-id`,
  `--cloud`, `-c`, `--background`, `-b` (both deprecated, still read),
  `--worktree`, `-w`, `--workspace`, `--list-models`, `--help`, `-h`,
  `--version`, `-v`; for Qwen Code `--session-id`, `--resume`, `-r`,
  `--continue`, `-c`, `--fork-session`, `--worktree`, `-p`, `--prompt`,
  `--acp`, `--experimental-acp`, `--input-format`, `--output-format`, `-o`,
  `--list-extensions`, `-l`, `--help`, `-h`, `--version`, `-v`; for
  Pi `--continue`, `-c`, `--resume`, `-r`, `--session`, `--session-id`,
  `--fork`, `--no-session`, `--session-dir`, `--agent-dir`, `--print`, `-p`,
  `--mode`, `--export`, `--list-models`, `--help`, `-h`, `--version`, `-v`.
  The worktree, `--cwd`, and `--workspace` options start
  the agent in another folder, where the app would not find its
  conversation, and a Grok started with `--worktree` again would make
  another worktree. So is a
  command with `--`, or whose first argument is not an option and names a
  subcommand (`claude mcp list`). A first argument that is no subcommand
  is a prompt (issue 1043) for an agent whose subcommands the registry
  lists (`subcommands` in its `resume`): Claude Code's from `claude
  --help` of 2.1.353 and Grok Build's from `grok --help` of 1.0.92, each
  with its other names (`plugins`, `kill`, `upgrade`, `disk-usage`, `v`).
  Such a prompt leaves room for the app's words, which go before it
  (`claude --session-id <uuid> "fix it"`), and the agent goes back
  without it (`claude --resume <uuid>`), as it was sent already. For any
  other agent (Codex, Cursor CLI, Qwen Code, Pi), whose subcommands were
  not checked, a prompt first starts it as typed, as before (`codex "fix
  the bug"`). Words are matched whole.
- **Where the conversations are.** Claude Code keeps each as
  `<config>/projects/<folder>/<uuid>.jsonl`, `<config>` being
  `$CLAUDE_CONFIG_DIR` or `~/.claude`. Codex keeps each as
  `<home>/sessions/YYYY/MM/DD/rollout-<local time>-<uuid>.jsonl`, `<home>`
  being `$CODEX_HOME` or `~/.codex`, with a first line of type
  `session_meta` that names its id, folder (`cwd`), start time, and
  `source` (`src/bun/agent-conversations.ts`). Grok Build keeps each as
  the folder `<home>/sessions/<URL-encoded working folder>/<uuid>/`, with
  a `summary.json`, `<home>` being `$GROK_HOME` or `~/.grok`; `sessions`
  also holds files of its own, such as `session_search.sqlite`. Cursor CLI
  keeps each chat as the folder
  `<config>/chats/<md5 of the working folder>/<uuid>/`, with a
  `meta.json` that names its `cwd`, `createdAtMs`, `hasConversation`, and
  a title, and a `store.db`; `<config>` is `$CURSOR_CONFIG_DIR`, else
  `$XDG_CONFIG_HOME/cursor`, else `~/.cursor`, in the order Cursor's own
  code reads them; the app takes either variable only as a full path, so a
  relative one is looked for in the default and the agent starts fresh.
  Qwen Code keeps each as `<home>/projects/<folder>/chats/<id>.jsonl`,
  `<home>` being `$QWEN_HOME` or `~/.qwen`, where `<folder>` is the working
  folder with every character that is not a letter or digit as `-`; before
  a first message only a `<id>.runtime.json` is there. Pi keeps each as
  `<agent>/sessions/<folder>/<time>_<id>.jsonl`, `<agent>` being
  `$PI_CODING_AGENT_DIR` or `~/.pi/agent`, where `<folder>` is the working
  folder with each `/` as `-`, between two `--`; the id is compared in lower
  case. `QWEN_RUNTIME_DIR`, `PI_CODING_AGENT_SESSION_DIR`, Pi's
  `--session-dir`, and Pi's `sessionDir` setting move them, so the app does
  not find them and the agent starts fresh with the note. A row's Config
  folder takes the place of `<config>` or `<home>`: the agent starts with
  `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GROK_HOME`, `CURSOR_CONFIG_DIR`,
  `QWEN_HOME`, or `PI_CODING_AGENT_DIR` set to it, also when its arguments
  start it as typed, and its conversation is looked for there, at start
  and at quit. Without one, the variable is left as the app has it, and
  the folder is the one it names or the default. The folder is fixed when
  the session starts (`RunningSession.conversationFolder` in
  `src/bun/terminals.ts`), so a save in Settings while it runs does not
  move it. The shell an ended agent leaves does not get the variable. A
  wrapper that sets the variable to another folder itself wins inside the
  agent, so the app looks in the wrong place and the agent starts fresh,
  with the note. The placeholder "Default: ~/.cursor" in Settings does not
  know `XDG_CONFIG_HOME`, which only the main process reads. The app only
  looks: it never writes there, and of a conversation it reads nothing but
  the first line of a Codex session file and a Cursor chat's `meta.json`
  (at most 64 KiB), of which it keeps only `cwd`, `createdAtMs`,
  `hasConversation`, and `isSubagent`. The chat's title is never kept or logged.
  For an agent typed into a Terminal chip it also reads a Grok Build
  session's `summary.json` (at most 4 MiB), keeping only `info.id`,
  `info.cwd`, and `created_at`, never the summary or title. For that agent,
  and for a Claude Code the app started (issue 761), it reads Claude
  Code's `<config>/sessions/<pid>.json` for that process alone (at
  most 64 KiB, opened by that exact name, the folder never listed, since
  other files beside it hold keys), keeping only `sessionId` once `pid`,
  `kind` (`interactive`), `procStart` (the start in `/proc/<pid>/stat`, so
  a file a crash left for a reused pid does not count), and `cwd` match.
  That file is Claude Code's own and undocumented: verified with Claude
  Code 2.1.332 and 2.1.346, and any other shape is no answer, so a typed
  agent's chip comes back as a shell and a started one in the conversation
  from its start. The Grok layout was verified with Grok Build 1.0.92.
- **The check before going back.** The id comes back from the window only
  as a UUID and only follows a word the main process adds itself. It is
  used only when the conversation's file is found in that agent's own
  folder, because the agents refuse an id they do not know: Claude Code
  prints "No conversation found with session ID" and exits, Codex "No
  saved session found with ID", Qwen Code "No saved session found with ID",
  and Grok Build "No saved copy of session ... was found remotely" after
  looking for it on its servers. Cursor CLI starts a new empty chat for an
  id it does not know, without a word. Pi starts a new session with an id it
  does not know, so the app checks first.
  Grok is checked for `sessions/<any folder>/<uuid>/summary.json`, Cursor for
  `chats/<any folder>/<uuid>/meta.json`, Qwen for
  `projects/<any folder>/chats/<uuid>.jsonl`, and Pi for
  `sessions/<any folder>/<time>_<uuid>.jsonl`, its name compared in lower
  case. Otherwise the agent
  starts fresh, and a
  dim line at the top of its terminal says "The saved conversation was not
  found, so <agent> started fresh." A Claude id is never found under
  Codex's sessions, and the reverse: each agent's id is looked for only in
  its own layout. Claude Code and Grok Build refuse `--session-id`
  together with `--resume` (Grok: "--session-id can only be used with
  --continue or --resume if --fork-session is also specified"), so the two
  are never combined.
- **Claude Code** gets `--session-id` with a new UUID on every fresh start,
  so its id is exact from the first moment. It shows in the command beside
  the chips. At quit the id is saved only when Claude Code wrote that
  conversation, so a session that never got a message starts fresh after a
  restart, without a note that it was not found. After `/clear`, Claude
  Code (2.1.346) writes the new conversation's file at once, before any
  message, with a record of type `derived-from` whose `sessions` name the
  one it left with `"via": "clear"`: a session cleared with no message
  since is saved in that new conversation and comes back in it, empty, at
  the point right after `/clear` (issue 884).
- **Grok Build** gets `--session-id` with a new UUID on every fresh start,
  as Claude Code does. Grok writes the session's folder as soon as its
  screen is up, before any message, and goes back to such an empty one
  too. It is not written when Grok never got that far (for example while
  it asks whether to trust the folder), so the id is saved at quit only
  when its `summary.json` is there. A session killed with SIGKILL, as the
  app's quit does, went back with its message.
- **Qwen Code** gets `--session-id` with a new UUID on every fresh start, as
  Claude Code does. Its id is saved at quit only when its `<id>.jsonl` is
  there. Before a first message only `<id>.runtime.json` is written, which
  `--resume` refuses, so such a session starts fresh after a restart, without
  a note that it was not found. Qwen Code refuses `--session-id` for an id
  that already exists, so it gets `--resume` to go back, never both.
- **Pi** takes the same word for a fresh start and to go back: `--session-id`
  with a UUID the app makes, so its id is exact from the first moment. Its
  session file is written only once there is a message, and its id is saved
  at quit only when that file is there, so a session that never got one
  starts fresh after a restart, without a note that it was not found.
  On every fresh start Pi prints "Warning: No project session found with id
  '<id>'; creating a new session with that id." at the top of its terminal.
- **Cursor CLI** has no documented flag that sets the id of a new chat, so
  its id is read at quit from its chats folder, as Codex's is, with the
  same rules for which sessions are searched (below): the newest chat in
  `<config>/chats/<md5 of the worktree's folder>/`, trying the folder as
  given and with its links followed, as Cursor names it, whose `meta.json`
  has that folder as `cwd`, `hasConversation` true, no `isSubagent` true
  (a subagent's chat, which Cursor's own list leaves out too), and a
  `createdAtMs` at or after the session's start, less two seconds. Cursor sets
  `hasConversation` once a message is sent, while it still runs, and a
  Cursor killed before a message leaves a folder with it false behind, so
  such a chat is never taken. The chat folders are in no order, so a
  search that runs out of time finds nothing rather than an older chat.
  Its bundle has a `--new-session-id <uuid>` that `--help` does not list;
  it is not used, since an option a later version drops would stop the
  agent from starting, and Cursor updates itself. A Cursor killed with
  SIGKILL went back to its chat. An ended Cursor, like an ended Codex,
  keeps no id for going back to its conversation.
- **Codex** has no such flag, so its id is read at quit from its own files:
  the newest session file whose first line has the worktree's folder as
  `cwd`, the source of the interactive terminal, no `parent_thread_id`,
  and a start at or after the session's own start, less two seconds, in
  the Codex home folder the session started with. The interactive
  terminal writes `source` `"cli"`, or `"vscode"` with `originator`
  `"codex-tui"` (`isTerminalSource` in `src/bun/agent-conversations.ts`);
  the editor and the desktop app write `"vscode"` with another
  `originator` (`"Codex Desktop"`, or `"Claude Code"` for Codex's plugin
  there), `codex exec` runs `"exec"`, and a subagent an object with a
  parent, so none of those is taken for the terminal's session (issue
  952). Seen on Linux: `"cli"` from Codex 0.144.6 to 0.169.0, and
  `"vscode"` with `"codex-tui"` in 0.159.0, 0.174.0, and 0.177.4. The newest
  wins, so a `/new` inside Codex is followed. Only day folders from the
  day before the session started on are opened, at most 1 MiB of a first
  line is read, newest file first, and the search of all worktrees
  together stops after 300 ms with what it has, after the Claude Code
  checks (50 ms in a save while the app runs, so a slow search may find
  only at quit). This search is made only for a worktree with exactly one
  running Codex session with that home folder, and none of the app's
  other Codex sessions there, whatever their home folder, ended after
  that one started, less the two seconds. Every session that runs Codex
  counts, picked or by its executable `codex`, also one started as typed,
  from a workflow, or for an arena attempt: otherwise the newest file
  would not tell their conversations apart (open A, open B, close B, quit
  would give A the conversation of B). The same holds for Cursor CLI,
  counted apart from Codex. When the last session of each agent of the
  registry ended in each worktree is kept in memory (`endedAgents` in
  `src/bun/terminals.ts`). An id is never given to two sessions, and the
  searches of Codex and Cursor share the 300 ms.
- **Several Codex sessions in one worktree** with the same home folder
  (issue 952) are told apart by when each started, since nothing in
  Codex's files names the terminal a conversation belongs to: a Codex
  terminal talks to a shared `codex app-server` process, one for each home
  folder, which writes and holds every terminal's session files, and its
  `thread-writer-locks` outlive a `/new`. Every session file that fits
  the rules above and began in the worktree's folder from the earliest
  session's start, less two seconds, is listed (`listCodexConversations`),
  and the list is used only when it is whole within the time left, has as
  many conversations as there are sessions, each began in exactly one
  session's window (from two seconds before its start to 30 seconds
  after), and each window holds exactly one (`matchByStart` in
  `src/bun/conversation-matching.ts`). A conversation never begins before
  its Codex started, so when every session has exactly one conversation,
  the only pairing that fits is the true one.
  Codex 0.177.4 begins a conversation when its prompt is up, after any
  question about trusting the folder or an update, and writes its file
  only at the first message, with that start in it. The group is told
  apart only when each of its sessions was started as Codex's own row
  or typed into a Terminal chip with no conversation picked, runs in the
  same folder, and has no known conversation (one it was opened with, or
  one in its arguments): one that went back to a conversation could have
  begun a new one with `/new` in another's window. None of the app's Codex
  sessions may have ended there since the earliest start. Otherwise, or
  when two started within 30 seconds of each other, when one never got a
  message, or when one began another conversation since, none of the
  group is given one: each keeps the id it was opened with, or starts
  fresh, and a typed one comes back as a shell. This is checked again at
  every save, so after a `/new` in one of them the others lose theirs
  too. After one of a told-apart group is put to sleep or closed, it
  counts as a session that ended there, so the others are saved with no
  conversation from then on. A Codex the app never saw, run outside it in
  that folder, is not counted, as for a single session. Not done for
  Cursor CLI, whose chat counts only once it has a message.
  One case is wrong and cannot be seen, a known gap of this rule: one
  Codex of the group never got a message, so it has no conversation file,
  and another began a new conversation (`/new`) inside its window, within
  30 seconds of its start. The counts and windows fit, and the one with no
  message comes back in the other's new conversation, which the other
  then does not; the other comes back in its older one. Nothing in
  Codex's files tells the two apart: no file names its terminal.
- **A custom agent** starts as typed and fresh, and says so when a
  conversation was asked for.
- **An agent typed into a Terminal chip** comes back only in its own
  conversation, or as a shell (see *An agent typed into a Terminal chip*
  under "After a restart").
- **A new conversation inside a running Claude Code** (issue 761). After
  `/clear`, or `/resume` into another conversation, a Claude Code the app
  started comes back in the conversation it was in at quit, or when it was
  put to sleep, not the one from its start. `movedConversations` in
  `src/bun/session-layout.ts` asks Claude Code's own file for the process
  that leads the session (`<config>/sessions/<pid>.json`, see "Where the
  conversations are" above), in the folder the session started with, and
  only reads it. The process must run in the chip's worktree, and the
  conversation must be there. Two sessions are never saved in one
  conversation: when two are in the same one, the session that was given it
  at its start keeps it, or neither takes it, and each other one keeps the
  id from its own start. With no answer, the id from the start is saved.
  A wrapper that replaces itself with Claude Code (`exec claude "$@"`, as
  `claude-personal` does with `CLAUDE_CONFIG_DIR` set to the row's Config
  folder) keeps the session's process, so it is followed too (issue 884).
- **Known limits.** Following a new conversation needs Claude Code's file
  for its process and `/proc`, so it works on Linux only. Where the row's
  command is a script that runs Claude Code as its child, or sets another
  config folder than the row's, the file is not found and the new
  conversation is not followed. The move is read at quit, when the
  session is put to sleep, and at each held-back write while the app runs
  (issue 903), which a status change sets off: after a crash, a session
  comes back in the conversation it had at the last write. A chip saved by a build
  before issue 761 comes back in the id from its start until it runs and
  a later quit saves it again. The move is not followed either when the
  time for the checks at quit is used up, or when Claude Code no longer
  runs in the chip's worktree. The conversations it went to are still in
  Claude Code's own `/resume` list. Grok Build, Qwen Code, and Pi keep no such
  file, so a new conversation started inside one of them is not followed
  either: it comes back in the one from its start. Two Codex sessions in one worktree, running
  together or one after the other, are not told apart. A prompt typed in
  Settings after options (`codex -m o3 "fix it"`) is sent again when the
  agent goes back. A prompt first (`claude "fix it"`) is left out when
  it goes back. A subcommand after an option (`claude --model opus mcp
  list`) is not told from a prompt, so it gets the app's words, and so
  does a subcommand an agent added after the version its list was
  checked with. A Codex
  started by hand in the same folder after the app's
  Codex session started can be taken for it. A Cursor chat's `meta.json`
  says nothing of where it came from, so a `cursor-agent -p` run, or a
  Cursor started by hand, in the same folder after the app's Cursor
  session started can be taken for it, and a Cursor session that went
  back to an older chat is saved with a newer chat when one was started
  there meanwhile. A Pi
  session in another folder passes the check, which looks in every folder,
  but Pi looks only in the working folder, so the session starts as new
  there. A Grok session kept only on
  Grok's servers, and no longer on this machine, starts fresh with the
  note. A typed Codex, Cursor CLI, or Grok Build found by the id in its
  arguments comes back in that conversation even after a new one was
  started inside it, and so does a Claude Code started again from a row
  whose wrapper script runs it as a child, since the app then reads the
  wrapper's process, not Claude Code's own file. A typed agent whose
  conversation began more than 30 seconds after it started (an agent that
  makes it only on the first message, after a wait) comes back as a shell
  unless it was found exactly. A typed agent whose open failed in a run is not tried
  again in that run, only at the next launch. When an agent changes where
  or how it keeps conversations, nothing is found and it starts fresh,
  never with an error.

### Agent worktrees under their session

When a Claude Code session starts subagents with worktrees of their own
(the Agent tool with worktree isolation), each is a Git worktree of the
repository, so `timber ls` lists it. The sidebar shows such a worktree
under the worktree of the session that made it, in a collapsible list
(issue 503, and "Sidebar" in docs/design.md). Neither the path nor the
branch says which worktree that is: Claude Code puts them all under the
primary checkout, at `.claude/worktrees/agent-<id>`, on
`worktree-agent-<id>`, starting at the session's HEAD.

The parent comes from Claude Code's own transcripts, in its configuration
folder: `CLAUDE_CONFIG_DIR` when it is a full path, else `~/.claude`, as
for going back to a conversation (`claudeConfigFolder` in
`src/bun/agent-conversations.ts`).

- `<config>/projects/<folder>/<session>/subagents/agent-<id>.jsonl` is a
  subagent's transcript. Its first record with a `cwd`, which must say
  `"isSidechain": true`, names the subagent's folder. A listed worktree at
  that folder is the child.
- `<config>/projects/<folder>/<session>.jsonl` is the parent session's
  transcript. Its first record with a `cwd` names the folder the session
  ran in. The listed worktree that holds it (the deepest, when a session
  ran in a folder inside a worktree) is the parent.

`<folder>` is Claude Code's slug of the session's folder: every character
but a letter or a digit becomes `-`. It is lossy (`a-b/c` and `a/b-c` share
one), so it only chooses where to look, never what the parent is: only
folders whose name starts with the slug of a listed worktree, its first
200 characters, are opened. The parent is always read from the parent
transcript's `cwd`. Paths are compared as given and with links followed.

`src/bun/agent-worktrees.ts` does the reading, behind the engine's
`agentWorktreeParents(repository)`. It takes the worktrees from the
repository's latest listing (`listings.recent`, so it runs no `timber ls`
of its own when one is recent), and answers nothing for a repository not
in the list or whose listing failed.

- **Read-only, and only the start.** Nothing in Claude Code's folder is
  written. Each transcript is read in 64 KB pieces up to the first record
  with a `cwd`, and never past 256 KB; a line cut at that limit, or one
  that is not JSON, is passed over. The parent transcript is read only when
  one of its session's subagents names a listed worktree.
- **Read again only when changed.** The first record of each transcript is
  kept with its size and modification time, and read again only when one
  of them changed. A transcript that is gone is forgotten. A missing file
  is not remembered as "no parent", so a subagent that writes its first
  record after its worktree was listed nests at the next listing.
- **Never an error.** A folder or file that cannot be read, a malformed
  line, a transcript with no `cwd`, or a parent transcript that is missing
  names no parent. When two subagent transcripts name the same worktree,
  the newer one wins.

The store reads the parents after every listing of a repository, whole or
one at a time (`refreshAgentParents` in `src/mainview/store/store.ts`); a
read that fails keeps the answer before it, so rows do not jump out of
their list and back. The sidebar nests the rows with
`nestAgentWorktrees` (`src/shared/agent-worktrees.ts`, through
`nestedRowsOf` in `src/mainview/agent-worktree-rows.ts`): a row sits under
another only when its parent is listed in the same repository and is not
itself, and a parent that is itself an agent worktree passes its rows up
to the top-level one, so the list is one level deep. Only the top-level
rows move (`movableWorktrees`).

What this does not cover:

- Other agents: no other agent records which session made a worktree, so
  their worktrees stay at the top level.
- A worktree Timber made from inside a session, with `timber new`: no
  subagent transcript names it, so it stays at the top level.
- A parent in another repository, one not listed, and one that is an
  arena's attempt: the rows stay at the top level, as before.
- A change of Claude Code's format, which is its own and undocumented: rows
  fall back to the top level, with no error.
- A subagent's own session state: subagents run inside the parent's
  session, so an agent worktree has no Timber session of its own unless
  the person opened one there. The toggle line sums up only those.

In `bun run dev:web` the mock engine lists a `docs-site` repository whose
`feat/search-page` worktree made three agent worktrees and whose primary
checkout made one (`sampleAgentsRepository` and
`sampleAgentWorktreeParents` in `src/mainview/engine/mock.ts`).

### Agent status

(A kept session's status is read by the session host too, which answers the
probes of a session while the app is away; see
[kept sessions](#kept-sessions-issue-171).)

Each agent's state shows on the sidebar row, on its chip, and on a collapsed
repository header, from the **Program Status Protocol** (OSC 7501,
[spec](https://www.superlogical.com/rex/docs/build/program-status)). A
program writes it into its own terminal stream once the terminal says it
supports it. Nothing is added to an agent's command. An agent that does not
report gets its state from a status hook, which the person turns on in
Settings, Agents (see [status hooks](#status-hooks)); until then no agent
config file is written.

Which agents report, on Linux x64 (issue 349): Claude Code once the probe is
answered; Codex CLI 0.169.0 without a probe, from its prompt on (`idle`,
with a short `working` and `idle` as it starts, then `working` and `done`
for a turn; nothing before its first screen is passed, and `blocked` was
not seen); Grok Build 1.0.92 once the probe is answered, by default
(its `program_status = "auto"`; issue 355, below). Cursor CLI does not.
OpenCode 1.19.6's source holds none either, so it gets a status hook (issue
353, below). OpenCode 2.4.1 reports itself once the probe is answered (run on
2026-11-25): `idle`, `working`, and `blocked` with `kind=permission`, as
`app=opencode`, and `idle` again when a turn ends, never `done` or `error`.
So the app reads its root record's `idle` after `working` or `blocked` as
`done` (`src/shared/program-status.ts`); a turn stopped with Esc says done
too. It also mirrors each busy or waiting session as a child record, and
writes the root before the child, so a root `working` also takes needs you
off its children: else an approval raised a second Needs you for the child.
By its reporter's code, a root with one busy session copies that session's
title and message, and one with several says how many; a record is written
only when it changed; and quitting writes a root `clear`, which also takes
the done away. GitHub Copilot CLI 1.0.116 reports itself,
without a probe (issue 354, next), so it gets no hook. Qwen Code 0.28.4, Amp
0.0.1795809628-g8ae72c, and Pi 1.7.0 report themselves too (issue 356, next),
so they get no hook.

**GitHub Copilot CLI.** Run with 1.0.116 on Linux x64 (Pop!_OS 24.04) on
2026-11-25, in a sandbox with no network, no sign-in, and a stand-in model
(see [verification](verification.md)). It writes
`ESC ] 7501 ; state=<state>:app=copilot ESC \`, with `:kind=permission` or
`:kind=question` when blocked, wherever its output is a terminal and `TERM`
is not `dumb`; no setting of its own turns that off. Inside tmux it wraps
the report for tmux to pass through, which tmux has to allow. Its changelog
first lists this in 1.0.106 (published to npm on 2026-11-06), which was not
run, so an older one should show only running or exited.

- `idle` at its prompt, `working` once a prompt is sent, `blocked` with
  `permission` at a shell command's approval and with `question` while it
  asks a question, `working` again once answered, `done` at the end of the
  turn, and `error` when the model refused the request. These raise the
  same alerts as Claude Code's. From its source, not seen: the one report
  also counts Copilot's other sessions and background tasks, so a question,
  an error, or an unread end of another session shows too.
- It reports nothing as it quits. A session the app started clears its
  records then, as for any agent. In a shell where the person typed
  `copilot`, its last report stays by the usual rules: `done` and `error`
  stay, and the others go at the shell's next prompt (OSC 133 `A`), if the
  shell sends it.
- Ctrl+C in a turn gives `idle`, and Esc at an approval `working` and then
  `idle`, so a turn that was stopped raises no Done.
- **Folder trust is not needs you.** In a folder it does not know it first
  asks "Do you trust the files in this folder?", and reports `idle`
  meanwhile, where Claude Code and Grok Build report `blocked`. Each new
  worktree is a new folder. Because it never probes, a prompt chop's text
  for a new Copilot session goes by the quiet rule (`isReadyForPrompt`),
  and bracketed paste is already on at that question. The text and Enter,
  typed there by the test script as the app would, trusted the folder,
  since Enter takes "Yes", and the text was lost. The chop itself was not
  run; it would say the prompt was sent. This was so before its row said it
  reports. A review sends no Enter.
- Its sign-in screen was not seen. Its own desktop notifications
  (`terminalNotifications`) are its own setting, and can come beside the
  app's.
- `/usr/bin/copilot` may be VS Code's shim, which is not Copilot CLI but has
  its name, so a row for it says it reports itself.

**Grok Build** (issue 355), run with 1.0.92 on Linux x64 on 2026-11-25,
through the app's own sessions and in the desktop app. It needs no status
hook: one would only repeat what it reports. It reports `blocked` with
`permission` at "Trust this folder?" and when it asks to run a tool or start
a subagent, with `question` and the question when it asks one, and with
`auth` when it asks to sign in (seen with `program_status = "on"`); `working`
with what it does; `done` at the end of a turn, and `idle` once the person
has seen it, which Grok knows from the terminal's focus, so Done holds and
alerts while its worktree is not on screen; `idle` when a turn is stopped
with Ctrl+C; a child record for each subagent; and `clear` when it quits.
With its servers unreachable it stays `working`, retrying, as Cursor does.

- *It asks only in a terminal it does not know.* Grok sends its probe from
  `TERM_PROGRAM=timber-app`, but not when the environment also names another
  terminal or multiplexer, as it does when the app was started from one; it
  then shows only running or exited. Each alone kept 1.0.92 from asking:
  `ALACRITTY_SOCKET`, `CURSOR_TRACE_ID`, `HERDR_ENV`, `STY`,
  `TERMINAL_EMULATOR` (JetBrains), `TERMINATOR_UUID`, `TERM_SESSION_ID`,
  `TMUX`, `VTE_VERSION` (GNOME Terminal and others), `WT_SESSION`, `ZELLIJ`,
  and `ZELLIJ_SESSION_NAME`. `sessionEnvironment` leaves these out of every
  session, with `ALACRITTY_WINDOW_ID`, `TERM_PROGRAM_VERSION`, `TMUX_PANE`,
  and `ZELLIJ_PANE_ID`, which say nothing without them. Claude Code 2.1.332
  asked with each of those tried.
- *Started from VS Code or an editor made from it,*
  `VSCODE_GIT_ASKPASS_MAIN` keeps it from asking too. It is passed on, since
  Git asks for a password through it and the `GIT_ASKPASS` beside it. There,
  and in a multiplexer started inside a session, `program_status = "on"`
  under `[ui.notifications]` in Grok's own `config.toml` is the person's way
  to turn the reports on; checked for VS Code's variable, not in a
  multiplexer. `"off"` turns them off. The app writes neither.

**Qwen Code, Amp, and Pi** (issue 356), run on Linux x64 (Fedora Linux 44)
with Bun 1.4.2 on 2026-11-27, each in a pseudo terminal that answered the
app's probe (see [verification](verification.md)).

- Qwen Code 0.28.4 has no probe. It is `idle` about 1.7 seconds after start,
  `working` and `done` for a turn, and `blocked` with `kind=permission` at a
  shell command's approval, then `working` once answered. It reports as
  `qwen-code`, which the row's `app` `qwen` matches.
- Amp 0.0.1795809628-g8ae72c probes at start, then reports nothing, not even
  `idle`, until its first input. After that it reports `idle`, `working`, and
  `done`. So `silentUntilInput` is set, and a prompt for a new Amp waits for
  its bracketed paste as for an agent that never probed, which is also how a
  first-run or sign-in screen with bracketed paste on gets the prompt.
  `waitsForReport` in src/shared/agent-prompt.ts is that one rule, for
  `isReadyForPrompt` and for when `considerPrompt` looks again. Its
  `blocked` has no kind. By default it asks no approvals; with an ask rule
  for its shell tool, it reports `blocked` with the message "Input needed".
- Pi 1.7.0 answers the probe, then reports `idle` at once, `working` and
  `done` for a turn, and `clear` at exit. It gives `blocked` only for a
  dialog of an extension, since it asks no tool approvals by default (read in
  its source).

**Why this is not reading agent output.** OSC 7501 is a terminal control
sequence the program addresses to the terminal, like a title (OSC 0) or a
bell, not text on screen; xterm.js draws nothing for it. The app reads only
that sequence, OSC 133 `A` (a new shell prompt), and the full reset (RIS).
What the agent prints on screen is still never read, parsed, or answered.

- **Probe.** A program writes `ESC ] 7501 ; ? ESC \`. The main process
  answers on the session's input, only while it runs, with
  `ESC ] 7501 ; ?:states=idle,working,done,blocked,error:kinds=permission,question,auth ESC \`
  (`PROBE_ANSWER` in `src/shared/program-status.ts`): exactly the states and
  kinds the app handles. The spec leaves `clear` out of the list, since
  every terminal that answers accepts it. xterm.js ignores 7501, so nothing
  answers twice.
- **On Windows** (issue 149). Reports arrive as on Linux: ConPTY passes OSC
  7501 output through unchanged. Probes are answered as on Linux too, but
  only because sessions run on the ConPTY that node-pty ships (see
  "Terminals", Windows), not the one in Windows. Two things about Windows'
  own ConPTY (Windows 11 build 26200) stop the answer:
  - It reads the session's input as keys and drops an OSC written to it.
    Since it turns on win32-input-mode (`ESC [ ? 9001 h`) when it starts,
    the app writes the answer as one key press and release per character
    (`asWin32KeyEvents` in `src/shared/win32-input.ts`), and the program
    reads it byte for byte. node-pty's ConPTY reads it that way too.
  - It answers primary device attributes (`CSI c`) itself, at once, and
    does not pass the query on. A program that sends `CSI c` right after the
    probe and takes its reply as "no answer", as the spec suggests, so gets
    that reply before the app's answer. Claude Code 2.1.329 does this, and
    on Windows' own ConPTY it reported nothing. node-pty's ConPTY passes the
    query on, the window answers it after the probe's answer, and Claude
    Code reports as on Linux.
- **Reports.** `ESC ] 7501 ; key=value:key=value` ended by `ESC \` or BEL.
  `state` is required; `kind` counts only with `blocked`, `progress` (0 to
  100) only with `working` or `blocked`; `app`, `id` (a record path such as
  a subagent's), and base64 UTF-8 `title` and `msg` are optional. Malformed
  pairs are skipped, unknown keys ignored, and a repeated key takes its last
  value. Each report replaces its record; `clear` removes a record and its
  children, or every record without an id.
- **Where it is read.** `createStatusScanner` in
  `src/shared/program-status.ts`, a pure state machine fed every part of
  every session's output in `src/bun/terminals.ts`, hidden sessions
  included, before the part is batched. It reads sequences split across
  parts, the 8-bit OSC and ST that xterm.js also reads, and stops an OSC at
  any other escape or at CAN or SUB, as xterm.js does. An OSC of another kind,
  such as a clipboard write, is never kept.
- **Limits and safety.** The spec's limits: 4096 bytes for the whole
  sequence (the 8-bit OSC and ST count as their two UTF-8 bytes), keys of 16
  bytes, `msg` 2048 bytes decoded, `title` 192, `app` 32, `id` 128 bytes in
  segments of 32 and 8 deep, and 256 records per session, the one updated
  longest ago going first. `app` and `id` segments hold only letters, digits,
  and `_ . + -`; base64 is read with or without its padding. A report over a limit is
  dropped whole, and so is one whose `msg` or `title` cannot be decoded or
  holds a control character. Bidirectional overrides and other invisible
  formatting characters are removed. A message is cut to 200 characters for
  showing. Nothing from a report is run, logged, or echoed back. A
  notification body is never read as markup (see "Desktop notifications"
  below). A flood of probes, such as from a file shown
  with `cat`, gets at most one answer every 100 ms.
- **Lifetime.** `working`, `blocked`, and `idle` end when the process exits
  or a new shell prompt starts (OSC 133 `A`); `done` and `error` stay. The
  spec lets a terminal drop `idle`, and dropping it means a program that idled
  and quit leaves no mark on its shell. A full reset clears every record. A program that leaves `working` behind in a
  shell with no OSC 133 prompt marks keeps it until the shell exits, as the
  spec allows.
- **To the window.** The root record goes out as `TerminalSession.status`
  (state, kind, progress, app, title, and decoded message), and the child
  records as `TerminalSession.children`, ordered by path so a record comes
  right before its descendants, each with its `id` and its message already
  cut to 200 characters (`recordsForWindow` in
  `src/shared/session-status.ts`). A change carries every child, so with
  255 children of the longest titles and ids it is about 300 KB, and about
  85 KB with plain short ones; Claude Code sends at most 32. Both go through `onTerminalChanged` in one change, at most
  once per 16 ms output part, so a stream of progress from many children
  does not flood the window. A record is compared with what it was, so a
  report repeating itself is no change and sends nothing. The exit is told
  in the same change as the status it leaves. No `Engine` or `rpc.ts`
  change was needed: the field rides on `TerminalSession`.
- **Tasks (child records).** A child record is a subagent's or a background
  task's, and the protocol does not say which, so the app calls them all
  tasks. Read from the strings of the installed executables: Claude Code
  2.1.330 reports its background tasks this way: one
  flat `id` per task (the task id with other characters made `-`, at most
  32 of them), its description as `title`, an agent task's own state, any
  other background task (a shell, a monitor) as `working`, and `clear` for
  a task that went away. Codex 0.169 reports only the root.
  - *Counted.* A task runs while it is Working or Needs you and its session
    runs (`runningChildren`). The count and the descriptions take in the
    running ones and those that reported an error (`notableChildren`), so a
    task in Error shows on the row as well as in a collapsed header. Done
    and Idle tasks are only listed, and an exited session shows none of its
    tasks.
  - *Lifetime.* As for the root: `working`, `blocked`, and `idle` tasks end
    with the process or a new prompt, `clear` on a path removes it and its
    descendants, and `done` and `error` stay until then. A Done task does
    not fade on a timer; Claude Code clears its own.
  - *Count.* A session with running tasks gets a small count beside its
    mark on its chip (`ChildBadge` in
    `src/mainview/components/ChildTasks.tsx`): the shape and color of the
    most urgent counted task's state, and how many are counted, so a task
    that needs you shows its diamond. On its sidebar row the same count is
    the subagents mark after the agent's outline (issue 559, below). A shell whose program reports only
    tasks gets a mark while any is counted (`hasStatusMark`). The descriptions say it
    in words, such as "Claude Code: Working. 3 tasks: 1 needs you, 2
    working"; the command palette gets the same words and keeps its marks
    without the count.
  - *Row marks (issue 559).* `src/mainview/row-activity-format.ts` works
    out what a sidebar row shows beside an agent's mark, and
    `src/mainview/components/ActivityMarks.tsx` draws it; `AgentMarks` in
    `WorktreeRow.tsx` puts the agent's mark and its marks together, for the
    row and the phone's Workspace rows. The subagents mark counts as the chip
    does (`childBadge`) and names each counted task by `childName`. The
    review mark takes the running tasks (`runningChildren`, so not an Error
    one) whose `childName` has the word "review" or "reviewer", in any case
    (`reviewChildren` in `src/shared/session-status.ts`). A record carries no
    role, so the name is the only sign that works for every agent. The row's
    words name the tasks (`describeSessionStatus` takes them in place of the
    chip's count), and call them subagents; the chip keeps "tasks". Which
    agents report tasks, from above: Claude Code its background tasks, an
    agent task among them, with its description as `title`, so a background
    shell or monitor counts as a subagent too; Grok Build a record for each
    subagent; OpenCode 2 a record for each of its busy or waiting sessions;
    Codex 0.169 only the root, so it never shows these marks. Copilot CLI
    sums its tasks into its one report.
  - *Files changed this turn (issue 559).* The store keeps `turnStarts`:
    for each worktree with an agent session in a turn, the changed files
    (`Worktree.changes`, modified and untracked) when the turn started
    (`src/mainview/turn-edits.ts`). A turn runs while an agent session's own
    status, the root record and not a task, is Working or Needs you, as
    `agentTurnEnded` reads it, so a task that needs the person does not end
    it; it ends at Done, Idle, Error, or when the session ends or closes.
    Only sessions of kind agent count, so an agent typed into a shell, and
    an agent that reports no status, get no editing mark. The store settles
    the starts whenever the sessions or the repositories change, as it does
    the waiting order. A start not known yet, because the worktree was not
    listed or its changes could not be read, is filled in by the first known
    read, so an agent restored at launch before the list was read still
    gets a start. The row's count is the changed files not among the
    start's, shown only while an agent on the worktree is Working. It moves
    when the worktree list is read again: on Git activity the repository
    watcher sees, and on an edit the stamp check sees, which covers the
    selected worktree and every worktree in a turn (`busyWorktrees` in
    `src/mainview/store/state.ts`, sent as `Attention.busy`; see
    [watching for changes](#watching-for-changes)). A turn's start is what
    the list said when the turn started, so an edit made just before it
    and not read yet counts as the turn's.
    The watcher cannot tell whose change it is, so every change in a turn
    counts as the agent's. Limits: a file changed before the turn does not
    count again; a commit in the turn takes its files out; a window
    reloaded mid-turn starts again from what is changed then; and agents on
    one worktree share one start. The only contract change is the optional
    `busy` list on `Attention` (`src/shared/attention.ts`), which `rpc.ts`
    carries as it is; the marks read `TerminalSession` and `Worktree` as
    they were.
  - *Still working.* A root that says Done or Idle while tasks run reads
    "Done, tasks still running" beside the chips and in the descriptions.
    The words beside the chips are a live region, so they hold no count
    and are not spoken again at every change of the tasks.
  - *List.* Beside the shown session's state, a button such as "4 tasks"
    opens a list of its tasks over the terminal (`ChildTasks`): nested
    lists by path, each task under the nearest record above it on its path
    (with none, at the top, named by its whole path), with its state shape,
    title or path, state and progress in words, and message, all as text.
    At most 50 are listed, those that need you or reported an error first
    (with the records they sit under), then how many more. The list takes
    the keyboard when it opens, so a long one scrolls by keys; Escape, the
    button again, or a click elsewhere puts it away. A list rather than a hover on the chip,
    since the chip is a tab and a hover cannot be reached by keyboard.
  - *Header, waiting list, and notifications.* All three use one status
    per session (`alertStatus`): an exited session's exit; else a root
    that needs you; else the first task, by path, that needs you; else a
    root that is done or reported an error; else the first task that
    reported an error; else the root. So a collapsed repository header
    counts a working agent with a task that needs you under "needs you"
    (the summary stays one count per session, with no count of tasks), the
    session joins the waiting list (Ctrl+Shift+J), and a notification says
    so, such as "Claude Code: task Run the tests needs you", under the same
    settings, rate limit, and one notification per session. Tasks never
    make a session Working, so a background server cannot hold back a
    Done, and a task moving to Done never notifies. A second task that
    needs you while the first still does is not told again, whatever its
    path, as for the root; another task taking over after the first stopped
    needing you is. A task already told about is not told again while it
    stays in that state, so a task left in Error, or still waiting, is not
    told each time the root moves away and back.
    A task error after the root said Done is not told, so a stale error
    cannot swallow every later Done.
  - *From a status file (issue 1088).* A program with no terminal of its
    own, such as a wrapper around a headless agent run, reports a task with
    a task line in the session's `TIMBER_APP_STATUS` file (see
    [task lines](#task-lines-issue-1088)). Such a task is counted, listed,
    and marked as one from the stream is.
- **States as shown** (`issueStatusShown` in `src/shared/session-status.ts`).
  The process exit is the source of truth: an exited session is Stopped
  (code 0) or crashed (another code, or a signal, named), whatever its last
  report said. A running one is Working (with its progress), Needs you (with
  approval, question, or sign-in), Done, Idle, or Error, as reported. A
  running agent that never reported, such as one too old for the protocol,
  is shown as running, as before.
- **Where it shows.** Every agent session, and any other running session
  whose program reported a status, gets a mark. On the sidebar row it is a
  thin rounded outline in its state's color, holding the state's shape and
  the session's initial, or as many of its first letters as tell it apart
  on that row; its name and state are the tooltip. Past three marks, the row
  shows the two most urgent, in the chips' order, and "+4" for the
  rest, whose names and states are its tooltip; the row's description for
  assistive technology names every one (`describeRowSessions` in
  `src/mainview/terminal-format.ts`). The marks follow the order of the
  worktree's chips, and a sleeping chip of an agent has one too, drawn
  "not started" (`NotStartedGlyph` in
  `src/mainview/components/StatusGlyph.tsx`, issue 554). The row's lines wrap, so nothing in it
  reaches past the sidebar at its narrowest width. The agents of the
  [agent registry](#the-agent-registry), known by an agent session's
  `program` or executable (`claude`, `codex`, `cursor-agent`,
  `grok`, `opencode`, `copilot`, `qwen`, `amp`, `pi`, with `.exe` cut on
  Windows, and `agent` when it leads to Cursor's file) or by a reported `app`
  (the agent's, or that with a `-` and more after it, such as `claude-code`;
  `agentBrand` in `src/shared/session-status.ts`),
  show their makers' official marks instead of letters (`AgentIcon.tsx`,
  drawing each row's `mark`): Claude's spark in its own orange, and the others (OpenAI's mark, Cursor's cube,
  Antigravity's mark, Grok's mark, OpenCode's mark, GitHub's Copilot mark, Qwen Code's mark,
  Amp's wordmark, Pi's mark) in the text color. On its chip, the same mark in a quiet
  outline takes the place of the agent star, and the same shape, with the decoded
  message in the chip's tooltip and its state in words beside the chips. A
  collapsed repository header sums up its agents' unseen states, such as
  "1 needs you, 2 working", the most urgent first; an expanded one shows
  nothing extra. A Done, Error, or crash the person has seen (see
  `seenStatuses` under [the shell](#the-shell-and-the-saved-layout), also set
  by reading the session on a phone, issue 815) keeps
  its shape in the theme's quietest text color (`seen` on the glyph and the
  row mark, whose outline turns dashed), and its words say "seen".
  Every mark is hidden from assistive technology, and the row's and the
  header's descriptions say it in words.
- **Desktop notifications and sounds.** When a marked session moves to
  Needs you, Done, Error, or crashed, the main process decides whether to
  tell the person (`createStatusAlerts` and `createAlertRunner` in
  `src/shared/status-notices.ts`; the mock engine runs the same runner).
  Nothing is told for the worktree that is selected in a window that shows
  and has the focus, as `attend` last said; while Timber is not ready the
  window names no selected worktree, so then nothing counts as on screen.
  - *Settings.* `statusNotifications` (on by default) is the main switch for
    notifications, `notifyStates` the states that notify (all four by
    default), and `sounds` the sound each state plays: one that comes with
    the app, the system's, a file of the person's own, or none (none for
    every state by default; `src/shared/sound-setting.ts`). A change from
    the window names all four states, so it cannot silence one by leaving
    it out. A settings file from before each state had its own sound, with
    `soundStates` and one `sound`, is carried over as it played: each
    ticked state plays that sound, the chime when it could not be read,
    and the rest none; a sound with no state ticked is not kept. The old
    parts stay in the file until the next save, which does not write them
    again, so the carry-over is one way: an older build then reads no
    sound, and drops `sounds` on its own next save. A saved state whose
    sound cannot be read plays the chime.
  - *One per session.* A session's new notification takes the place of its
    earlier one. It is withdrawn once it no longer holds: the session moved
    to a state that is not told about, closed, or its worktree came on
    screen, or Settings stopped notifying for its state.
  - *Rate limit.* At most one alert per session and state every 10 seconds,
    as the spec asks, so Needs you right after Done is still told. One
    inside the interval waits, and goes out when the interval ends if the
    session is still in that state, its worktree is still not on screen, and
    Settings still ask for it. It says what the session says then.
  - *Sounds.* A sound plays with its notification, or alone at the moment
    the notification would have shown when only the sound is chosen for that
    state, so it follows the same on-screen and rate-limit rules. The main
    process plays it, never the window, so it plays while the window is
    hidden (`carryAlert` in `src/bun/alert-actions.ts` plays the sound chosen
    for the state, through `src/bun/sounds.ts`): `pw-play`, `paplay`, or `aplay` (WAV only)
    on Linux, `afplay` on macOS, and PowerShell's `SoundPlayer` (WAV only,
    the path in an environment variable) on Windows, each as an executable
    plus arguments. A Linux player that fails at once, such as `pw-play`
    where the sound server is PulseAudio, gives way to the next one found.
    One sound plays at a time, whatever state asked for it: one asked for
    while another plays is lost, not held, so a Needs you sound can be lost
    behind another session's Done sound, and Settings' Play on a second row
    while the first plays says another sound is still playing. A sound still playing after 4 seconds is stopped, so a long
    file cannot hold back the next. Of the
    sounds that come with the app (`BUNDLED_SOUNDS`), the ones made from
    notes come first (`TONE_SOUNDS`): tones the app makes itself
    (`src/shared/tones.ts`), each note able to slide in pitch and to carry
    partials above it, written to the cache folder the first time they
    play, and again when the file went missing. The recordings come after
    them (`FILE_SOUNDS`): WAV files kept in the repository's `sounds/`
    folder, each named for what it sounds like (`BUNDLED_SOUND_FILES` in
    `src/bun/sounds.ts` maps each id to its file; the id is what settings
    keep, and the folder is never listed). The build copies the folder into
    the app as `sounds`, beside the main process's `bun` folder, where
    `bundledSoundsFolder` looks, and a recording plays by its full path
    there; nothing is written to the cache for it. A recording that is not
    there, that no player found reads, or that every player fails on at
    once, such as a damaged file, plays the chime instead, for an alert and
    for Play alike; when the chime then plays, the outcome is the chime's.
    Only a player that fails within 1.5 seconds counts as failing, so where
    a player is slow to start, such as PowerShell on Windows, a damaged
    recording may not be followed by the chime. A file that is not WAV at
    all can still be "played": `aplay` plays it as raw audio.
    Each is 16-bit mono PCM WAV, since `aplay` and
    PowerShell's `SoundPlayer` play only WAV, at most 3 seconds and 300 KB,
    trimmed of silence, with its loudest sample at the tones' `TONE_PEAK`,
    and soft-limited where needed to sound about as loud as the chime.
    `tests/sounds.test.ts` checks every file in the folder against these
    limits, and that the folder holds exactly the files the app names.
    Where each came from and its license are in `licenses/sounds.txt`,
    which the build copies into the app with the other licenses. The system's is the
    freedesktop theme's `message-new-instant.oga` on Linux; when no player
    found reads it, such as with only `aplay`, the first tone plays. A file of the person's own comes
    from `chooseSoundFile`, the system's file dialog in the main process; a
    path is kept only when it is absolute, short enough, free of control
    characters, and ends in `.wav`, `.ogg`, `.oga`, `.flac`, `.mp3`, `.aiff`,
    or `.aif`, and it must be a regular file when it plays. When it is gone,
    an alert plays the first tone instead; Settings' Play (`playSound`) says
    it is missing. The path is never logged.
  - *Linux.* The main process talks to `org.freedesktop.Notifications` on
    the session bus itself, with its own small D-Bus client over the bus's
    Unix socket (`src/bun/dbus.ts`, `src/bun/notification-server.ts`).
    `Notify` carries `replaces_id` for a session's earlier one, a `default`
    action when the server lists `actions`, the hints `urgency` (normal),
    `desktop-entry` (`Timber`), and `suppress-sound` when the app plays its
    own sound. `CloseNotification` withdraws one. Only signals from the
    bus name that owns the service count: `ActionInvoked` with `default`
    brings the window forward and sends `showSession`, and the store selects
    the worktree, shows the Workspace tab and the session's chip, and asks
    for its terminal to take the keyboard (`revealSession`, through
    `src/mainview/terminal-focus.ts`), and scrolls the sidebar to the
    worktree's row (`src/mainview/sidebar-reveal.ts`); an open dialog stays
    open over it, and the terminal takes the keyboard once it closes.
    `NotificationClosed` forgets the id. The operations for one session run
    in order, since the server answers an id only later. A lost bus is
    connected again on the next notification, and a server replaced by
    another (`NameOwnerChanged`) has the ids it never gave forgotten; the
    notifications from before stay on screen and can no longer be replaced,
    withdrawn, or clicked. A `Notify` that gets no answer in 5 seconds is
    not shown another way, since the server may still show it. On quitting
    the app writes `CloseNotification` for each one it showed, before it
    waits for anything. The bus address is `DBUS_SESSION_BUS_ADDRESS`, or
    `bus` in `XDG_RUNTIME_DIR`. Without a bus, `notify-send` by argv shows
    it, without a click, and the bus is tried again a minute later.
  - *Markup.* The body is escaped (`&`, `<`, `>`) unless the server's
    `GetCapabilities` answered without `body-markup`; a server that did not
    answer is taken to read markup, so a wrong guess shows `&lt;` as
    written, never markup. `notify-send` always gets it escaped. The title
    is never markup by the spec.
  - *Wayland.* The server sends `ActivationToken` before `ActionInvoked`,
    and the app keeps it with the click. It is not handed on: Electrobun
    2.0.6 starts GTK with `GDK_BACKEND=x11`, so the window is an X11 one
    under XWayland, and GDK's Wayland token call does not apply to it. The
    window comes forward through Electrobun's `activate`. On COSMIC it did,
    behind another window, without the token (see "What has been
    verified"); other compositors have not been tried.
  - *Windows.* Electrobun 2.0.8 shows a notification as a tray balloon it
    cannot click through, replace, or withdraw, so the app shows WinRT
    toasts itself (`src/bun/windows-toasts.ts`). The main process keeps one
    Windows PowerShell 5.1 running a fixed script, given as
    `-EncodedCommand`, with the app's identifier, name, and icon in
    environment variables. The script registers the identifier for the
    current user under `HKCU\Software\Classes\AppUserModelId`, which lets an
    app with no Start menu shortcut show toasts under its own name and the
    icon the build ships (`Resources\app.ico`). Windows PowerShell cannot
    subscribe to WinRT events, so the script compiles a small C# class that
    adds the `Activated` and `Dismissed` handlers by reflection. The two
    talk in lines over the script's input and output: the app sends `show
    <tag> <silent> <title> <body>` (the texts base64 of UTF-8),
    `withdraw <tag>`, and `stop`, and the script prints `ready`,
    `activated <tag>`, and `dismissed <tag> <reason>`. It acts as the
    notification server for `createDesktopNotices`, so the rules above
    hold: a tag is the app's own number, a session's new toast keeps its
    tag and takes the place of the one before, `withdraw` hides it and
    removes it from the notification center, and a click brings the window
    forward and sends `showSession`. A toast that timed out into the
    notification center can still be clicked; one the person closed is
    forgotten. The texts go into the toast as XML text nodes, so nothing is
    read as markup, and `audio silent` keeps Windows quiet when the app
    plays its own sound. On quitting, `stop` takes every toast of the app
    away; so does the end of the script's input, should the app die. When
    PowerShell is not found, the script ends before `ready` (such as where
    `Add-Type` is not allowed), or it takes over 20 seconds to start,
    Electrobun's balloon shows the notification instead, and the app logs
    why once a minute at most. Programs are found on `PATH`, or `Path`,
    which is how the variable is named in the process Electrobun starts.
    The registry entry stays after an uninstall.
  - *macOS.* Electrobun's `Utils.showNotification` shows it with the text
    as it is (`electrobunNotice` in `src/bun/desktop-notices.ts`). Its id is
    a hash of the session's, so a session's new notification takes the place
    of the one before. The session goes with it as data and comes back with
    a click (`Utils.onNotificationClick`, `clickedSession`), which brings
    the window forward and sends `showSession`. It is silent when the app
    plays its own sound, and otherwise macOS plays its sound. The limit:
    Electrobun 2.0.8 cannot withdraw one, so a notification that no longer
    holds, or is left after quitting, stays until the person clears it. A
    click on one after the app quit is not promised to show its session.
    macOS lets a process show notifications only when the identifier in its
    code signature is its bundle's. The main process is the bundled `bun`,
    signed under another, so the build signs it again, ad hoc, under the
    app's identifier (`scripts/sign-main-process.ts`, Electrobun's
    `postBuild` hook). Without that macOS refuses every notification and
    asks the person nothing; Electrobun only logs it.
  - *Agents on Windows.* Windows' ConPTY drops an OSC sequence written to a
    program's input, so the answer to the OSC 7501 probe never arrives,
    and an agent that waits for it, such as Claude Code, reports nothing:
    no marks, notifications, or sounds for it. A program that reports
    without asking, such as a shell printing a report, works (issue 149).
  - *Not told again.* A session that stays in a state, such as Needs you
    for a second approval with a new message, gets no new notification, and
    the one on screen keeps its first message.
- **Hooks.** An agent that does not send OSC 7501 reports through a
  status hook once the person turns it on (see
  [status hooks](#status-hooks)). A hook carries the agent and the event
  only, never the prompt or the agent's reply, and its report raises the
  same notifications and sounds as one from the stream.

In `bun run dev:web`, `timberMock.agentStatus(id, "state=blocked:kind=permission:msg=YXBwcm92ZQ==")`
acts out a report from the program in a session (`"?"` for the probe), read
by the same scanner as in the main process. `timberMock.notices()` lists the
desktop notifications the main process would have on screen,
`timberMock.alertSounds()` the sounds played, each with its session, and
`timberMock.clickNotice(id)` acts out a click on one. Typing `subagents` in
a session acts out four tasks, one of them with a task that needs you under
it (Claude Code's own ids are flat; the nested one shows the tree), and
`subagents clear` clears every record.

### Status hooks

(With kept sessions, the host forwards hook lines and task lines while the app is attached;
see [kept sessions](#kept-sessions-issue-171).)

For an agent that does not report through OSC 7501, the app can add entries
to the agent's own settings file that report its events, or a plugin file of
its own that does (issues 350 and 353, as decided in
[docs/decision-agent-status-hooks.md](decision-agent-status-hooks.md)).
Off for every agent until the person turns it on.

- **Which agents.** Those whose registry row has `status.source` `hook`:
  Cursor CLI, checked with 2026.11.22-e9042b2 on Linux x64 (Pop!_OS 24.04)
  on 2026-11-22. Its entries go in `~/.cursor/hooks.json`: Cursor CLI reads
  its user hooks there whatever `CURSOR_CONFIG_DIR` names, so a row's
  config folder does not move the hook, and one hook serves every Cursor
  CLI row. `sessionStart` gives idle, `beforeSubmitPrompt` working, and
  `stop` done. Cursor CLI has no needs you (checked in issue 352, with the
  same version and date, for shell commands and questions; edit and MCP
  approval not tried): `preToolUse` and `beforeShellExecution` run for
  every shell command before Cursor decides whether to ask, an allowlisted
  one included, so neither means it waits; no event ran while it waited
  for a shell command's approval or for the answer to a question it asked,
  and its bundle lists no event for waiting. A turn stopped with Esc or
  Ctrl+C runs `stop` twice, so it shows done, as a finished turn does; a
  turn that cannot reach Cursor's servers keeps reconnecting and runs no
  `stop`, so it stays working; a turn that fails in another way was not
  tried. Its hooks run with no terminal; one that prints nothing, leaves
  its input unread, or names a missing command lets the turn go on.
  Codex, Grok Build, GitHub Copilot CLI, Qwen Code, Amp, and Pi
  report themselves and get no hook (Grok Build's is under [agent status](#agent-status)).
- **OpenCode** (issue 353). Built from the source of OpenCode 1.19.6
  (github.com/anomalyco/opencode, tag `v1.19.6`, released 2026-11-17) on
  2026-11-22, and run with 1.19.6 on 2026-11-25 (see
  [verification](verification.md)): a turn wrote `busy`,
  `permission.asked`, `answered`, and `idle`; no question was asked. Its Off
  line and Turn on note say "Only OpenCode 1 needs the plugin, and without it
  those sessions show only running or exited. OpenCode 2 reports its status
  itself and does not load it." (the hook's `caveat`). What the source says:
  - OpenCode loads every `.js` and `.ts` file in `plugin/` and `plugins/`
    of each config folder (`config/plugin.ts`), among them its global one,
    `opencode` in `XDG_CONFIG_HOME` (by `xdg-basedir`, so `~/.config`
    when it is not set). `OPENCODE_CONFIG_DIR` adds a folder and moves
    nothing, so the hook is one per agent, as Cursor's is. The app writes
    `~/.config/opencode/plugins/timber-app-status.js`, or the same under
    `XDG_CONFIG_HOME` when the app's own environment has it as a full path.
    `xdg-basedir` takes any value that is not empty; a relative one is not
    followed here. OpenCode reads `XDG_CONFIG_HOME` from the session's
    environment, so one set or unset only in a shell's startup file, and
    not in the app's own, puts the plugin where OpenCode does not look,
    while Settings says On.
  - The plugin runs in the process that runs OpenCode's server: in the
    session for `opencode` itself, but not for `opencode attach` to a
    server started elsewhere, and `--pure` loads no plugins. Either reports
    nothing.
  - A plugin of OpenCode 1 is a module whose every export is a plugin
    function (`plugin/index.ts`); its `event` hook is called with each
    event and nothing catches what it throws.
  - Events: `session.status` with `busy`, `retry`, or `idle` for each
    session, a task's subsessions included; `permission.asked` and
    `permission.replied`; `question.asked`, `question.replied`, and
    `question.rejected` (`packages/schema`).
  - OpenCode 2 does not load the plugin: 2.4.1 logs "Plugin must export a
    default definition with an id and an effect or setup function" and runs
    on. The plugin is for OpenCode 1 only; OpenCode 2 reports itself.
- **The OpenCode plugin** (`OPENCODE_STATUS_PLUGIN` in
  `src/shared/status-hooks.ts`). A file of the app's own, written whole and
  deleted whole, known by its first line (`OPENCODE_PLUGIN_MARKER`). It
  runs no script: it appends `agent=opencode:event=<event>` to the file in
  `TIMBER_APP_STATUS` itself, opened to append and never made, so it does
  nothing outside the app's sessions or after a session's file is gone. It
  sends `busy` (working) when the first session goes busy and `idle` (done)
  when the last goes idle, so a task's subsessions do not end the turn;
  `permission.asked` and `question.asked` (needs you); and `answered`
  (working) once every question waiting is answered or rejected, or its
  session ended while it waited, which OpenCode answers with no event. A
  session deleted counts as idle. It keeps what it knows for the whole
  process, as OpenCode may start a plugin once for each folder it serves,
  and forgets it, reporting nothing, when OpenCode disposes of the plugin,
  which may not deliver a stopped turn's last idle. A process serving two
  folders shares that state, so disposing of one forgets the other's
  turn, which then shows working until the next. It prints nothing and never
  throws. A turn stopped with Esc goes idle, and says done. No event comes
  when OpenCode starts, so a session shows running until its first prompt,
  not idle as Cursor's does. Its line says "On, in <file>. Reports working,
  needs you, and done."
- **The script.** `status-hook` in the app's settings folder
  (`~/.config/timber-app/status-hook` on Linux), written on Turn on with
  mode 0755 (`STATUS_HOOK_SCRIPT` in `src/shared/status-hooks.ts`). It does
  nothing unless `TIMBER_APP_STATUS` is set, appends
  `agent=<id>:event=<event>` to that file, prints nothing, and exits 0. Every
  install of the app that shares the settings folder shares the script and
  the hook. Uninstalling the app leaves the entries in the agent's file:
  take them out first with Remove in Settings, Agents. Forgetting the
  settings on uninstall removes the script; the entries left then name a
  missing command, which Cursor CLI takes as a hook that failed.
- **Platforms.** Built and checked on Linux only. On Windows no status line
  shows for a hooked agent and nothing is written, since the script is `sh`
  and the agents' files there are not confirmed. macOS is not tried.
  OpenCode's plugin was also run in OpenCode 1.19.6.
- **The entries.** One per event, added after the entries already there.
  Cursor CLI: `{ "command": "'<script>' cursor <event>", "timeout": 5 }`.
  The app's entries are known by a command that starts with the script's
  quoted path and a space, and nothing else records what it installed.
  OpenCode's plugin is a file, not entries (below).
- **What a file reads as** (`planCursorHooks`): Off (none of the app's
  entries), On (each exactly as written), Changed (an entry not as written,
  one missing, one in another event, or a script that is not the app's), or
  Broken (not JSON, not an object, `version` not 1, `hooks` or an event not
  the shape the agent reads, unreadable, or the script missing). A
  `hooks` left empty goes with the app's entries. Changed and
  Broken are shown, never rewritten; Remove takes the app's entries out of a
  Changed file, and out of a Broken one whose entries are there (as when
  only the script is missing). A file holding a number past what
  JavaScript holds exactly, or a `__proto__` key, is never written, as one
  with comments is not. OpenCode's plugin (`planPlugin`) reads as Off (no
  file), On (the plugin as written), Changed (the marker, then other text,
  as another build of the app writes, or an edit), or Broken (a file of
  that name without the marker, never written, deleted, or shown; the line
  names the file).
  Remove deletes a Changed plugin, as shown, and Remove then Turn on brings
  it up to date.
- **Writing** (`src/bun/status-hook-files.ts`). Only for an agent a saved
  row runs, only its file the registry names, and only the app's entries:
  every other key and value parses the same after; spacing and key order
  may change. A file that is a link, sits in a folder that is a link (as
  stow makes), cannot be written (or its folder cannot), or holds comments
  is never written: its entries
  are shown to add or take out by hand, and Turn on then only puts the
  script in place. The window sends back a hash of the file as it was shown;
  the file is read again just before the write, and a change since stops
  it. Written to a temporary file beside it with the same mode, then renamed
  over it, with no backup copy, since the file can hold secrets. A file left
  with nothing in it after Remove is deleted. Nothing of the file but the
  app's entries goes to the window. Remove deletes OpenCode's plugin file
  and leaves its folder, even one the app made: nothing records who made
  it, and another tool's plugins may be there. Turn on writes no script for
  it. For a file outside the home folder (`XDG_CONFIG_HOME` elsewhere), the
  folders below `XDG_CONFIG_HOME` are checked for links instead.
- **Reading** (`Engine.statusHooks`). When Settings, Agents opens, after a
  save of the agents, and when a session of a hooked agent starts; never in
  the background. Nothing is written. The retired Gemini CLI entries are
  read apart, by `Engine.retiredStatusHook` (below).
- **Sessions** (`src/bun/status-files.ts`, `src/bun/terminals.ts`). One
  private folder per run (mode 0700, in `XDG_RUNTIME_DIR` or the temporary
  folder), beside the handoff folder. Each session gets a file there named by
  its id, made empty before its program starts and deleted when the session
  ends or closes, and its path as `TIMBER_APP_STATUS`; one in the app's own
  environment is never passed on. A shell that takes over from an ended
  agent keeps the file. The folder is watched, and looked at once more
  250 ms after the last change the watch saw, since Bun's watch can drop a
  change that lands while the one before it is read (seen in tests with
  OpenCode's plugin, which appends several lines in a row). It is looked at
  every 2 seconds only when the watch could not be set up or stopped with
  an error (#605). A file is read from where it stopped, a whole line at a
  time: a hook's line over 128 bytes, a [task line](#task-lines-issue-1088)
  over 256, or any line over 256 is dropped whole, a file past 64 KiB or one
  that shrank is read no further, and a file the app does not know, or
  anything not a regular file, is deleted unread.
- **A hook's line** (one with an `agent` key; any other is read as a
  [task line](#task-lines-issue-1088)) becomes a report of the session's root record, with the state
  the registry gives the event and the agent's `app` (`statusFromLine`),
  and is dropped when the session ended, runs another agent of the
  registry (Grok Build may run Cursor's hooks), or reported through its own
  stream since it started or since the last new prompt or full reset.
  Records from a hook end as those from the stream do.
- **The retired Gemini CLI hook (issue 1061).** Gemini CLI is deprecated, so
  the registry has no row for it and the app no longer writes its hook: no
  `gemini-settings` format, no `planGeminiSettings`. Earlier versions added
  entries to `~/.gemini/settings.json`, and a one-time cleanup offers to
  take them out. Leftover entries are harmless meanwhile: they end
  `2>/dev/null || true`, the script only appends a line, and a `gemini` line
  maps to no state.
  - *Finding them.* `StatusHookFiles.retired()` (`src/bun/status-hook-files.ts`)
    reads the file whatever the saved rows run, as the entries do not depend
    on a row. The pure `planRetiredGeminiHook` (`src/shared/status-hooks.ts`)
    reads the text: the app's entries are those whose command starts with the
    quoted path of the app's status-hook script, a space, and `gemini `, so
    an entry of the app's for another agent in that file is never taken for
    one. A build with another script path leaves its own entries unfound.
    The answer is a `RetiredHookView` (the file, the entries, and, when the
    app cannot write it, why), or null when there are none. Not on Windows.
    Antigravity CLI's files under `~/.gemini/antigravity-cli` are never read
    or changed.
  - *The requests.* `Engine.retiredStatusHook()` answers that view, or null.
    `Engine.removeRetiredStatusHook({ token })` takes the entries out
    (`StatusHookFiles.removeRetired()`) and answers a `RetiredHookResult`: the
    outcome, a message, and the entries left, or null. The mock engine
    answers both.
  - *Removing.* Only the app's definitions go; a definition that also holds
    another command keeps that command, and a `hooks` left empty goes. The
    safety is that of the other status hook writes: the token is the hash of
    the bytes the window showed, checked against the file read again; a file
    that is a link, sits under a linked folder, holds comments, or holds a
    value it could not write back (a number past what JavaScript holds
    exactly, or a `__proto__` key) is never written, and its entries are
    shown to take out by hand; the write is to a temporary file beside it,
    renamed over it, with the mode kept; a file left with nothing in it is
    deleted. The status-hook script stays, since Cursor's hook runs it.
  - *The banner.* At start the store asks `retiredStatusHook()`
    (`loadRetiredHook`), and a removal sets what is left. While it holds entries, `RetiredHookBanner`
    shows across the top of the window, beside the update banners, with
    Remove… and Later (words in `src/mainview/retired-hook-format.ts`; see
    docs/design.md, "App updates" and the entry that follows). Remove…
    opens a dialog that shows the file and exactly the entries that go
    before anything is written. Later hides the banner for this run only.
    Nothing is stored, so the banner comes back at the next start until the
    entries are gone, which is what makes the cleanup once.
  - *Kept sessions.* Kept sessions adopted after an upgrade drop agent ids
    the registry no longer has (`withKnownAgents` in `src/bun/kept-agents.ts`),
    so a Gemini CLI session kept through the upgrade runs on with no agent
    and no mark. A saved row or session whose command is `gemini` is a
    custom command, with letters for its mark, and a saved row's `agent:
    "gemini"` is dropped on read.

#### Task lines (issue 1088)

A program that cannot write OSC 7501 into its session (its output is
captured, or it runs with no controlling terminal, as a headless agent run
inside an agent's shell tool does) reports a task through the session's
status file instead: one line appended to the file named in
`TIMBER_APP_STATUS`, the file status hooks write to
(`src/shared/task-lines.ts`).

- **The line.** The pairs of an OSC 7501 report, read by the same rules
  (`parseStatusReport`), with `id` required: `id=advisor-review:state=working`.
  `state` is `idle`, `working`, `done`, `blocked`, `error`, or `clear`;
  `kind`, `progress`, and `app` are optional. A malformed pair is skipped
  and a repeated key takes its last value, as in a report. A line with an
  `agent` key is a status hook's line only, with its rules unchanged.
- **Reports only state.** `title` and `msg` are dropped, so a task line
  carries the path its wrapper's author chose and never text an agent or
  the person typed (principle 6 of
  [the status hooks decision](decision-agent-status-hooks.md)). A `title`
  or `msg` that breaks the report rules still drops the line, and so does
  a long one that takes the line past its 256 bytes. The list
  names the task by its path, and a path with the word `review` or
  `reviewer` in it gives the Reviewing mark (`reviewChildren`).
- **Limits.** A task line is at most 256 bytes (`TASK_LINE_LIMIT`), with
  the path limits of a report. The file's 64 KiB (`STATUS_FILE_LIMIT`) is
  shared with hook lines; past it the file is read no further until the
  session ends. A line that breaks a rule is dropped whole, and its text is
  never logged.
- **Where it lands.** Only on a task, never on the root record. It is taken
  whatever program the session runs and whether or not that program reports
  natively, and it never counts as the program reporting natively, so a
  hook's line after it still lands. Once a session holds half the most
  records (128 of 256, `TASK_RECORDS_LIMIT`), a task line for a new path is
  dropped, so a flood of them never pushes out a record, and the program's
  own reports keep the other half before the one updated longest ago, which
  may be the root, goes; a known path still updates and `clear` makes room.
  `applyTaskLine` does this for the app (`hookLine` in
  `src/bun/terminals.ts`) and the session host (`createSessionTracker` in
  `src/bun/session-host-alerts.ts`) alike.
- **Lifetime.** As for any task: `working`, `blocked`, and `idle` end with
  the process or a new prompt, `done` and `error` stay, and `clear` removes
  the task and its descendants. In an agent session there is no prompt
  until the agent quits, so a wrapper that is killed leaves its task
  Working: write `done` or `clear` from a `trap`. What ends every record
  ends task lines' tasks too: a root `clear` (OpenCode writes one as it
  quits), a full reset, and, for `working`, `blocked`, and `idle`, a new
  prompt.
- **Kept sessions.** The host passes a task line on to the attached app as
  it was written, in a `task` message (protocol version 3), and the app
  reads it again by the same rules. A host of version 2, left running from
  before, drops task lines, so its sessions show none until it holds no
  session.
- **A wrapper.** Inert outside the app, and quiet whatever happens, as the
  `status-hook` script is:

  ```sh
  #!/bin/sh
  report() {
  	if [ -n "${TIMBER_APP_STATUS:-}" ]; then
  		{ printf '%s\n' "$1" >> "$TIMBER_APP_STATUS"; } 2>/dev/null || true
  	fi
  }
  report 'id=advisor-review:state=working'
  trap "report 'id=advisor-review:state=clear'" EXIT
  trap 'exit 130' HUP INT TERM
  agy -p "$@"
  status=$?
  if [ "$status" -eq 0 ]; then report 'id=advisor-review:state=done'; else report 'id=advisor-review:state=error'; fi
  trap - EXIT
  exit "$status"
  ```

  It runs the agent unmodified, under the person's own sign-in, and reads
  none of its files. Whether an agent's sandbox lets its shell tool write to
  the status folder is not checked.

### Timber in sessions and the agent skill (issue 687)

Agents in sessions made worktrees with Git, which the app never sees, and
could find another `timber` on PATH than the one the app runs.

- **Search path.** `sessionEnvironment` (`src/bun/terminals.ts`) takes a
  `SessionTimber` from `sessionTimberOf(timber.current())`, read once per
  session open; the locator keeps its answer, so Timber is not asked again.
  A ready Timber is named in `TIMBER_CLI`, where Timber's agent skill looks
  before PATH. Only the bundled Timber's folder goes first on the search
  path: it holds nothing else, while the folder of a Timber chosen in
  Settings or found on PATH may hold other programs whose order is the
  person's. The variable already there is changed (`PATH`, else `Path` on
  Windows, `searchPathKey`), with `;` on Windows and `:` elsewhere, and an
  empty search path gets no separator, which would mean the current folder.
  The person's folders follow in their order. A `TIMBER_CLI` inherited from
  another run of the app is dropped, as the handoff variables are. Only
  sessions get this; the app's own environment is unchanged. A shell
  startup file that prepends folders can still put another `timber` first;
  `TIMBER_CLI` is the skill's backstop. `timber skills` runs with the app's
  own environment, and again for each Claude Code row's Config folder (see
  **Config folders** below).
- **How agents review (issue 775).** `sessionEnvironment` also tells every
  new session how its agents review, from the `agentReviews` preference
  (`src/shared/agent-review-setting.ts`), read once per session open beside
  the naming (`agentReviews` in `TerminalDependencies`):
  `TIMBER_AGENT_REVIEWS=on` (the default) or `off`, from "Agents write
  reviews as Timber reviews", and `TIMBER_REVIEW_PUBLISH=auto` or `ask` (the
  default), from "Publish agent reviews without asking". While agent reviews
  are off the session always gets `ask`, though the saved publish choice is
  kept for when they are turned on again. Timber's review guide
  (`timber skills get review`, Coding-M8s/timber#311) reads both: `on`
  writes every branch or pull request review as a Timber review, `auto`
  publishes it without asking. Values inherited from another run of the app
  are dropped first, as `TIMBER_CLI` is, so a session gets each once. A
  preference that cannot be read whole, or cannot be read at all, gives the
  defaults, which never publish without asking. A running session keeps the
  values it started with, and so does the shell that takes over from its
  agent; a change applies to sessions opened after it, including one
  restored after a restart or woken from sleep. A session started in the
  session host is told the same, and one the app takes over from the host
  keeps what it started with. A multiplexer session that
  attaches to a server already running keeps that server's environment
  until the server ends, which Settings says. The mock engine tells
  its pretend sessions the same, and its pretend shell prints them with
  `printenv`.
- **Agent skill.** `src/bun/agent-skill.ts` runs the ready Timber in the
  home folder as executable plus arguments: `skills status --global --json`
  to read, `skills install --global` (Install and Update) or `skills remove
  --global`, never `--force`, and reads the status again after any change,
  whatever its outcome. Timber writes, checks, and removes the files; the
  app only shows its answer (`readAgentSkillStatus` in
  `src/shared/agent-skill.ts` refuses anything outside `schemaVersion` 1).
  A Timber that is not ready, or one that answers `unknown command
  'skills'` (0.3.0 prints it with `Error:`), is `unsupported`, and Settings
  hides the group. `Engine.agentSkill` and `Engine.changeAgentSkill` carry
  it; the store keeps `agentSkill` and drops an older answer than the one
  shown. The mock (`src/mainview/engine/mock-agent-skill.ts`) acts out
  status, install, and remove as Timber 0.5.0 does, edited stubs included.
- **Config folders (issue 776).** Timber puts Claude Code's stub in
  `$CLAUDE_CONFIG_DIR/skills`, so a row whose sessions use another folder
  (such as `~/.claude-personal`) needs a run of its own. `claudeSkillFolders`
  (`src/shared/agent-skill.ts`, pure) takes the saved rows whose agent is
  Claude Code, picked or known by the executable, through a leading `env`
  too, and collects their folders: the command's own `env
  CLAUDE_CONFIG_DIR=<full path>` when it sets one, since that wins when the
  agent runs, else the Config folder with `~/` expanded. Trailing
  separators are dropped; a folder already listed, or the one the app's own
  environment gives (`claudeConfigFolder`), is left out, so rows sharing a
  folder make one run, and no folder at all leaves one run with the app's
  environment, as before. The service runs `timber skills` with the app's
  environment first, then once per folder with `CLAUDE_CONFIG_DIR` set to
  it, one after another, since each run touches the shared folder too. The
  folders come from the saved preferences in the main process only; the
  window never passes a path. The status merges the runs' targets by path,
  so the shared folder's line is shown once, and marks each folder run's
  own targets with `configFolder`. Every folder that runs is in
  `configFolders`, even one whose run adds no target, so every command run
  is shown. Install and Remove run the folders of the last reading, whose
  commands the window shows, never rows saved since; the reading after
  takes the rows as saved now. One run that
  cannot be read fails the whole reading, with that run's command, prefix
  included. Install and Remove go on after a failed run, so a Remove that
  leaves an edited shared stub still takes out each folder's own, and the
  first failure is shown. A folder run's lines about the first run's
  targets (`Up to date` for the shared stub just written) are left out.
  Each button shows one line per run, `CLAUDE_CONFIG_DIR=<folder> timber
  skills ...` for a folder (`agentSkillCommand`). Settings, Agents reads the
  skill again whenever the saved rows change, by their contents. The
  window allows the reading 2 minutes and a change 4, as each run may take
  30 seconds. Codex and Grok read the
  shared `~/.agents/skills` folder whatever `CODEX_HOME` or `GROK_HOME`
  says, so only Claude Code's folder varies. The mock gives each Claude Code
  row's folder a target of its own, from the mock's saved preferences.
- **Pin.** `timber-pin.json` names Timber 0.5.0, the first release with
  `skills`. The required version stays 0.3.0: a Timber without `skills`
  only hides the group.

## Phone bridge

A phone on the same Wi-Fi can see and, in later issues, drive the workspace
through a web page the desktop serves. Issue 449 added the bridge and page,
and issue 451 added pairing, keys, and an encrypted channel. The decisions
and what encryption does not cover are in [docs/phone.md](phone.md).

- **Turning it on.** Settings, Phone's "Let phones connect" saves `enabled`
  in `phone.json` and starts or stops the bridge at once. Timber starts the
  bridge at launch when it is on. `TIMBER_PHONE_BRIDGE` does nothing now;
  `TIMBER_PHONE_HOST` still picks the address. The window reads the state
  through `phoneBridgeStatus` and `setPhoneBridge`.
- **`src/bun/phone-bridge.ts`.** `startPhoneBridge` starts one `Bun.serve`
  on one address (`phoneHost`: `TIMBER_PHONE_HOST` when it is exactly one
  of this computer's addresses, or the first IPv4 address of an interface
  that is neither internal nor virtual, so never every address) and port
  7420. It serves the files of the built page, from a map made at start, so
  nothing outside the page folder is ever served, every response with
  `X-Content-Type-Options: nosniff`, and `index.html` with
  `Cache-Control: no-store`. The WebSocket is at `/ws` beside it. It takes
  its handlers, and the pairing store, as options, and imports nothing of
  Electrobun, so the tests run it on a real socket on their own. It logs
  `Phone bridge on at host:port.`, for the https listener `Phone bridge on
  over https at host:port.`, and each refusal of a phone it knows, at most
  once in five minutes: never a link, token, or key. `GET
  /offer` answers the public part of the offer on offer (key, device id,
  name) for a typed short code, and `.webmanifest` is served as
  `application/manifest+json`.
- **HTTPS through Tailscale (`src/bun/tailscale.ts`, `src/bun/phone-secure.ts`,
  issue 459).** `bridge.secure({ host, name, cert, key })` starts a second
  listener, with TLS, on the Tailscale IPv4, sharing the pages, sockets,
  and state of the http one; `secure(null)` stops it. After the http
  listener is up, `startSecureKeeper` asks `tailscale status --json` (3
  seconds), and when the tailnet offers certificates for this machine's
  name, runs `tailscale cert` (up to 2 minutes) into `phone-tls/` beside
  phone.json (folder 0700, files 0600), starts the listener, and pushes
  `phoneStatusChanged`. It runs again every 24 hours while serving, and
  every 60 seconds while not or after a failed check; after 3 checks in a
  row with no usable Tailscale it stops the listener. It restarts only the
  listener, only when the address or certificate changed. With no LAN
  address the bridge starts with no http listener and stays on only if
  https comes up. Arguments go to `tailscale` as arrays; on macOS the app's
  own binary is tried when none is on the path. Uninstall's forget settings
  deletes `phone-tls/`.
- **The pull request tab (issue 819).** The phone's Worktree screen has a
  read-only Pull request tab, and a line under its header, that read the
  desktop's own `readPullRequestComments`, `readIssue`, and `readIssueDetails`
  through three `PHONE_METHODS` reads (`readWorktreeRequestParams` and
  `readIssueDetailsParams` in `src/shared/phone/changes-params.ts`), answered by
  the desktop's own readers, which refuse a repository that is not listed;
  `src/bun/phone-handlers.ts` lets a phone read only an issue that a listed
  worktree links to, or that `listIssues` answered to a phone (issue 919).
  Their words come from `src/mainview` (`pull-request-tab-format.ts`,
  `review-comments-format.ts`, `issue-format.ts`, `issue-details-format.ts`),
  what shows is worked out in `src/phone/pull-comments.ts` and
  `src/phone/pull-issue.ts`, and `src/phone/use-pull-tab.ts` holds the reads and
  the folded sections while the worktree is open.
- **Chops and the other views (issue 916).** The phone's More button opens the
  views of the side panel, from the one list in `src/phone/worktree-views.ts`.
  Chops is the first. It reads the window's `listChops` and
  `readChopOptions` (`src/shared/chop-options.ts`), which exists so a phone
  does not need the preferences, and runs a chop with the window's `runChop`
  and `shown`, through `PHONE_METHODS` (`src/shared/phone/chop-params.ts`).
  `chopsChanged` goes to every phone beside the window's message, and
  `chopOptionsChanged` after a save that changes what `chopOptionsDiffer`
  compares. What the view shows is worked out in `src/phone/chops-view.ts` with
  the desktop panel's own rules. See
  [Issue 916](phone.md#issue-916-chops-and-the-other-views).
- **Workflows on the phone (issue 918).** The Workflows view reads the window's
  `listWorkflows`, and `newAgent` of `readChopOptions` for the agent of a
  workflow that sets none. It starts one with the window's `openTerminal`:
  `timberWorktreeSetup` with the workflow, then `workflowAgent` with `shown`,
  which `workflowAgentOf` (`src/shared/open-request.ts`) compares with the
  workflow as Timber gives it then, in the main process and the mock alike. The
  window sends no `shown` and starts as before. See
  [Issue 918](phone.md#issue-918-workflows).
- **Push to phones (issue 460).** `phoneAlerts` in `src/bun/index.ts` is a
  second `createAlertRunner` (`src/shared/status-notices.ts`) for Needs you
  only, with no sound. It calls `src/bun/phone-push.ts`, which reads each
  paired phone's subscription from `phone.json` and sends through
  `src/bun/web-push.ts`: RFC 8291 encryption, an RFC 8292 VAPID token, and one
  POST to the phone's push service, with no server of ours. The bridge
  answers the two socket-kind calls `readPush` and `setPush` for the asking
  phone (`src/shared/phone/push.ts` holds their shapes, and
  `src/shared/phone/methods.ts` lists them). On the phone, `src/phone/sw.ts`
  shows each push and handles the tap; `vite.phone.config.ts` builds it as
  `sw.js`. The rules are in [docs/phone.md](phone.md#notifications-issue-460).
  Issue 826: before each send, `phone-push.ts` asks `bridge.shows(device,
  session)` whether that phone shows the session, and skips the phones that
  say yes; `answerShown`, which the bridge answers itself, carries the
  phone's answer back to a `shownAsked` event.
  A session seen on the desktop (`openedSession` in `attend`) or on a phone
  (the socket-kind `seeTerminal`) goes to `seen` on both runners, which
  withdraws its notification and keeps it quiet until the session moves.
  Issue 815: `seeTerminal` also calls `terminals.see(id)`, which marks a Done,
  Error, or crashed session read (`TerminalSession.seen`) for the desktop and
  every phone; `attend` does not, and the window's own `statusSeen` message does. The
  phones' runner's withdrawal sends the `noticeCleared` event and, to phones
  that declared `clears`, a clear push (`PhonePusher.clear`). At quit
  `phonePush.stop()` runs first, so quitting clears nothing. `held()` of the
  runner is what `readPush` answers. See
  [Taking a notification back](phone.md#taking-a-notification-back-issue-827).
  Issue 828: `createPhonePush` takes `waiting`, so every push carries `badge`
  (`waitingCount` of the sessions) and `at` for the app icon's badge. See
  [The icon's badge](phone.md#the-icons-badge-issue-828).
- **`src/bun/phone-pairing.ts`.** The phone store. `phone.json` sits beside
  the settings file and holds the desktop's secret key, whether phones may
  connect, the paired devices (a SHA-256 hash of each token, never the
  token, and the phone's public key), the revoked devices (id and
  public key), and what phones may do (`permissions`). It is written through a temporary file and renamed, with mode
  0600, and a wider mode is tightened on load. A file that cannot be read
  turns the bridge off with the reason, and is never overwritten. Uninstall's
  forget settings deletes it. The one pairing offer and the handover codes
  are in memory only.
- **The home-screen app (issue 860).** The bridge answers the socket-kind
  call `newAppCode` with a handover code (`newHandover`), kept apart from the
  offer, and the hello accepts either (`canPair`, `acceptOffer`). On the
  page, `src/phone/use-home-screen.ts` asks for it once and links the
  manifest that carries it, and `src/phone/home-screen.ts` holds the
  decisions: the app's address, its manifest, what opening at that address
  does, and what Welcome says when nothing is saved. The rules are in
  [docs/phone.md](phone.md#an-app-added-from-a-paired-page-issue-860).
- **Pairing (`src/shared/phone/offer.ts`).** `newPhoneOffer` makes one offer:
  a 32-byte token, a 12-byte device id, the desktop's public key, and the
  computer's name, valid for 10 minutes. A new offer or a restart voids the
  old one. `offerLink` builds `http://<host>:<port>/#<base64url JSON>`, or
  `https://<name>:<port>/#…` over Tailscale, and `readOffer` validates
  either. Each offer also has a short code, 8 Crockford base32 characters,
  shown as `XXXX-XXXX`; a phone that types it puts `<code>.<32 random
  bytes>` in the hello box in place of the token, and after 10 wrong tries
  the code no longer pairs for that offer. The offer link is the only Engine answer that
  carries a token or key, by design. The QR code is drawn in the window with
  uqr 0.1.3 (`src/mainview/phone-settings-format.ts`), not in a log.
- **Secure channel (`src/shared/phone/secure-channel.ts`).** Pure code for
  both ends, on `tweetnacl` 1.0.3 `nacl.box`. The phone's hello is sealed to
  the desktop's key from the offer. Welcome and refusal boxes echo the
  phone's session key. After that, each connection has its own session keys
  on both sides, and every frame is `{ "n", "b" }` with a 24-byte nonce:
  one direction byte, then a counter that must be exactly the last one plus
  one. `src/shared/phone/fingerprint.ts` gives the key's short form: the
  first 60 bits of `nacl.hash` in Crockford base32, used by both ends.
- **The handshake.** The first message must be a clear v1 `hello` within 5
  seconds. A hello that does not parse, such as the issue 449 shape, closes
  with 4426 so an old page reloads. An unknown device, or a hello whose
  box does not open, is refused: a bare 4401 when the box does not open,
  otherwise an encrypted refusal, which may carry `revoked`. A used, voided,
  or expired code gets the encrypted refusal once its box opens. A build
  that differs gets `stale: true` and close code 4426, and the code is not
  used up. The phone's first session frame, `ready`, pairs it: the offer is
  used, the device is saved, and only then does the socket count as paired.
  A new socket of the same device closes the old one with 4409. Revoking a
  connected device sends an encrypted `revoked` frame and closes with 4403.
  At most four sockets wait for hello; another is closed with 4429. Messages
  over 64 KiB close the socket, and one that is not a request closes it with
  4400.
- **The method table.** `src/shared/phone/methods.ts` lists every method a
  phone may call, who answers it (`kind`: "engine" for the main process's
  handlers, "socket" for the bridge itself), and whether it writes. The
  bridge refuses to start with a handler that is not one of the list's
  "engine" methods, or with one of them that has no handler, and answers any
  other method with an error, leaving the socket open. A writing method
  (`writeTerminal`, issue 450; `stageFiles`, `unstageFiles`, `commitStaged`,
  and `runSyncAction`, issue 454; `startUpload`, `uploadPart`, `dropUpload`, and
  `sendUploads`, issue 866; and `resolveConflict` and `finishOperation`, issue
  817) needs no check that the phone is paired: a request is read
  only from a frame the paired socket's channel opened, so one in clear
  closes the socket first (4426 before pairing, 4400 after). `closeTerminal`
  (issue 813) takes only a session's id and runs the window's own close.
  Before any engine handler, read or write, runs, the bridge checks that the
  socket is still the phone's live one and the phone is still paired, so a
  request queued behind a removal gets "This phone is not connected. Connect
  again." and no handler runs. A write is
  never shared with another call in flight, and never counted as a read. Reads asked again while the same read runs share
  it. The bridge counts the reads asked for and not
  answered yet, shared ones included, over every socket, since a read runs on
  after its socket closes; one over `MAX_READS_IN_FLIGHT` (8) is answered with an error without calling
  the handler and the socket stays open.
- **The issues board (issue 919).** `src/phone/issue-board.ts` holds one
  repository's board with no React: the window's own `IssueBoard` and its
  functions, filled by the phone's calls one after another, since the bridge
  answers `READS_BUSY` past its reads in flight. `App.tsx` keeps one for each
  repository opened, until the desktop or the demo is left. An engine replaced
  while a read runs drops that answer, and the refresh for the new engine reads
  everything again. `boardBodyOf`, `boardColumnsOf`, and `boardHints`
  (`src/mainview/issue-board-body.ts`) decide what both boards show.
  `readMoveSupport` and `readIssueStatuses` are reads and `updateIssue` is a
  write, answered by the window's own functions; `readIssueMoveParams` takes a
  change of status alone, and `createListedIssues` (`src/bun/phone-issues.ts`)
  refuses an issue no list answered to a phone held. Rules are in
  [docs/phone.md](phone.md#issue-919-the-issues-board).
- **The Workspace list as the sidebar (issue 464).** `readPullRequests`,
  `fetchStatuses`, and `listRepositoryGroups` are reads and `fetchNow` is a
  write (a fetch moves remote-tracking refs, so the page waits for it as for
  any write), each answered by the window's own function through
  `phoneHandlers`. `fetchChanged`, the fetcher's `onStatus`, is a broadcast
  like `repositoryChanged`; the page checks its shape before it passes it on.
  A row's text is `describeWorktreeRow(withRowDefaults(...))`, called from
  `src/phone/workspace-rows.ts` (`phoneRowLook`) with the pull request entry,
  the host, and the worktree's sessions, plus the push control of
  `describeSyncControls` and the label of `syncButtons`. `markersAt` and
  `drawMarkers` in `WorktreeRow.tsx` choose and draw the markers for both
  lists, as `Marker`, `SessionMark`, `SyncActionButton`, and `OutArrow` draw
  their parts. A repository's header words are `describeRepositoryHead`
  (`src/mainview/repository-head-format.ts`), which the sidebar's
  `describeSectionHead` calls too, and whether a fetch ended is `fetchEnded`
  (`src/shared/git-fetch.ts`), which the store and the page's
  `workspace-reads.ts` both ask. The page reads each repository's pull
  requests after the list answered, two at a time, one read per repository
  at once, and a failed read is that repository's `{ ok: false, message }`,
  as the store keeps it. Pull and Push on the page share one hook,
  `useSyncActions`, between the Commit screen and the list's Push sheet.
- **Changes reads (issue 453).** `readFileChanges` and `readFileDiff` are
  on the list, both reads. Their `params` in `src/shared/phone/methods.ts`
  are `readChangesParams` and `readDiffParams` from
  `src/shared/phone/changes-params.ts`, which accept only the `uncommitted`
  comparison and the conflicted, staged, unstaged, and untracked areas; a
  request they refuse is answered `{ id, error }` with their reason, and the
  handler is never called. The phone's build of the one handler set
  (`src/bun/engine-core.ts`) runs them through the same `createFileChanges`
  the window uses, so the
  answers are the window's. The page asks for them through `SocketEngine`
  with a 60 second timeout (the window's), keeps the Changes list and the
  open diff in `createWorktreeChanges` (`src/phone/worktree-changes.ts`), a
  plain module with a snapshot and a change listener that `WorktreeScreen`'s
  `useChanges` only adapts, so unit tests run its rules against a fake engine
  (issue 1082). It reads the list again whenever the
  workspace's repositories are read again, by a pull or a live update
  (`reloadTick`), when `worktreeEdited` says a file of its worktree changed
  (issue 867, quietly), or on a pull of its own. A read asked while one runs
  waits for it, and of the asks that wait only the newest runs after it, so a
  burst of edits is one more read. A quiet ask shows no strip. This is
  `createReadQueue` in `src/phone/read-queue.ts`, which `useRead`, the Changes
  module, and the diff use, and the bridge shares an identical read in flight too. It draws diffs as plain lines (`DiffScreen`) without
  CodeMirror. What each screen shows from a read (`changesView`, `diffView`)
  is worked out in `src/phone/phone-format.ts`, which unit tests run, since
  Fallow counts code that runs only in Chrome as untested.
- **Commit history (issue 818).** A phone calls the commit graph's own reads,
  `readCommitHistory`, `readCommitFiles`, and `readCommitFileDiff` (see "Commit
  graph" above), with the params of `src/shared/phone/history-params.ts`,
  which take the worktree's own branch only. They run on a second
  `createCommitHistory` in `src/bun/index.ts` (`phoneCommitHistory`), since a
  page read stops the one still running for the same worktree, and a phone
  must not stop the window's graph. The phone keeps the list in
  `useCommitHistory` (`src/phone/use-commit-history.ts`), whose rules are the
  pure functions of `src/phone/commit-list.ts`, and draws it with
  `CommitsScreen` and `CommitFilesScreen`, which opens `DiffScreen` with the
  commit's read as `fixed`. See [docs/phone.md](phone.md#issue-818-browsing-commits).
- **The file browser (issue 822).** `listWorktreeFolder`,
  `listWorktreeFiles`, `readWorktreeFile`, `readImageFile`, and
  `readShowIgnoredFiles` are reads. Their `params` are the readers of
  `src/shared/phone/files-params.ts`, which answer a fresh object with the
  known keys and refuse a path that is not relative inside the worktree;
  `readImageFile` never takes a request without a worktree, which the window's
  call reads from any path. `phoneHandlers` runs the window's own
  `createWorktreeFiles`, `createWorktreeFolders`, and `createWorktreeFileList`,
  which refuse a worktree Timber does not list and a link that leads out, and
  caps what a phone is sent: a picture over `MAX_PHONE_IMAGE_BYTES` (5 MB) has
  no bytes, and a list over `MAX_PHONE_LISTED_FILES` (20,000) is cut and not
  complete, since a frame Bun drops closes the socket. `readShowIgnoredFiles`
  reads `Preferences.showIgnoredFiles` as `readPullSetting` reads the Pull
  setting. The page keeps the tab's state in `useFiles`, draws the tree with
  the window's `file-tree.ts` and the search with `find-files.ts` (shared with
  quick open), and loads `src/phone/file-colors.ts`, with CodeMirror, only by
  `import()` when a file opens. What each screen shows is worked out in
  `src/phone/files-format.ts`, `files-tree.ts`, `file-blocks.ts`, and
  `tree-blocks.ts` (which rows of the tree are drawn, as `file-blocks.ts` does for
  lines; both take the pane's place from `use-viewport.ts`), which unit tests run.
  The Diff button's lists are kept by `afterUncommitted` and `afterBase` in
  `file-change-offer.ts`, which keep a list until its replacement answers. Rules are in [docs/phone.md](phone.md#issue-822-the-file-browser).
- **Bots (issue 917).** What the window knows of its bots, such as the log, is
  not in the main process, so the window shares it: the store's `update` hands
  each change of `bots` or the repositories to `createBotOverviewShares`
  (`src/mainview/store/bot-overviews.ts`), which calls `shareBotOverview` when
  what a phone would show differs from what it shared last.
  `src/bun/bot-overviews.ts` keeps the latest, sends `botsChanged`, answers
  `readBotOverview`, and has `createBotSwitch`, which the window's and the
  phone's `setBotEnabled` both run; the phone's also lists the bots first to
  turn one on. The window hears `botsChanged` too, for a phone's switch or
  read, and reads the bots again, which is what starts or stops the runner.
  `BotOverview` in `src/shared/bot-overview.ts` is all a phone can be sent of a
  bot. Rules are in [docs/phone.md](phone.md#issue-917-bots).
- **Terminals (issue 450).** `createTerminalSessions` takes `onPart`, a
  second tap in `flush` that hears every part appended to a session's
  scrollback whether or not the window is `held`; only the window's
  `terminalDrawn` (`TerminalSessions.drawn`) moves `undrawnSize`.
  `src/bun/index.ts` passes each part to `bridge.output` and, after the
  window's `resizeTerminal`, calls `bridge.resized(id)`, each in its own
  `try`. The bridge reads the sessions through `PhoneTerminalSource`
  (`terminals.read`, `terminals.size`, `terminals.unsupported()`). Each
  socket's state holds its subscriptions (at most `MAX_SUBSCRIPTIONS`, 4):
  the last `seq` sent, whether it fell behind, and the size last told.
  `subscribeTerminal` reads the snapshot and the size and records the
  subscription synchronously, then answers, so no part slips between them.
  `output` sends a part to each paired socket that follows its session,
  skipping parts at or below its `seq`; while more than
  `PHONE_OUTPUT_LIMIT` (4 MiB) is buffered on the socket it marks the
  subscription behind and drops parts, never sending a plain part while
  behind. `catchUp`, run from the websocket's `drain`, from `output`, and
  every 250 ms while a subscription is behind (Bun's drain can fire with
  bytes still buffered, and a quiet session sends no part to look with),
  sends one snapshot marked `reset` once the socket's buffer is empty; a
  `catching` flag ignores the part the snapshot's own flush hands back. A
  frame Bun drops would leave a gap in the channel's counter, so the bridge
  closes that socket instead. `resized` sends `terminalSize` to followers
  only when the size changed. A `terminalChanged` with no session, a socket
  that closes, and a revoke drop subscriptions. `readTerminal` and
  `writeTerminal` are the one handler set's (`src/bun/engine-core.ts`), over
  the sessions' own `read` and `write`, the write made before anything is
  awaited so writes keep their order. On the page, `SocketEngine` reads the
  `terminalOutput` and `terminalSize` events with checks, `TerminalScreen`
  follows the session again for every new engine (each reconnect makes one)
  through `createTerminalFeed` (`src/phone/terminal-feed.ts`), which clears
  the screen for a snapshot or a reset and drops repeated parts, and
  `src/phone/terminal-keys.ts` holds the bytes of each key. Selecting text
  (issue 810) is `watchSelecting` in `src/phone/terminal-selecting.ts`
  (the long press, the drag, the two handles of `selection-handles.ts`, and
  `edge-scroll.ts` at the pane's edges) over the pure maths of
  `terminal-select.ts`; `terminal-hold.ts` keeps output waiting while it
  lasts, `use-terminal-selection.ts` and `SelectionBar.tsx` are the bar,
  Copy, and the "Copy by hand" box, and `clipboard.ts` is
  `PhonePlatform.clipboard`. xterm is
  imported when the screen opens (`TerminalView`), never wires `onData`,
  and takes its colors from `phoneTerminalColors` in
  `src/phone/appearance.ts`. The demo answers the bridge's own calls with
  `demoTerminals` in `src/phone/demo-engine.ts`.
- **Lent columns (issue 862).** `widenTerminal` (`{ id, cols }`, or null
  columns to give them back) is a call the bridge answers itself. It keeps
  what each phone asks on that phone's subscription, and `settleLending`
  tells `TerminalSessions.lend` the most that any connected phone asks,
  whenever that changes. Every end of a subscription goes through
  `endSubscriptions`, which settles again, so no phone leaves columns behind:
  an unsubscribe, a new subscribe, a closed or replaced socket, a revoke, a
  closed session, and the bridge stopping. `Live` keeps the window's own size
  (`cols`, `rows`) apart from `lent`; the pseudo terminal is
  `max(cols, lent)` wide, which `size` and `read` answer. While that is more
  than the window's own, the session's record carries `phoneColumns`, told
  through `terminalChanged`, so a window that loads later knows it too. The
  record sent to the session host leaves it out, and an ended session drops
  it. A quit gives a kept session its own width back before the app lets go of
  it. If the app crashes while columns are lent to a kept session, the
  program stays that wide until the window first fits the terminal again.
  In the window, `fit` in `src/mainview/terminal-view.ts` works out the
  pane's own size and sends only that, never the width xterm has, and xterm
  takes `phoneColumns` at once, on screen or not, so what is printed at that
  width is drawn at it.
- **Writes (issue 454).** `stageFiles`, `unstageFiles`, `commitStaged`, and
  `runSyncAction` are on the list with `writes: true`, and `readPullSetting` is
  a read that answers `Preferences.pull` only. Their `params` are
  `readIndexWriteParams`, `readCommitParams`, and `readSyncParams` from
  `src/shared/phone/write-params.ts`, which accept exactly the request the
  window sends, with `shown` or `target` as the phone showed them. Any other
  shape is answered with an error that gives its reason, and the handler is
  never called. `phoneHandlers` passes each write on to the main process
  (`fileChanges.stage` and the others), which refuses what it refuses for the
  window: a worktree or file no longer listed, a command that differs from the
  one shown, or an upstream that changed. The page sends a write with a 25
  minute timeout (`wait: "write"` in `PHONE_METHODS`, `WRITE_TIMEOUT_MS` in
  `src/phone/socket-engine.ts`), longer
  than a Pull's 10-minute fetch and 10-minute merge on the desktop. A write
  that was sent and got no answer, by time or a lost connection, fails with
  `writeUnknown`: it may still have run, and the Commit screen reads the list
  and the branch again. The Commit screen runs Commit with `runCommit` and
  Pull or Push with `runSync`, both in `src/phone/commit-plan.ts`, so unit
  tests run them; tests/phone-commit-screens.test.tsx draws the screens with
  `renderToStaticMarkup`, since Fallow counts code only Chrome runs as
  untested. `commitPlan` drops the unstage of a file whose
  Unstaged row is ticked, since `git add` stages it whole, and turns Commit
  off with `TOO_LARGE` when a request would not fit in one message
  (`fitsOneMessage`, from `MAX_MESSAGE_BYTES`).
- **Merge conflicts (issue 817).** `Engine.resolveConflict` keeps one side of
  a conflicted file, and `Engine.finishOperation` continues or aborts the
  merge, rebase, cherry-pick, or revert in progress. Only the phone's Changes
  tab calls them. `src/shared/conflicts.ts` holds the commands and the
  decisions (`planResolve`, `planFinish`, `settleFinish`), which the main
  process, the mock engine, and the phone's sheets
  (`src/phone/conflict-plan.ts`) share. A conflicted `FileChange` carries
  `conflict`: which sides have the file, from the stages' modes in `git
  status`, and whether it is a submodule. Both run through
  `src/bun/git-writes.ts`. Keeping a side is two commands in one turn of the
  repository: `GitWritePlan.then` holds the second, run only when the first
  worked, and `planResolve` checks every command against what was shown. If
  the second fails, that side is on disk and the file is still in conflict, so
  it can be asked again from the list as it is then.
  Continue and Abort run as a commit does (`runAs: "terminal"`, up to ten
  minutes), with `GIT_EDITOR=:` through `GitWrite.environment`. How they ended
  is read from Git afterwards, since a rebase that stops at a later commit
  fails as a hook does. A Git that failed is never told as finished, even when
  it left no operation in progress.
- **Phone permissions (issue 817).** A method in `PHONE_METHODS` may name a
  `permission` (`PHONE_PERMISSIONS` in `src/shared/phone/settings.ts`). The
  bridge asks the pairing store for it at each request and answers
  `PERMISSION_REFUSED` without calling the handler while it is off. A waiting
  write marked `asksAgain: true` in `PHONE_METHODS` also gets `whyGone` from the
  bridge, which checks that the phone is still connected and then checks that
  entry's `permission` again right before it changes anything. They are
  kept in `phone.json`, not in the preferences, and set with
  `Engine.setPhonePermission`. `readPermissions` and the broadcast
  `permissionsChanged` tell the page what to offer. A permission whose save
  fails is off in memory, whichever way it was being changed.
  Issue 914 adds the third, `repositories`, carried by `listHostFolders`,
  `addRepositoryFolder`, and `removeRepository`.
  Issue 458 adds the fourth, `removal`, carried by `previewDone`, `applyDone`,
  and `discardFiles`.
- **Done and Discard (issue 458).** The handlers are the window's own Done
  (`src/bun/done.ts`) and Discard (`src/bun/file-changes.ts`), wrapped by
  `removalHandlers` (`src/bun/phone-removal.ts`). Each takes a `WhyNot`, asked
  after everything that waits (the repository read again, its turn, the plan,
  and the `shown` check) and right before Timber or Git starts: the bridge's
  `whyGone` (`asksAgain: true` in `PHONE_METHODS`: is the phone still there,
  then is `removal` still on), and does the
  window hold unsaved text in that worktree. Sessions are closed only after
  Timber said the worktree is removed, so a refusal has ended nothing. On the
  page, `src/phone/use-done.ts` and `src/phone/use-discard-tap.ts` hold the
  taps without React, and `src/phone/done-format.ts` and
  `src/phone/discard-plan.ts` the words and requests, from the desktop's own
  builders.
- **Saving a file from a phone (issue 823).** The second permission, `edit`,
  is carried by `startFileSave`, `fileSavePart`, and `finishFileSave`, which
  the bridge answers itself through `PhoneFileSaves`
  (`src/bun/phone-file-saves.ts`): a save crosses in parts, is held in memory
  for its socket only, and is written by `WorktreeFiles.writeIf`
  (`src/bun/worktree-files.ts`, the window's own write and its rules). Its
  refusal check asks again, with nothing awaited between it and the write, that
  `edit` is allowed, that the phone is still on its live connection, and that
  the file holds the text the edit started from (by its digest,
  `changedSinceOpened` in `src/shared/phone/file-saves.ts`, which the demo's
  `saveIfUnchanged` shares, issue 1080). No event is
  added for a save: the main process calls `refreshPolicy.changed` for the
  repository, as for an edit the window makes, and a desktop tab that shows
  the file hears it through the watch of the shown files (issue 923). The
  page asks for the open file's stamp every `FILE_LOOK_MS` (2.5 s,
  `src/phone/use-open-file.ts`) to follow the disk; its unsaved edits are
  kept in localStorage (`src/phone/file-drafts.ts`). See
  [docs/phone.md](phone.md#issue-823-editing-a-file).
- **Actions (issue 455, placed by issues 807 and 950).** The Sessions tab's
  plus opens the start sheet (`StartSheets` in
  `src/phone/screens/StartSheet.tsx`, rows from `startRows` and `setupRow`):
  a typed command, Terminal, each found agent with its icon, each saved
  multiplexer (`useSessionStarts` reads them with `listSessionStarts`), and,
  apart, Run setup; `startSession` sends one `openTerminal` for each. "Rebase",
  "New branch from this one" (issue 820), "Open pull request", and "Done"
  (issue 458) are in the Branch sheet (`BranchSheet`, rows from
  `branchSheetRows`), which the Worktree screen owns and draws over its own and
  the Terminal screen. Each group of sheets is one `useSheets`
  (`src/phone/use-sheets.ts`): one at a time, and `useBackCloses` lets the
  phone's back gesture close it, unless something runs in it.
  `listStartableAgents`, `listSessionStarts`, `readSetupWait`, and
  `readHeadSubject` are reads; `newWorktree`, `setWorktreeTag`, `openTerminal`,
  `rebaseWorktree`, and `createPullRequest` are writes, and so is
  `setHeaderColor` (issue 912, one record of the target and the color,
  `readHeaderColorParams`). Their `params` are
  the readers of `src/shared/phone/action-params.ts`, which accept exactly one
  shape of each request: every field a phone never fills is fixed
  (`reviewers`, a terminal's size), and a key not named there is refused, so a
  field added to a request later is refused until it is read. A new
  worktree's `base` and a rebase's `onto` are null or any text that is not
  blank, which Timber judges (issue 820).
  `openTerminal` takes a shell, or one of `agent`, `multiplexer`, `command`
  (a typed command, see "A typed command"), `timberWorktreeSetup`, or
  `workflowAgent` (issue 918), and never `arenaAttempt`. `phoneHandlers` passes
  each call to the window's own function, and refuses `setWorktreeTag` and
  `setHeaderColor` for a repository not listed. `listStartableAgents` and `readSetupWait` share one
  implementation with the window's handlers, and answer names and a boolean
  rule, never a command, a path, or a setting. The page's pure plan is
  `src/phone/action-plan.ts` (`runNewWorktree`, `runRebase`, `runPullRequest`),
  which imports the desktop's builders and words but never the store or the
  worktree modes. An agent that waits for setup is returned by
  `runNewWorktree` as `waiting`, and the App keeps the wait with
  `followSetup` (`watchSession` on the terminal changes) on the engine then
  current: exit 0 opens the agent, any other end says why, and closing or
  replacing the engine, or leaving the demo, drops it with a notice. tests/phone-action-screens.test.tsx draws the screens with
  `renderToStaticMarkup` so Fallow measures them. Each session row on the
  Sessions tab has an x (issue 813): `useCloseSession` keeps its state in the
  Sessions panel, asks first in `CloseSheet` for a running session, closes an
  ended one at once, and calls `closeTerminal`. `createSessionCloser` in the same
  file holds the rules, with no React, so its tests run without Chrome.
- **Attachments (issue 866).** The files on the Terminal screen.
  `src/shared/phone/uploads.ts` holds the limits, the readers of the four
  upload calls, and `uploadProblem`, the one name and size check both ends
  use: the bridge refuses with its words, and the page marks a file refused
  before it is sent. `src/shared/phone/upload-ledger.ts` (`createUploadLedger`)
  holds what was started, what came, whether a file is whole, and using files
  up on send, with the words a refused part or send gets; the desktop's store
  and the demo both count by it (issue 1080). `src/bun/phone-uploads.ts` (`createPhoneUploads`) owns
  `phone-uploads/` beside the settings file, each file as its own folder
  under `pending/` or `sent/`, and `sendAttachments` in `src/bun/terminals.ts`
  types the paths and the text. The bridge's `uploadsFor` and its entries in
  `socketAnswers` (`src/bun/phone-bridge.ts`) answer the calls only while the
  socket is the phone's live one and the phone is still paired. Each answers
  the result `PhoneUploads` declares (`PhoneSocketResult`, issue 1081). Each
  upload belongs to the socket that began it: that socket's close drops the files not yet whole
  (`closed`), and a revoke drops the phone's unsent files (`forget`). The
  store is synchronous, so each part is written before its call is answered
  and parts keep their order without a queue. A file that was sent is
  removed from the store's list, so a repeat send with its ids is refused.
  `sendAttachments` checks the session and the text before it writes
  anything. The desktop moves the files to `sent/` before it types, and back
  to `pending/` when nothing was typed. `src/bun/index.ts` makes the store
  once, sweeps it at start and daily, and passes it to the bridge and to
  `revokePhone`; the uninstaller's forget settings deletes the folder. On the
  page, `src/phone/attachments.ts` holds the rules as pure functions,
  `src/phone/attachment-store.ts` holds the state (one file at a time, one
  automatic restart after a cut), `src/phone/use-attachments.ts` puts the
  store in React, `src/phone/photo.ts` draws a HEIC again as a JPEG, and
  `src/phone/screens/Attachments.tsx` draws the button, the sheet, and the
  tray. The store takes its browser (the photo and the thumbnail addresses)
  as an argument, so its tests run without a page and without React.
- **Messages.** `src/shared/phone/protocol.ts`: a request is
  `{ id, method, params }`, answered `{ id, result }` or `{ id, error }`; an
  event is `{ event, data }`. The parsers are pure and shared by both ends.
  They carry the close codes (`PHONE_CLOSE`) and the port and socket path.
  Each method of the table has a `params` reader. `loadRepository` takes a
  path, `dropUpload` an id, and `startUpload`, `uploadPart`, and `sendUploads`
  the shapes in `src/shared/phone/uploads.ts`. The four calls that move things in
  the list (issue 913) take the shapes in `src/shared/phone/order-params.ts`. A request whose params a reader
  refuses gets an error without its handler being called.
- **Live events (issues 452, 867, and 1034).** `bridge.send(event, data)` passes
  an event on, sealed, to every paired phone, never to a socket still pairing.
  The event types in `src/shared/phone/methods.ts` derive the shared entries
  (`terminalChanged`, `repositoryChanged`, `fetchChanged`, `sidebarChanged`,
  `pullRequestsChanged`, `chopsChanged`, and since issue 917 `botsChanged`)
  from `ENGINE_EVENTS` (`PhoneEngineEventName`), beside the phone-only
  broadcasts (`agentsChanged`, `pushChanged`, `permissionsChanged`,
  `noticeCleared`, issue 916's `chopOptionsChanged`, and issue 920's
  `sleepingChanged`). `worktreeEdited` goes only to the sockets that watch that
  worktree (`bridge.edited`). In `src/bun/index.ts`, the event hub
  (`src/bun/event-hub.ts`) sends each event to the audience its map entry
  names, each side in its own `try`/`catch` so a failure on one side never
  keeps the other from it; `tellWindow` and `tellPhone` send to one side only.
  `settings.onSaved` tells `sidebarChanged` through the hub when
  `sidebarStateOf` differs (and nothing when the list is overridden), and
  `src/bun/pull-request-changes.ts` tells `pullRequestsChanged` through the hub
  (`tell` when a phone did it, `tellPhone` when the window did). The window's
  store takes the tags and colors from `sidebarChanged` at once, and since
  issue 913 the order and the groups too (the sidebar arrangement module,
  `src/mainview/store/sidebar-arrangement.ts`), once no move of its own waits
  to be saved. Since issue 914 a different set of repository paths in it makes
  the window read its list again, after any read that runs, with no toast and
  no change of what is selected (`takeHeard` in the same module). Until that
  read, and while a removal of its
  own runs, the window shows neither the order nor the groups it heard, so a
  repository that is going stays where it is until it goes; what the window
  remembered of it is dropped then. The page hears the shared events through
  the Engine's own listeners, so `PhoneEngine` stays a part of the Engine.
  `noticeCleared` (issue 827) also goes to every paired phone via `tellPhone`,
  but the window has no listener for it, so `onNoticeCleared` is part of
  `PhonePush` and not of the Engine.
- **Watching a worktree, beats, and reconnecting (issue 867).** The page sends
  `watchWorktree` with the repository and worktree of its open Changes tab, or
  null. The bridge answers it itself (`watch` in `src/bun/phone-bridge.ts`):
  the socket's own owner in `src/bun/worktree-edits.ts` takes the place, and
  the answer waits until the watch runs or could not start. A socket's watch
  ends with the socket. The bridge sends `{ t: "beat" }` and a WebSocket ping
  to every connected socket every 20 seconds (`BEAT_MS`), and closes a socket
  it has not heard for 120 seconds (`DEAD_MS`): a message or the answer to a
  ping counts as hearing it, so a quiet phone that is alive stays, and a dead
  one's watch ends and the phone count drops. The page counts 50 seconds without
  a frame as a lost connection (`SILENCE_MS`, `src/phone/socket-engine.ts`).
  The page reconnects by itself: `src/phone/reconnect.ts` holds the timer, and
  `reconnectWish` in `src/phone/app-parts.ts` decides. See
  [Reconnecting by itself](phone.md#reconnecting-by-itself).
- **A paired phone counts as watching.** On the bridge's `onChange` (a
  phone paired, connected, went, or was removed) and when the bridge stops,
  `src/bun/index.ts` tells `createWatching` in `src/bun/watching.ts` whether
  any phone is connected (`connectedIds()`). It hears both the window's
  reports and that, and attends the refresh policy and sets the fetcher's
  visibility with `watchedAttention` (in `src/shared/attention.ts`): the
  window's attention, shown while the window shows or a phone is connected.
  So with the window hidden and a phone connected, changes the watcher hears
  are passed on, the ones missed while nobody watched are passed on when a
  phone connects, the selected worktree is still checked every few seconds
  (the window's own edits watch is off then, and only a phone's open
  Changes tab can cover it), and background fetches run. Each change then costs a reload for the window
  and one for the phones, still paced by `./listing-pace.ts`. Desktop
  notifications, ports, and the session save at quit keep the window's own
  attention, so a phone never counts as someone looking at the desktop.
- **Wiring.** `src/bun/index.ts` starts the bridge only when phone.json says
  phones may connect. Its handlers are the phone's build of the one handler
  set, `phoneHandlers(createEngineCore(engineParts, { by: "phone" }))`, so
  its `listRepositories` and `loadRepository` are the window's own, with
  `listMarkedRepositories` and `loadMarkedRepository` as the shown list, and
  so are `listTerminals`, `listSidebarTags`, and `listTags`. A phone's
  `loadRepository` answers null for a path that is not a repository in the
  app's list, without reading it, so a phone never makes Timber or Git read
  any other folder. `phoneBridge` is declared before the terminal sessions,
  whose changes it passes on.
  The Engine calls for the phone section are `phoneBridgeStatus`,
  `setPhoneBridge`, `setPhoneNotify`, `newPhoneOffer`, `listPhones`, and `revokePhone`, with
  the `phonesChanged` rpc message sent on pair, connect, disconnect, and
  revoke, and `phoneStatusChanged` when the https address comes or goes (`src/shared/engine.ts`, `src/shared/rpc.ts`). The mock engine
  answers the same calls, with its mock phones in `src/mainview/engine/mock-phone.ts`.
  The bridge stops last in the quit sequence (`src/bun/shutdown.ts`). A
  bridge that cannot start (no LAN address, port taken, page not built, a
  phone.json that cannot be read) says why in Settings, Phone and the app
  runs on.
- **The window's section.** `src/mainview/components/settings/PhoneSection.tsx`
  is the Settings, Phone section, under Workflow after Shortcuts. Its
  formatting (last seen times, the QR path) is in
  `src/mainview/phone-settings-format.ts`, kept pure for tests.
- **The page (`src/phone`).** Built by `vite.phone.config.ts` (`bun run
  build:phone`) into `dist-phone/`, never `dist/`, which the desktop build
  empties. `bun run build`, `build:canary`, `build:web`, `start`, and `dev`
  build it too, and `electrobun.config.ts` copies it into the app as
  `views/phone`. Each build has an id, the version and the build time, which
  the bundle carries as `__PHONE_BUILD__` and `phone-build.json` holds beside
  it for the bridge. `src/phone/socket-engine.ts` is the `PhoneEngine` over
  the encrypted WebSocket, its requests derived from `PHONE_METHODS` with the
  wait each entry names (see "The table of methods" in docs/phone.md), with
  request ids from a counter, since a phone's
  plain http page has neither `crypto.subtle` nor `crypto.randomUUID`.
  `src/phone/saved-desktop.ts` reads and checks the saved desktop, and
  `src/phone/platform.ts` keeps it in the phone's local storage. Only what
  the pinned desktop key opens, an encrypted refused or revoked frame, makes
  the page forget the saved desktop. A bare close never does, and no answer
  in time counts as a desktop that is not there. `ConfirmScreen.tsx` shows
  a scanned code before anything is sent. A pasted link to another desktop
  is only checked, then that desktop's own page is opened; nothing is saved
  under this page's address. The page's colors come from
  `src/phone/appearance.ts`: the desktop's `themeStyleSheet` for Timber
  Light, Timber Dark, or both under a `prefers-color-scheme` query, plus
  `--surface`, written into the same style element the desktop uses
  (`THEME_STYLE_ID`) by main.tsx before the first draw and by the page when
  the sun button changes the choice, which `PhonePlatform.appearance` keeps.
- **Where the person left off (issue 911).** `src/phone/places.ts` holds it and
  reads and writes it through `PhonePlatform.places`; it is pure but for that
  store. `App.tsx` starts on the remembered worktree with `restored: true`.
  `insteadOfRestored` (`src/phone/app-parts.ts`) gives it up for Workspace when
  the worktree is gone or a notification was tapped, and it does not show
  before `useOpenedSession` has looked for one. `WorktreeScreen` takes a
  `PlaceKeeper`, reads what to start with once (`worktreeStart`), and writes to it as
  the person moves; without one, as in the demo, nothing is kept.
  `src/phone/use-spot.ts` puts a list or a pane back once, when what it shows
  has been read, before `useHoldPlace` and `useKeepPlace` take over. The Files
  tab and the File screen keep their own refs instead (`places` and `fileTop`
  in `src/phone/use-files.ts`): `topsOf` and `topRef` give them the shape of a
  ref over the worktree's place, and the Files tab puts its list back again
  once it is read (`listReady`).
  `TerminalView` keeps its own spot, since xterm's scrollback is not an
  element that scrolls. What is remembered is in
  [phone.md](phone.md#issue-911-reopen-where-you-left-off).
- **The live page (`src/phone/App.tsx`, `src/phone/workspace-reads.ts`, `src/phone/current-desktop.ts`).**
  A `terminalChanged` replaces,
  adds, or removes that session at once (`withTerminalChange`). A
  `repositoryChanged` reads that repository again with `loadRepository` and
  replaces it in place;
  one the page does not have, or that answers null, reads the whole list.
  While a whole list is being read, a change is noted and read again once
  the list has answered, so an older list never hides it, and only the
  newest read of a repository counts. The sessions of a whole read count as
  soon as they answer, since a change after them arrives after them. The
  waiting order (`withWaitingOrder` from `src/mainview/waiting.ts`) lives
  beside the workspace and outlives a refresh and a reconnect; it goes with
  the saved desktop. Tags, groups, colors, and the list come with
  `sidebarChanged` and are applied at once, with no read (issue 867). After the
  phone was locked or the page was in the background, coming back to the front
  reads everything again.
- **Status on the page (`src/phone/phone-format.ts`).** A session's status
  is `alertStatus`'s for a session with a status mark (`hasStatusMark`),
  else none, as on the desktop. A worktree shows the most urgent of its
  sessions' by `urgencyRank`. The banner is the first of the waiting order
  whose worktree is listed, so Open always has a worktree, with the count
  of the others. Colors are the desktop's `status-<kind>` classes.
- **The demo (`src/phone/demo-engine.ts`).** Issue 456. `createDemoEngine`
  imports the mock engine when the demo starts (a dynamic import, so the
  page's first chunk does not carry it), makes `createMockEngine` over
  `sampleRepositories` with no saved sessions, opens a sample Claude Code
  agent and a zsh shell in a linked worktree of timber, and returns the mock
  engine itself typed as `PhoneEngine`, so a call added to the allowlist
  later is answered by the mock without a change here. The current desktop
  holds it in place of the socket engine, and the workspace reads go to whichever
  is held; no socket is created while it runs, a link
  or Pair on Confirm leaves it, and Disconnect there clears it and leaves the
  saved desktop alone. The dev server (`bun run dev:phone`, port 5174) starts
  in the demo through `__PHONE_DEMO__`, set by `vite.phone.config.ts` only
  for `serve`, and by the browser tests' page build for its demo page
  (see [screenshot tests](#screenshot-tests)).
- **The current desktop (`src/phone/current-desktop.ts`).** Issue 1078. One
  plain module, no React, holds the engine the page talks to: the desktop's
  socket or the demo's mock, tagged `socket` or `demo`. It wires the same six
  engine events (`terminalChanged`, `repositoryChanged`, `fetchChanged`,
  `sidebarChanged`, `pullRequestsChanged`, `sleepingChanged`) to the workspace
  reads for either, and stops them when the engine leaves, so no listener
  checks which engine is current. It connects, settles the answer (keeps a
  pairing, forgets on a refusal, reloads a stale page once), and follows the
  connection into the connection log. It answers each connect with an outcome
  (`connected`, `failed`, `refused`, `forgotten`, `stale`, or `gone` when a
  later connect, demo, or forget came first), and `App.tsx` maps outcomes to
  screens. What the phone keeps for a desktop registers its exits where it is
  made, through `useKept` (`src/phone/use-kept.ts`): `ended` (setup waits),
  `drop` (the workspace, the waiting order, the Keep notice, the issues
  boards), `leaveDemo` (the demo's folds, recent files, and drafts), `forget`
  (the saved folds, recent files, drafts, places, the icon's number, and
  notifications), `pairing`, and `replaced`. The exits nest: every exit ends the
  engine, and leaving the demo or forgetting drops first. `App.tsx` reads its
  snapshot with `useSyncExternalStore`. Tested without a browser in
  `tests/phone-current-desktop.test.ts`.

## First-run setup

A repository that was never set up for Timber works as any other: Timber
lists its worktrees and runs its commands with built-in defaults. The app
offers setup instead of leaving the person to meet those defaults by
surprise, and never insists on it.

- **Detecting it (`src/bun/setup-state.ts`).** Each read of a repository
  also says which Timber settings apply to it (`Repository.setup`):
  `repository` when its primary checkout has a `.timber.toml`, `machine`
  when only the machine defaults exist, `none` when neither does, and
  `unknown` when that could not be checked, or the repository is unavailable
  or Timber could not list it. The machine defaults are where Timber reads
  them: `config.toml` in `timber` under `XDG_CONFIG_HOME` when it is an
  absolute path, otherwise under `.config` in the home folder, with the
  environment Timber lists with. Only whether the files are there is read,
  never what is in them and never through Timber: `timber ls` already
  validates both, and reports a file it cannot read as the repository's
  failure. A `.timber.toml` in a linked worktree does not count, because
  Timber does not read it there. Machine defaults count as set up: Timber
  itself offers `timber setup --global` as the alternative, and steers there
  when a repository's ignore rules or a tracked config get in the way.
- **The prompt (`SetupPrompt.tsx`).** Between the workspace header and the
  tabs, for a selected worktree of a repository whose setup is `none` and
  whose prompt was not dismissed (`showsSetupPrompt` in
  `src/shared/timber-setup.ts`): one sentence that the repository is not
  set up and setup is optional (`setupSentence`), "Set up Timber", and "Not
  now", on one line. Where they do not fit, the buttons wrap below and the
  sentence is cut with an ellipsis, so it never takes more than two lines.
  The sentence's tooltip is the sentence and `SETUP_EXPLANATION`, the
  longer explanation. The wizard's first step also says that the defaults
  work and what setup sets. It is an offer, styled as one, never as an error.
- **Set up Timber (`SetupWizardDialog.tsx`).** The setup wizard for the
  repository (`set-up-timber` in `DialogRequest`), never a terminal
  session. It asks what `timber setup` asks, one step at a time: where to
  save, the repository's `.timber.toml` or, as `timber setup --global`
  does, the machine defaults; then the editor, the coding assistant, the
  branch and remote and folder, the scripts, and issue tracking, with the
  same fields and presets as Settings > Repository; then a last step that
  lists the choices in words (`describeChoices` in
  `src/mainview/setup-wizard-format.ts`) and shows the exact save command.
  The chosen scope is read through Timber when chosen, and what was typed
  carries over between the scopes. Save sends every group at once on top of
  what was read (`wizardSaveRequest`, `valuesWithAll`), through the same
  `saveTimberSettings` as Settings, with the revision it read, so invalid
  fields, a conflict, a tracked `.timber.toml`, and failures behave as they
  do there. Timber's messages about a field send the wizard back to the step
  that draws it (`firstStepOf`). The button waits until Timber is ready,
  since the wizard reads and saves through it.
- **Other ways in.** The request carries an optional `scope`, which
  `Dialogs.tsx` passes as the wizard's `initialScope` and puts in its key.
  The palette's repository section lists "Set up Timber" for the selected
  worktree's repository (`palette.ts`). Settings, Repository and Settings,
  Machine draw a "Set up Timber" button beside Read again (`fileGroup` in
  `TimberSections.tsx`), off while a group saves, that replaces Settings
  with the wizard on that scope. `wizardRepository` picks the repository it
  opens from: the one shown, only while it is there, or for the machine
  defaults the selected worktree's repository, else the first that is
  there. The wizard is a repository dialog (`REPOSITORY_DIALOG_KINDS`), so
  with none the button is off and `setUpBlockedReason` says why. On the
  machine scope the wizard is titled "Set up Timber for this machine".
- **When it goes.** Once a save went through, the store reads the
  repository again, or every repository for the machine defaults, before
  the wizard closes (`saveTimberSettings` in the store), so the prompt goes
  at once, without waiting for the window's focus. Timber writes the file
  even when every choice was left alone, so that counts as set up too.
  Cancel, Escape, or a repository that leaves the list saves nothing, and
  the prompt stays. Settings saved some other way, such as from a terminal
  outside the app, show on the next read, for example when the window gets
  the focus back.
- **Not now.** Remembered per repository in the saved layout
  (`setupDismissed`), so the prompt stays away after a restart, and
  forgotten when the repository leaves the list. Nothing else changes: the
  worktrees, terminals, and Timber commands work as before. There is no way
  back to the prompt in the app yet; the wizard still opens from the palette
  and Settings, and `timber setup` in a terminal still sets the repository up.
- **The empty state.** With no repository in the list, the workspace says
  so and makes "Add repository" the first step, mentioning that a repository
  new to Timber gets the offer to set it up.
In `bun run dev:web` the mock engine's folder picker adds `docs-site`, which
was never set up. Its setup wizard reads and saves through the mock's
Timber settings, and a save there sets it up: with the repository scope it
alone, with the machine defaults every repository without settings.

### A repository first used with the CLI (issue 527)

The whole path was walked with the installed Timber 0.3.0 on temporary
repositories (docs/verification.md): `timber setup` in a terminal saves
`.timber.toml` in the primary checkout and adds it to `.git/info/exclude`,
so the app reads `repository` and shows no prompt; `timber setup --global`
gives `machine`. A worktree `timber new` made in a terminal ran its setup
scripts there, and counts as set up (`setupOwed` in
`src/shared/worktree-commands.ts`, issue 526: nothing is recorded per
worktree; Timber's answer says whether a run created the worktree). A save
from Settings goes through `timber __app-config apply`, which keeps
`[hooks]` and named workflows the draft leaves out. Three gaps were found
and closed:

- **Waiting for setup.** Timber's agent tables take `wait_for_setup`
  (`timber setup` asks for it when the editor is an Orca or VS Code
  terminal, and the CLI itself honors it only there), but the app ignored
  it. `startSessionsIn` in
  `src/mainview/store/terminal-sessions.ts` now reads the repository's settings through Timber
  (`readSetupWait`, `__app-config read --scope repository`) beside the
  setup session's start, so an agent that does not wait is held only until
  that one read answers, and takes
  what applies after inheritance (`effective`), so the app does not merge
  the scopes itself. `setupWaitOf` and `waitsForSetup` in
  `src/shared/setup-wait.ts` pick the table: the run's workflow's own
  agent table when it has one, which replaces `[agent]` whole, otherwise
  `[agent]`; a table switched off waits for nothing. When the agent waits,
  `openTerminal` answers the setup session's id, and the module keeps the
  agent in `setupEndings` until the store's `terminalChanged` hears that
  session end and passes it on (`settleSetupEnding`),
  also when it went on as a shell (`setupExitOf` in
  `src/mainview/setup-format.ts` reads `endedSetup` first, so the shell's own
  later exit never counts; the phone's `watchSession` reads it the same way):
  exit code 0 starts the agent; another code, a close, a signal, or a setup
  session that did not start leaves it unstarted, with a toast
  (`describeAgentHeldBack` in `src/mainview/setup-format.ts`), except in a
  worktree that is being removed or gone. While it waits, a toast says it
  starts once setup succeeds (`describeAgentWaiting`). The end of setup is
  listened for before the settings read answers, so a setup that ends or
  is closed meanwhile is heard. An agent started by hand meanwhile does not
  cancel the wait. The wait is
  in memory only: an app that quits meanwhile starts no agent. A settings
  read that fails starts the agent beside setup, Timber's default. The
  handoff from the app's own terminals goes through the same
  `startSessionsIn`. Bots start their sessions on a path of their own and
  do not wait. A session that ended before the answer of its start
  arrived stays ended (`keepOpened` in
  `src/mainview/store/terminal-sessions.ts`), and so does setup that
  went on as a shell meanwhile (`endedSetup`, issue 885), so the wait cannot
  miss it.
- **The footer says it.** The dialogs' controller reads the same settings
  when it reads the workflows (`readWorkflows`), into
  `AppState.setupWaits`, and `followUps` words the agent's line from it
  (`agentAfterSetupNote`); before the read it says both ways. The same read
  fills `AppState.agentStarts` (`[agent] enabled`, issue 781), which words
  the Arena mode's footer (`arenaAgentsFollowUp`).
- **Run setup.** #526 kept Run setup as the deliberate way to run setup
  again, but no worktree action offered it. A linked worktree's menu and
  the palette now open a `run-setup` dialog (`RunSetupDialog.tsx`) that
  says what it does, shows `timber open --setup --no-editor --no-agent --
  <path>` with no workflow, and starts it through `startSessionsIn` with no
  agent. It is off while Timber removes the worktree or its folder is
  missing, and not offered for a primary checkout.

What the app still does differently from the CLI: it starts the agent
picked in the app, never the command in Timber's `[agent]`, from which it
reads only `wait_for_setup`; and by default the agent starts beside setup,
where the plain CLI runs setup first. docs/setup.md says both.

### Worktrees not created with Timber (issue 324)

Timber records nothing about which tool made a worktree. Its only trace is
the base `timber new` always saves in `.git/worktrees/<name>/timber/base.json`,
so `notFromTimber` in `src/shared/worktree-origin.ts` marks a linked worktree
whose listed base is `unassigned`; the primary checkout, a saved base, and
a `null` base (a record that does not say) are not marked. With the
installed Timber 0.3.0, a `git worktree add` worktree and the primary
checkout both list as unassigned and a `timber new` one as assigned
(`tests/adopt-worktree-timber.test.ts`).

- **The flag.** `describeRowMarkers` puts a `not-from-timber` state marker
  first among the flags, an ordinary `row-flag`. Its words are in
  `src/mainview/adopt-format.ts`.
- **The entry.** `worktreeMenuItems` leads a marked row's menu with `adopt`,
  whose `separatorAfter` draws a line after it, and `worktreeMenuChoice`
  opens an `adopt-worktree` dialog; the palette lists the same for a
  selected marked worktree. Neither offers it for other worktrees, and
  `openDialog` does not open it on one Timber is removing.
- **The dialog.** `AdoptWorktreeDialog.tsx` runs `runAdoption`
  (`adopt-worktree-parts.ts`): `store.setWorktreeBase` (`timber base
  --set`), then, with an issue, `store.openWorktree` with the worktree's
  exact path as the selector and `--issue`, which creates nothing and runs
  no setup, then, when ticked, `store.startSessionsIn` with `setup: true`,
  the picked workflow, and no agent. No new engine capability: both Timber
  commands already had one. The base field's suggestions come from
  `useBaseSuggestions` (`base-suggestions.ts`), shared with Rebase and Set
  base.

### A worktree's folder in its menus (issue 336)

- **The entries.** `folderMenuEntries` in
  `src/mainview/folder-actions-format.ts` gives `copy-path`,
  `show-in-file-manager`, and `open-terminal`, each off with a note while
  the folder is missing, and the last two while Timber removes the
  worktree. `worktreeMenuItems` puts them after Rebase and the sync
  entries and before Tag; `workspaceMenuItems` after Rebase or Pull and before Done, so Done
  stays last. Neither `worktreeMenuChoice` nor `workspaceMenuChoice` opens a
  dialog for them. The file manager's name in the label (Files, Finder,
  Explorer) comes from `navigator.platform` (`windowFileManager` in
  `src/mainview/platform.ts`).
- **Acting.** `folderActionChosen` (`src/mainview/folder-actions.ts`) is
  called first by the row's `onMenuChoice` in `RepositorySection.tsx` and
  by `WorkspaceMore`. Copy path is `store.copyWorktreePath`, which writes
  the listed path with `writeClipboard` and shows a toast. Open terminal
  here is `store.openTerminalIn`, as after a rebase that stopped on
  conflicts: it selects the worktree, so it is the one entry of the row's
  menu that does, shows the Workspace tab, and the shell takes the keyboard.
- **The capability.** `showInFileManager({ repository, worktree })` on the
  `Engine` contract, answered by `src/bun/file-manager.ts`. Like
  `openInEditor`, it acts only on a worktree `findListedWorktree` finds
  listed, with its folder there. `fileManagerCommand` builds `xdg-open`,
  `open`, or `explorer.exe` with the folder as one argument, and
  `startDetached` (shared with `openWebLink` in `src/bun/open-link.ts`)
  finds it on the PATH and starts it detached, never through a shell,
  without waiting, so `explorer.exe`'s exit code 1 is never read. The mock
  answers the same way and records the folders it showed (`shownFolders`).
  The phone does not offer it.

## App identity

What the built app is called, how it is told apart, and what it looks like.
None of it should have to change after a first release.

- **Name.** "Timber" everywhere a person sees it: the window title, the
  taskbar, the menu entry, and the installer (`linux-x64-Timber-Setup.tar.gz`
  on Linux, `Timber-Setup.exe`, packed as `win-x64-Timber-Setup.zip`, on
  Windows). It is `APP_NAME` in `src/shared/app-info.ts`.
- **Identifier.** `com.codingm8s.timber-app`, which is `APP_IDENTIFIER` in
  the same file. It is final. It names the folder the app installs to on
  Linux (see [installing the Linux build](#installing-the-linux-build)) and
  is what an update is matched by, so changing it would leave every install
  behind in its old folder. The app's own settings do not depend on it:
  they live in a folder named `timber-app` (see `src/bun/settings.ts`).
- **Version.** Written once, in `package.json`. `APP_VERSION` reads it from
  there, the build stamps it into the app through `electrobun.config.ts`,
  and the `Engine` contract answers it as `appInfo()`. The import is a
  default import on purpose: Electrobun 2.0.6 does not run its configuration
  as Bun would, and with a named import from JSON it stamped its own default,
  0.1.0, without a word.
- **About.** A section of the Settings dialog, among the app's own sections.
  It shows the app's version and the Timber in use, with where it came
  from (bundled with the app, chosen in Settings, found on PATH, or the
  development override) and its path, or says that Timber is missing, too
  old, or could not be looked for (`src/mainview/about-format.ts`). It also
  names the licenses below, Timber's among them: its `LICENSE` and
  `THIRD_PARTY_NOTICES.txt` ship in the app's `timber` folder.
  It ends with Uninstall; see
  [uninstalling from the app](#uninstalling-from-the-app).
- **Icons.** `icons/` holds them, all made from
  `src/mainview/assets/logo.png` by `bun run icons`
  (`scripts/make-icons.ts`, which needs ImageMagick 7): `icon.png` at 512
  pixels for Linux, `icon.ico` with seven sizes from 16 to 256 for Windows,
  and `icon.iconset` with the ten pictures macOS asks for. The logo is 256
  pixels square, so everything above that is scaled up and looks soft. A
  larger logo and another run sharpen them. On Windows, Electrobun 2.0.6
  gives the window no icon (its `setWindowIcon` is empty there), so the
  main process loads the shipped `Resources\app.ico` and sets it on the
  window with `WM_SETICON` (`src/bun/window-icon.ts`).
- **Fonts.** Geist and Geist Mono are built in, as one variable WOFF2 file
  each in `src/mainview/assets/fonts/`, taken from version 1.9.2 of the
  `geist` package on npm. `styles.css` declares them with `@font-face`, and
  Vite copies them into the build, so text looks the same on every platform
  and nothing is fetched from the network.
- **Licenses.** `licenses/` holds the SIL Open Font License of the fonts,
  the notices of the palettes that built-in themes use, the MIT licenses of
  node-pty and of the ConPTY it ships (Windows only), of CodeMirror and
  the packages it uses, of Material Icon Theme, whose icons the Files
  panel shows, the ISC license of Lucide, whose axe the Chops rail button
  shows (`lucide.txt`), and the notice for
  the logo, which is copyright Coding-M8s with all rights
  reserved and is not covered by the MIT license of the code, and
  `sounds.txt`, the source and license of each recorded sound in `sounds/`,
  which keep their own licenses (CC0 and the Pixabay Content License). The build
  copies the folder into the app, to `Resources/app/licenses`.

## Installing the Linux build

`bun run build` does not produce an app that runs in place. Its output in
`build/stable-linux-x64/Timber/` is an installer: Electrobun's self-extractor
in `bin/launcher`, the app as a compressed archive in `Resources/`, and the
menu entry template `Timber.desktop`. `artifacts/` holds the same installer
packed as `linux-x64-Timber-Setup.tar.gz`, plus the update bundles. To run
the app from the checkout without installing it, use `bun run dev`.

Running `bin/launcher` installs without asking. With Electrobun 2.0.6 it
writes, under the user's home folder (with `XDG_DATA_HOME` set, that folder
replaces `~/.local/share` below; the desktop shortcut stays in `~/Desktop`):

- `~/.local/share/com.codingm8s.timber-app/stable/app/`: the app itself. The
  folder name is `app.identifier` and the channel from `electrobun.config.ts`.
  The identifier is final (see [app identity](#app-identity)): changing it
  would install to a new folder and leave the old one behind. A build from
  before issue 27 installed to `com.codingm8s.timber`, and its own
  `uninstall` removes it.
- `~/.local/share/com.codingm8s.timber-app/stable/uninstall`, with
  `.electrobun-uninstall.json` beside it recording the entries below, and a
  `self-extraction/` folder of install state.
- `~/.local/share/applications/Timber.desktop`: the menu entry. The
  installer also refreshes `mimeinfo.cache` in that folder.
- `~/Desktop/Timber.desktop`: a copy of the menu entry as a desktop
  shortcut. The installer then asks `gio` to mark it trusted, which some
  desktops do not support.

Both entries point at the installed launcher. The build copies
`icons/icon.png` to `app/Resources/appIcon.png`, and both entries name it by
its absolute path as `Icon=`. Their `Comment=` is `app.description`.

**Installing over a running app.** Tried on 2026-12-15 (issue 903), with
`HOME` and the `XDG_*` folders pointed at a scratch folder and the stable
build of that day: the first `bin/launcher` installed and started the app.
Running it again while that app ran renamed `app` to `app.previous`, deleted
it, installed fresh, and started the new build, while the old one kept
running from the deleted folder (its `/proc/<pid>/exe` ended in
`app.previous/bin/bun (deleted)`). Neither wrote `sessions.json` while it
ran; on SIGTERM the old one wrote it, and the new one, quit later, wrote it
again over that. So before issue 903 both opened the sessions of the last
clean quit, and whichever quit last decided what the next launch opened.
Now the old copy has saved what runs within a few seconds, the new one is a
guest until the old one quits, and then it shows the old one's sessions
(see *One copy owns it* under "After a restart"). Agent sessions were not
opened in that run: the window was not driven.

**The desktop shortcut.** Electrobun 2.0.6 has no setting to skip it, and
neither does the configuration of 2.0.7-beta.24, the latest on 2026-11-16.
The extractor makes it when `~/Desktop` exists, and skips it when that
folder is missing. It looks only at `~/Desktop` and ignores
`XDG_DESKTOP_DIR`, so a desktop folder under another name gets no shortcut.
Deleting the shortcut is safe, but running the installer again puts it back.
Whether an update does too was not tried. The shortcut is accepted for now,
and is listed under
[open decisions](#open-decisions) to look at again before a first release.

**Removing it.** The easy way is Settings, About, Uninstall, which runs the
uninstaller below with both arguments and then quits; see
[uninstalling from the app](#uninstalling-from-the-app). The uninstaller
also works by hand, which is the way when the app does not start.
`~/.local/share/com.codingm8s.timber-app/stable/uninstall
--quiet` removes the app folder, both entries, and the install records.
It keeps what the app wrote while running, on purpose: in Electrobun's
uninstaller `--quiet` means "App", the choice that keeps a person's data.
Adding `--delete-data`, after `--quiet` and nowhere else, means "App and
Data" and removes that too. Without arguments the uninstaller asks, with
the same two choices and Cancel; that was not run.

**What uninstalling leaves behind.** After `uninstall --quiet`, once the app
has been started at least once:

- `~/.local/share/com.codingm8s.timber-app/stable/WebKit`: the web data of
  the window (a cookie store and storage folders, 16K to 20K after a short
  run). The app keeps nothing of its own there.
- `~/.cache/com.codingm8s.timber-app/stable`: the web cache (20K after a
  short run).

`uninstall --quiet --delete-data` removes both, together with the app. When
the app is already gone and the uninstaller with it, delete the two folders
by hand: `rm -r ~/.local/share/com.codingm8s.timber-app
~/.cache/com.codingm8s.timber-app`. That also removes the same folders of
the `dev` channel, which the development commands write.

Neither way touches these, which belong to no install:

- `~/.config/timber-app/`: the [saved repository list](#saved-repository-list)
  and the app's other settings. It is not under a folder Electrobun manages,
  so a later install finds the same repositories. Delete the folder to
  forget them, or tick the box when uninstalling from the app.
- Timber's own configuration and state, and the caches of other tools the
  app used (Mesa's shader cache, for one). They are not the app's.

**The decision (issue 74).** The app offers its own uninstall, which removes
the web data and cache too, because nothing in them is worth keeping. What
`uninstall --quiet` does by hand stays as Electrobun made it: Electrobun
2.0.6 has no setting for what `--quiet` removes or for extra paths to clean,
and says so in its "Uninstalling" guide; `--delete-data` is its answer, so
nothing is asked of upstream. With `XDG_DATA_HOME`, `XDG_CACHE_HOME`, or `XDG_STATE_HOME` set at
install time, the installer records them and the uninstaller removes from
those folders; that was read in the guide and not run. Neither was the
third folder `--delete-data` covers, for logs under `~/.local/state`, which
this app never made.

## Uninstalling from the app

Settings, About ends with Uninstall, so removing the app does not take
knowing a path and two arguments.

- **The app removes nothing of the install itself.** Electrobun's installer
  leaves an uninstaller beside the app, with a record of what it installed
  (`.electrobun-uninstall.json`). The main process runs that uninstaller as
  an executable plus the arguments `--quiet --delete-data`
  (`src/bun/uninstall.ts`), never through a shell, and stops it after a
  minute. So the app, both entries, the web data, and the cache go by
  Electrobun's own rules.
- **Two steps, and the command shows first.** "Uninstall Timber" removes
  nothing. It opens, in place, the list of what is there to remove, the
  command as it will run, and the two buttons, with focus on Cancel.
  "Uninstall and quit" runs it. The Settings dialog cannot be closed while
  it runs.
- **The plan is read, not assumed.** `Engine.uninstallPlan()` answers the
  uninstaller's command and the folders and files that exist now, taken
  from the install record (`src/shared/uninstall.ts`). Reading it changes
  nothing.
- **Only an installed copy on Linux.** The app counts as installed when it
  runs from `<folder>/app/bin/` with `uninstall` and a readable record in
  that folder. A copy started with `bun run dev` or `bun run start` says it
  was not installed and where it runs from, and has no button. Windows and
  macOS say that this is built for Linux only so far.
- **Status hooks stay.** Entries the app added to an agent's own file, and
  OpenCode's plugin (see [status hooks](#status-hooks)), are not taken out
  on uninstall: take them out first with Remove in Settings, Agents. Left
  behind, they do nothing outside the app's sessions; the plugin needs no
  script, so it has no missing command either.
- **The settings are the app's own to delete.** The uninstaller does not
  know `~/.config/timber-app/`. A box, off at first, asks to forget the
  saved repository list and settings too. Then, after the uninstaller ended
  well, the main process deletes the settings file, a kept damaged copy,
  and leftover temporary files, and the folder when nothing else is in it
  (`removeSettings` in `src/bun/settings.ts`). The sessions saved for the
  next launch (`sessions.json`, see "After a restart" under
  [terminal sessions](#terminal-sessions)) go first, with their damaged
  copy and temporary files, and nothing is saved at the quit that follows. From then on the settings
  holder refuses every save, so nothing writes the file back before the
  app quits: the window's size, for one, is saved on quit. A failed
  uninstaller leaves the settings alone.
- **Then the app quits.** Agreeing to uninstall is agreeing to quit: every
  terminal ends without the usual question, and the confirmation says how
  many run. When the settings were to go and could not, the app stays open
  to say so, names the folder, and offers Quit.
- **A failure is shown.** An uninstaller that ends badly, or cannot start,
  shows its exit code and what it printed, and the buttons work again.
- **Never touched:** repositories, worktrees, Timber, and Timber's own
  configuration. No Git or Timber command runs.
- **In the browser build** the mock engine describes an installed copy and
  acts the removal out without removing anything or quitting. In the
  browser console, `timberMock.endUninstalls("fails")`, `("keeps-settings")`,
  or `("unavailable")` acts out the other endings.

See the issue 74 runs under [what has been verified](verification.md).

## Display server on Linux

The window is an X11 window on every Linux session, and on Wayland it runs
through XWayland. This comes from Electrobun, not from this app: the native
wrapper's `initializeGTK()` calls `setenv("GDK_BACKEND", "x11", 1)` just
before `gtk_init`, with overwrite on. The rest of the wrapper is built on
X11 too (`XInitThreads`, its own X11 windows, global shortcuts through an
X11 display, `gdk_x11_*` calls).

- `GDK_BACKEND=wayland` is not honoured. It is replaced before GTK reads it.
- XWayland is a requirement on Wayland. Without an X display the app stops
  with `cannot open display` and exit code 1. There is no Wayland fallback.
- Electrobun 2.0.6 and the 2.0.7 betas behave the same, both the WebKitGTK
  and the CEF wrapper. A native Wayland window needs a change upstream,
  tracked in
  [blackboardsh/electrobun#568](https://github.com/blackboardsh/electrobun/issues/568).
  Reports there say XWayland costs sharpness with fractional scaling and
  smooth resizing at high resolutions and refresh rates. Neither was seen
  here, and neither was looked for.
- Where the compositor leaves scaling to X11 windows, a fractional monitor
  scale does not reach the app, and everything is drawn too small. The zoom
  in Settings makes up for it (see [interface zoom](#interface-zoom)).

See the issue 63 run under [what has been verified](verification.md).

### WebKitGTK's DMA-BUF renderer

Settings, Rendering has a "DMA-BUF renderer" choice: Auto, On, or Off. It
decides whether WebKitGTK hands frames to the window through DMA-BUF (its
default) or copies them through shared memory, by setting
`WEBKIT_DISABLE_DMABUF_RENDERER=1` for Off. Which is smoother depends on the
machine: on one with Intel graphics only, DMA-BUF lagged and Off was smooth;
on one with Intel and NVIDIA graphics, Off was choppy and DMA-BUF was smooth.

- Auto turns it off only when every render node in `/sys/class/drm` is
  Intel (vendor `0x8086`), and otherwise leaves WebKitGTK's default. That
  rule comes from those two machines only (`autoDmabuf` in
  `src/shared/rendering.ts`).
- WebKitGTK reads the variable once, when it starts, so the main process
  decides first thing: `src/bun/webkit-rendering-setup.ts` is the first
  import of `src/bun/index.ts`. It reads the saved choice from the settings
  file synchronously, and a missing or damaged file gives Auto.
- The variable has to reach the C environment, where WebKitGTK calls
  `getenv`. Bun keeps `process.env` apart from it, so
  `src/bun/webkit-rendering.ts` calls libc `setenv` through `bun:ffi`.
  WebKitGTK's web processes inherit it; terminals and agents the app starts
  get `process.env`, so they do not.
- A value of `WEBKIT_DISABLE_DMABUF_RENDERER` set before the app starts wins
  over the setting, so either renderer can still be tried from a terminal.
- `appInfo` reports what was decided for this run, and Settings says it.
  After a change it offers to restart the app (see
  [settings that need a restart](#settings-that-need-a-restart)), and the
  hint asks for a restart until then.

### WebKitGTK's GPU compositing

Settings, Rendering has a second group, Compositing, with one switch:
"Composite with the graphics card", on by default (preference
`compositing`). Off sets `WEBKIT_DISABLE_COMPOSITING_MODE=1`, so WebKitGTK
draws the page in one piece, without the layers that scroll on their own
thread. It is a way out for issue 902: after a repository was expanded, the
sidebar's picture lagged behind where its rows were, so a click, a hover
mark, or a tooltip landed on a row other than the one drawn under the
pointer. Whether it helps there is not measured yet (see
docs/verification.md under issue 902). The cost is drawing without the
graphics card, which may make scrolling and busy terminals slower, so it is
not the default.

- It is decided with the DMA-BUF renderer, by the same code and at the same
  moment (`decideRendering` in `src/shared/rendering.ts`,
  `setUpRendering` in `src/bun/webkit-rendering.ts`), and reaches the C
  environment the same way.
- A value of `WEBKIT_DISABLE_COMPOSITING_MODE` set before the app starts
  wins over the switch. As WebKitGTK reads it, any value but "0" turns
  compositing off.
- `appInfo` reports it in `rendering.compositing`, and the switch's hint
  says what this run uses and why.
- What is known of the cause, and what is not, is in docs/verification.md
  under issue 902. It was seen in WebKitGTK, not in Chrome, and nothing in
  the app's own code moves rows after they are drawn.

### The GLXBadWindow line at start

Each start seen so far on Linux (Pop!_OS 24.04 under XWayland and Xephyr,
and Omarchy under XWayland) logs one `X11 Error: GLXBadWindow`, with code
168 or 170. It is harmless, and the app does nothing about it. The codes
are the same error: GLXBadWindow is GLX error 12, and the code is the X
server's GLX error base plus 12. The base was 156 on Pop!_OS's XWayland and
158 in Xephyr, and Omarchy's XWayland logged 170 (a base of 158, not read
with `xdpyinfo` there), so the code follows the server, not whether it is
XWayland or Xephyr. The issue 66 runs fit this: 168 under Xwayland 23.2,
and 170 under Xwayland 24.1 and under Xorg.

- While Electrobun creates the web view, WebKitGTK disposes a GTK widget,
  and GTK destroys its X window. Later, from the main loop, GTK frees a
  window's GL drawable with `glXDestroyWindow` inside an error trap it
  ignores. Most likely that drawable belonged to the destroyed window (not
  traced), so the X server answers GLXBadWindow.
- WebKitGTK's DMABUF renderer is the likely owner of that drawable. On
  Omarchy, three starts with `WEBKIT_DISABLE_DMABUF_RENDERER=1` had no line
  and three without had one (see the issue 28 run on Omarchy and the issue
  64 run under [what has been verified](verification.md)).
- GTK's trap drops that late error only while GDK's own X error handler is
  installed. Electrobun's `initializeGTK()` replaces it right after
  `gtk_init` with one that prints every error except BadWindow and
  BadDrawable and then carries on, so the trapped error is printed.
- Nothing else follows from it: the request was a cleanup that GTK
  expects may fail, the window draws, and clicks and keys worked in the
  issue 28 Xephyr run with the line present.
- Not done in the app. There are three ways to hide the line, and none is
  worth it. Putting GDK's handler back through Bun FFI would make any other
  X error end the app, since GDK's handler exits on errors no trap expects.
  `GDK_SYNCHRONIZE=1` makes every X request a round trip.
  Turning the DMA-BUF renderer off hides it too, but that is chosen for
  smoothness, not for this line (see
  [WebKitGTK's DMA-BUF renderer](#webkitgtks-dma-buf-renderer)).
- Reported upstream as
  [blackboardsh/electrobun#618](https://github.com/blackboardsh/electrobun/issues/618),
  with a fix proposed in
  [blackboardsh/electrobun#619](https://github.com/blackboardsh/electrobun/pull/619):
  the handler skips GLXBadWindow and GLXBadDrawable too, using the GLX
  error base read once after `gtk_init`. Separately,
  [blackboardsh/electrobun#593](https://github.com/blackboardsh/electrobun/pull/593)
  would let WebKitGTK windows open natively on Wayland. With it there is no
  X connection on a Wayland session, so the line would go away there and
  stay only in a real X11 session.
- Electrobun's contribution notes say outside pull requests may wait, or be
  closed without explanation, so the line may stay for a while. Carrying
  our own Electrobun build is not worth it for a harmless log line.

This covers only this line, a GLXBadWindow from `X_GLXDestroyWindow`. Any
other `X11 Error:` line is not explained by it. See the issue 64 run under
[what has been verified](verification.md).

## Milestones

1. **Sidebar, read-only (this scaffold).** Repositories and the worktrees
   Timber lists, with branch status: commits to push and pull, never
   published, upstream deleted, modified and untracked counts.
2. **Sessions.** Agent and terminal panes. Each is a pseudo-terminal owned by
   the main process (`Bun.Terminal`), rendered by xterm.js. Several per
   worktree, and hidden panes keep running. Built: several terminals and
   agents per worktree (see [terminal sessions](#terminal-sessions) and
   [agent sessions](#agent-sessions)).
3. **Timber actions.** New and open, rebase with a base picker, done with the
   safe and "delete anyway" confirmations.
4. **Changes.** Diff against the base, the last commit, or a backup.
   The working tree against the index and the last commit is built (see
   [the Changes view](#the-changes-view)).
5. **Settings.** Editor, agents, scripts, layout. Built: layout, editor,
   agents, and Timber's settings, edited and saved through Timber's
   settings commands (issue 22).
6. **Background refresh.** File watching per worktree and periodic fetch.
   Built: watching the Git metadata and checking the selected worktree (see
   [watching for changes](#watching-for-changes)), and fetching with
   force-push detection, which compares the remote-tracking refs before and
   after each fetch instead of reading their reflogs (see
   [fetching](#fetching)).

## Updating the app

An installed app updates itself from the app's GitHub releases, with
Electrobun's updater (`src/bun/app-updates.ts`, issue 32).

- **Where it looks.** `release.baseUrl` in `electrobun.config.ts` is
  `https://github.com/Coding-M8s/timber-app/releases/latest/download`, and
  the build stamps it into the app's `Resources/version.json`. The updater
  asks for `<baseUrl>/stable-<os>-x64-update.json`, then for the bundle's
  checksum, `stable-<os>-x64-checksum.json`, and the bundle the manifest
  names, `stable-<os>-x64-Timber.tar.zst`. GitHub serves the files of the newest
  published release that is not a pre-release under `latest/download`, so a
  draft is never offered and a pre-release never either. The updater adds a
  `?<random hex>` to each address; GitHub ignores it (tried with a public
  release asset on 2026-11-21). The release workflow attaches the six files
  (see [releasing](releasing.md)).
- **What counts as newer.** The manifest's `hash`, a build's own, differs
  from the running app's. Any other published build is offered, so
  publishing an older version would offer that one.
- **Whole bundles.** `generatePatch` is false: every update downloads the
  whole bundle, about 90 MB on Linux. Delta patches need the previous
  release at build time and can come later.
- **When it looks.** 30 seconds after start, so it never competes with the
  first listing, then every six hours, and when the person presses "Check
  for updates" in Settings, About. One look at a time; a second request
  shares it. A newer release is downloaded at once, and checked against the
  manifest's SHA-256 by Electrobun before it counts as ready. A look that
  finds nothing new, or fails, while an update is ready keeps it ready and
  says nothing, so the banner and an open question stay.
- **Nothing installs by itself.** A downloaded update waits for "Restart to
  update". `Engine.installAppUpdate` refuses while sessions run unless the
  request says the person agreed (`endSessions`), so the rule holds in the
  main process, not only in the window. Then `QuitGuard.confirmWith` saves
  which sessions run, ends them, and calls Electrobun's `applyUpdate`, which
  asks before quitting like any quit (the guard now says yes), starts its
  helper, and quits. The helper swaps the new app in once the old one is
  gone and starts it (read in Electrobun's source, not run yet); the saved sessions come back then (see "After a
  restart" under [terminal sessions](#terminal-sessions)). On Windows the
  helper runs as a scheduled task, which Electrobun creates.
- **Failure leaves the installed app.** The download is unpacked and
  checked beside the installed app, under its channel folder, and the swap
  happens only after the app quit, with a rollback in Electrobun's helper.
  That is read in Electrobun 2.0.6's `Updater.ts` and its helper's
  messages, not run: an interrupted download or swap has not been tried.
  A look or download that fails, offline for one, becomes the state
  `failed` with the reason, shown only in Settings, About: no dialog, no
  banner. When `applyUpdate` does not get as far as quitting, the window
  says so and asks to quit and start again; by then the sessions have
  ended and the app's watchers have stopped, as for any quit.
- **Copies that cannot update.** The `dev` channel (`bun run dev`, `bun run
  start`) and a build without `baseUrl` answer `unavailable`, and About says
  why without a button.
- **What has been verified.** The pure parts and the store are tested with
  a stand-in updater and the mock engine (`tests/app-updates.test.ts`,
  `tests/app-update-view.test.tsx`, `tests/quit-guard.test.ts`). `bun run
  build` on Linux stamps the address into `version.json` and writes the
  three Linux files. An update from one installed release to the next has
  not been run on Linux or Windows yet: the first release that can update
  is the first one built with this address, and it needs a later one to
  update to.

## Open decisions

- **Kept sessions on macOS and Windows are not built.** Linux x64 only (issue
  171). macOS would find only the shell's process group when ending a session
  and nothing has been tried there; Windows has two unsolved problems with a
  named pipe and with an update replacing files a running host holds open
  (see [the decision record](decision-kept-sessions.md#platforms)). Settings
  says so there, and sessions run in the app as before.
- **Timber's machine interface is experimental.** The app spawns the
  `timber` executable and reads version 1 of its JSON records, which keeps the
  two releasable apart. Timber calls that interface experimental, so a new
  schema version means a change here.
- **The Timber that `listWorkflows` needs.** The app requires Timber 0.1.2,
  taken to be the next release, because `__app-config` and one-off workflows
  are on Timber's main branch but in no release yet. Until 0.1.2 is out, the
  app finds no Timber new enough, CI cannot install it, and a build of
  Timber's main branch still calls itself 0.1.1. If that release gets
  another number, change `REQUIRED_TIMBER_VERSION` in
  `src/shared/timber-version.ts`, its test, the line in
  [Finding Timber](#finding-timber), the README, and `TIMBER_VERSION` in the CI and release
  workflows together.
- **The Timber that pull requests need.** `__app-pr` is on Timber's main
  branch only. With Timber 0.1.2 every repository says "PRs unknown", with
  Timber's "unknown command" in the tooltip. The required version is not
  raised for it, because nothing else depends on it; raise it with the next
  Timber release, as for `listWorkflows` above.
- **The Timber that linked issues need.** The `issue` field of `ls --json`
  and `__app-issue` are on Timber's main branch only. With Timber 0.1.2 no
  issue shows at all, since its records have no `issue` field. Raise the
  required version with the next Timber release, as for pull requests.
- **The Timber that issue suggestions need.** `__app-issues` is on Timber's
  main branch only. With Timber 0.1.3 the New worktree dialog shows no
  suggestions, no opening list of the sprint's issues, and a quiet hint that
  they need a Timber built from its main branch, and the issues board says
  the same. Raise the required version
  with the next Timber release, and name it in the board's message.
- **The Timber that Start work needs.** `timber new --branch` and
  `--assign`, the record's `assignment`, and `assignedToMe` in
  `__app-issues` are on Timber's main branch only (Timber's issues 214 and
  215). With Timber 0.1.4, Start work fails with "This Timber does not know
  --assign" and creates nothing, and no card can tell whose an issue is,
  so every card keeps Start work and only Timber's refusal says whose
  the issue is.
  Raise `REQUIRED_TIMBER_VERSION` to the first release that has them, as
  for `listWorkflows` above.
- **The Timber that backups need.** `backup list --json`, `backup restore
  --result-file`, and `__app-backup delete` are on Timber's main branch
  only, which still calls itself 0.1.2. With released Timber 0.1.2 the
  section never shows (see [recovery backups](#recovery-backups)). When a
  Timber release has them, check for its version instead of reading the
  "unknown command" text.
- **The Timber that the Workflows group needs.** Saving named workflows
  through `__app-config apply` (Timber's issue 251, PR 252, commit 41e543c)
  is on Timber's main branch only, which still calls itself 0.2.0. The
  released 0.2.0, which `timber-pin.json` bundles and CI installs, refuses a
  draft that sets `workflows` ("workflows cannot be changed here"), and the
  group says a newer Timber is needed; every other group saves as before.
  The tests that save workflows through a real Timber skip with it. When a
  Timber release has it, raise `REQUIRED_TIMBER_VERSION` and
  `timber-pin.json` to it together, as for `listWorkflows` above.
- **Backups made by a rebase.** Timber makes backups only with `timber
  backup create`. An assisted rebase that makes one first is planned in
  Timber's issue 59. The section is called "Backups" until then.
- **Linux desktop shortcut.** Electrobun's installer adds one to `~/Desktop`
  without asking, and offers no way to turn that off (see
  [installing the Linux build](#installing-the-linux-build)). Accepted for
  now. Revisit before a first release.
- **A sharper logo.** The icons above 256 pixels are scaled up from a
  256 pixel logo (see [app identity](#app-identity)). They need a larger or
  vector original before a first release on macOS. The app's identity
  on macOS was checked in
  [issue 158's record](verification/158-app-identity-on-macos.md).

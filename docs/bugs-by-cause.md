# Bugs by cause

Every bug gets one `cause:` label when it is closed, and its issue says what
caused it and which test would have caught it ([closing a
bug](../CONTRIBUTING.md#closing-a-bug)). This page counts them, so the work
that would prevent the most bugs is a number, not a guess.

The labels are the source of truth. The tables below are a snapshot; recount
with:

```bash
gh issue list --repo Coding-M8s/timber-app --label bug --state all --limit 500 \
  --json labels --jq '[.[].labels[].name | select(startswith("cause: "))]
    | group_by(.) | map("\(.[0])\t\(length)") | .[]'
```

## The causes

| Label | Meaning |
|---|---|
| `cause: logic` | The code was wrong in one place: a rule, a check, or a value it got wrong or left out. |
| `cause: webview` | The system webview (WebKitGTK, WebView2, or Safari on iPhone) acted unlike Chrome, where the tests run. |
| `cause: mock drift` | A stand-in (the mock engine, a fake program, a plain shell in place of an agent) acted unlike the real thing, so the tests passed. |
| `cause: css` | Layout: overflow, wrapping, overlap, or sizes. |
| `cause: restart` | State lost or wrong after the app, a session, or a new build starts again. |
| `cause: platform` | An operating system acted unlike the one the code was written on, such as Windows and ConPTY. Not the same as the `area: platform` label, which says where a bug is. |
| `cause: shared state` | Two parts read or write the same state and get in each other's way. |
| `cause: not a defect` | Nothing the app shipped was wrong: a missing feature or a change filed as a bug, a fix only to the tests or their harness, or a bug already fixed. |

## Count, up to 2026-12-16

41 issues carried `bug`. Three were still open with no known cause and have
no label yet: #897, #900, and #906.

| Cause | Bugs |
|---|---|
| `cause: logic` | 12 |
| `cause: not a defect` | 8 |
| `cause: webview` | 5 |
| `cause: mock drift` | 4 |
| `cause: css` | 4 |
| `cause: restart` | 3 |
| `cause: platform` | 1 |
| `cause: shared state` | 1 |
| Total | 38 |

A test could have caught each of the 30 defects. The kind of test it would
have taken:

| Test that would have caught it | Bugs |
|---|---|
| Unit or window test over the mock engine | 12 |
| Browser test in headless Chrome | 6 |
| Real agent program, in a pseudo terminal or as recorded output | 4 |
| Desktop test of the built app, in WebKitGTK on Linux | 4 |
| Contract test against the real engine, Git, and Timber | 3 |
| Windows CI that blocks merging | 1 |

## Each bug, up to 2026-12-16

Newer bugs record this in their own issue instead.

| Bug | Cause | What caused it | Test that would have caught it |
|---|---|---|---|
| #96 | not a defect | Nothing handed `timber new` run in an app terminal back to the app; it was never built. | None: a missing feature. |
| #138 | shared state | The app's own `git diff` rewrote worktree indexes, the watcher saw a change, and the window read again in a loop. | Contract test on a real repository that a read leaves the index alone and raises no watcher event. |
| #141 | mock drift | Claude Code turns on mouse tracking and opens a clicked link itself, while the app opened it too. Tests used a plain shell. | Test with a program that tracks the mouse (`?1000h`), counting one open per Ctrl+click. |
| #149 | platform | Windows' ConPTY dropped the OSC 7501 probe answer, so agents never reported status. | Windows CI with a real ConPTY session and a program that probes like Claude Code. |
| #163 | not a defect | Tests assumed Linux paths, shell scripts, `/proc`, and file modes; the app itself was right. | None: the tests themselves. Windows CI that blocks merging keeps it from coming back. |
| #206 | css | `.session-controls` could shrink to zero, so its buttons drew over the last chip. | Browser test that measures a full row of chips for overlap. |
| #275 | logic | Saving Issue tracking rebuilt the `[jira]` table from the drawn fields only, deleting hand-set keys. | Unit test of the save with keys the dialog does not draw. |
| #327 | logic | Fetch ran nothing when no branch tracked a remote and still said "Fetched". | Contract test on a real repository with no remote. |
| #331 | logic | New worktree preselected the first agent without checking it was installed. | Window test with a missing agent. |
| #363 | logic | The handoff, reviews, and prompt chops still picked the first agent without the installed check. | Test of each caller on a PATH without that agent. |
| #387 | logic | The Jira API token field accepted the site address. | Unit test of the token check. |
| #403 | logic | Each diff hunk was colored alone, and PHP without `<?php` parses as HTML. | Unit test coloring a PHP hunk. |
| #416 | logic | Every background read set the busy flag, so the Changes list dimmed once a second. | Window test that repeated changes never mark the list busy. |
| #419 | logic | A chip kept the agent's name and exit mark after the agent exited to a shell. | Unit test of the chip's name and mark after the agent ends. |
| #421 | css | The tab row could grow past the workspace with a long file name. | Browser test that the tab row stays inside the workspace. |
| #440 | logic | Terminal links were found row by row, so a path that wrapped became a broken link. | Browser test with recorded agent output that wraps a path. |
| #535 | not a defect | Terminal links never looked a bare file name up; a feature. | None: a missing feature. |
| #536 | not a defect | Test runs left browser profiles and processes behind; a test harness chore. | None: the harness itself. |
| #554 | restart | After a restart, the sidebar row drew agent marks only from running sessions, not sleeping ones. | Window test that restarts and checks the row's marks. |
| #577 | webview | WebKitGTK passes a label click with `detail` 0, which the dialog read as a key press. | Desktop test in WebKitGTK, or a browser test sending `detail` 0. |
| #658 | css | Chips sat in one sideways-scrolling row, hidden in a narrow window. | Browser test in a narrow window. |
| #659 | logic | An agent row set up as `env VAR=... program` was read as the program `env`, so no session id was passed. | Unit test parsing an `env` command. |
| #677 | mock drift | Claude Code answered a refused usage read with an old cached copy and no stale flag. | Test fed recorded real output with an old `as_of`. |
| #697 | not a defect | The phone tests' tap helper measured and tapped in two steps while the page moved; a test harness race. | None: the harness itself. |
| #709 | mock drift | Claude Code and Codex draw in the normal screen, so a terminal shown again never nudged them to redraw. | Test with the real agents in a pseudo terminal. |
| #718 | logic | Resolve with AI started an agent itself, skipping `timber rebase --resolve` and its backup. | Contract test that resolving runs Timber's command before any agent. |
| #738 | css | The Generate button sat over the end of the commit message box. | Browser test that the button and the typed text do not overlap. |
| #761 | restart | Timber kept the conversation id from the start, so after `/clear` a restart opened the old one. | Unit test with a session file whose id changes. |
| #779 | not a defect | No setting chose the resolve handoff; a missing feature. | None: a missing feature. |
| #781 | logic | Arena started every agent and ignored `[agent] enabled`. | Store test with agents turned off. |
| #808 | webview | Safari on iPhone outside a home-screen app has no web push, so the switch looked broken. | Unit test of each push state with iPhone facts. |
| #859 | webview | Safari on iPhone zooms on a field under 16px, and the phone page's fields were smaller. | Browser test that every field is at least 16px. |
| #865 | mock drift | The phone sent text and Enter in one write, which real agents take as a paste. | Test with the real agents in a pseudo terminal. |
| #881 | not a defect | The `?` button was removed because nobody wanted it. | None: a product decision. |
| #884 | not a defect | Sessions saved by builds from before the #761 fix; the code was already right. | None: already fixed. |
| #889 | webview | WebKitGTK latched the wheel to the sidebar behind an open dialog. | Desktop test in WebKitGTK; headless Chrome does not latch. |
| #902 | webview | The wheel router's `scrollBy` made WebKitGTK draw the sidebar away from where the pointer acts. | Desktop test in WebKitGTK. |
| #903 | restart | `sessions.json` was written only at a clean quit, and two running copies each overwrote the other's, so a build installed over the running app lost sessions. | Desktop test that starts a second copy over the first. |

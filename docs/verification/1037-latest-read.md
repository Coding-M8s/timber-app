# One "latest read" module for the store's out-of-date answers (issue 1037)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine.

## Commands

- `bun run test tests/latest-read.test.ts tests/store.test.ts tests/arena-sessions.test.ts tests/backups-store.test.tsx tests/changes-view.test.ts tests/review-tabs.test.ts tests/file-viewer-module.test.ts tests/file-viewer.test.tsx tests/files-panel.test.tsx tests/file-marks-panel.test.tsx tests/ports-view.test.tsx tests/bots.test.ts tests/bots-panel.test.tsx tests/chops-panel.test.tsx tests/workflows-panel.test.tsx tests/agent-skill.test.ts tests/status-hooks-ui.test.tsx tests/zoom.test.ts tests/side-panel-order.test.ts tests/chop-order.test.tsx tests/plan-limits.test.tsx tests/agent-sign-in.test.tsx tests/agents.test.tsx tests/worktree-order-mock.test.ts tests/repository-agents.test.tsx tests/merge.test.ts tests/repository-reads.test.ts tests/changes-panel.test.tsx tests/review-tab-view.test.tsx tests/fetch-store.test.tsx tests/slack-items.test.ts tests/sidebar-icons-store.test.ts tests/port-addresses-store.test.ts tests/agent-worktrees-store.test.tsx tests/folder-actions-store.test.ts`:
  865 pass, 0 fail, across 35 files. Before the change the same files
  without tests/latest-read.test.ts gave 849 pass, 0 fail; no existing test
  was changed.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No
  introduced issues in 10 changed files" (38 complexity and 2 duplication
  findings inherited).

## What the tests check

- `tests/latest-read.test.ts`: under "newer read started", an old answer
  that arrives after a newer one is out of date, also before the newer one
  answers; an error from an out-of-date read is dropped while the latest
  read's error is current; a ticket taken for a write puts an older read out
  of date; keyed reads of other keys do not touch each other. Under "newer
  answer shown", an old answer after a newer one was shown is out of date,
  one that arrives first is current and so is the newer one, a newer read
  that failed leaves the older answer free to show, and an error older than
  a shown answer is dropped; `latest()` follows reads begun, not shown; a
  read of every key (the full list of repositories) is out of date for a
  key a newer single read showed, and once shown puts older single reads out
  of date; under "started" it puts every older keyed read out of date, and
  an older read of every key shown last does not undo a newer one. A Timber
  replaced in the middle of a read makes it out of date as
  "replaced" under both rules, a read begun after is current, and a read of
  every key in progress shows nothing.
- The store's existing tests for each moved site (reloads, backups, arenas,
  the Changes view, Review tabs, file tabs, folders, ports, bots, chops,
  workflows, preferences, agent looks, status hooks, the agent skill, zoom,
  side panel and chop order, repository and worktree order) pass unchanged.

## Not tried

- The full suite (CI runs it), a desktop build, Windows, macOS.

## Left as it was, and why

- The issue's side repair (the chops, workflows, bots, and folder reads
  sending their errors to `unheard`) is not made: the four are in
  `UNANSWERED_READS` (src/mainview/engine/unanswered-reads.ts, issue 802),
  so both engines answer a failure for them instead of throwing, and the
  folder listing cannot stay at `reading`. A catch in the store would never
  run.
- `reviewerReads` in store.ts stays: its number is kept in state
  (`suggested.reading`), so a form forgotten and made again drops an old
  answer, which a ticket beside the state would not do.
- The counters of answers heard (icons, tags, port addresses, default
  agents, group changes, app update states) follow another rule: a read is
  dropped when a save or a pushed state was heard while it ran.

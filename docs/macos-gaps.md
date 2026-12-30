# What is missing or untested on macOS

macOS is not supported yet, because there is no reliable way to test on it.
This is the to-do list for when there is. It holds what a change left out on
macOS, or shipped without trying it there, so nothing is forgotten.

- **Add a line** in the same pull request as the change that skips macOS: what
  does not work or was not tried, and where in the code or docs to start.
- **Remove a line** in the pull request that builds it and tests it on a real
  Mac, or, for something only untested, once the test passed and is recorded in
  [docs/verification](verification/README.md).
- No GitHub issue is needed for a line here. On Windows, something missing or
  broken does get one, and something only untried goes in
  [the Windows list](windows-gaps.md); see [AGENTS.md](../AGENTS.md).

The first lines were collected from the code and docs on 2026-12-29, not on a
Mac, and there may be more.

## Not built

| What | Where to start |
| --- | --- |
| A macOS release | [Releasing](releasing.md) |
| Sessions that keep running after Timber quits | [What it would take](decision-kept-sessions.md#platforms), `src/bun/host-paths.ts` |
| Recognizing an agent typed into a terminal, and bringing it back after a restart | `src/bun/foreground.ts` reads `/proc` |
| Sleep, and coming back after a quit, for a workflow's own agent and an arena attempt; Arena's Keep while the winner's agent is open | Same reading of `/proc` |
| Ports used by sessions, and clashes between them | `src/bun/ports.ts`, `src/bun/session-ports.ts` |
| Telling whether a `timber crew ask` is still waited for | `src/bun/crew-waiting.ts` |
| Restart from inside the app (offered today only for settings that apply to Linux) | `src/bun/restart.ts` |
| Uninstall from inside the app | `src/bun/uninstall.ts` |
| Relying on file events alone: the periodic check always stays on | `src/bun/local-file-system.ts` |

## Built, not tried

| What | Where to start |
| --- | --- |
| `timber crew` commands and their session folder | `src/bun/crew.ts`; Timber's contract says only Linux was tested |
| Status hooks for agents | [Status hooks](architecture.md#status-hooks) |
| Opening a review link by clicking it | [Design](design.md) |
| Chop editing off until the saved preferences are read | `chopEditBlockedReason` in `src/mainview/chop-format.ts`; `tests/chops-unread-browser.test.ts` |
| HTTPS for the phone through the Tailscale app | `src/bun/tailscale.ts` |
| Selecting several changed files (issue 1606) with Cmd+click, Shift+click, and Cmd+A, and Ctrl+click opening the menu | `selectBy` and `selectionKey` in `src/mainview/changes-selection.ts` |
| Pictures in diffs, on the desktop and on a paired phone (issue 1528) | [Design](design.md), `src/mainview/components/DiffImages.tsx` |
| Merging a plan's pull requests by itself (issue 1554): the built app merging, rebasing, and pushing | `src/bun/auto-merge.ts`, [Design](design.md) |
| Worktrees grouped by tag in the sidebar (issue 1526): dragging, Alt+Up and Alt+Down, and a paired phone | `src/shared/row-blocks.ts`, [Design](design.md) |
| Recording the README's demo | `scripts/record-readme-demo.ts` |
| The Containers view (issue 1619), with Docker Desktop | `src/bun/containers.ts`, `src/bun/docker.ts` |
| Starting, stopping, restarting, and removing containers (issue 1620), with Docker Desktop | `src/bun/containers.ts`, `src/mainview/components/ContainerActionDialog.tsx` |
| The menu of a branch in the Changes view (issue 1613): a right-click, a Control-click, Copy name, and Open in worktree | `src/mainview/components/FactsSection.tsx`, `src/mainview/branch-menu-format.ts` |
| The Changes view's Remotes section (issue 1618): its menus, Open in worktree, and Open in browser | `src/mainview/components/RemotesSection.tsx`, `src/mainview/remote-menu-format.ts` |
| A phone's start of a session or chop refused for a worktree that is being removed (issue 1623) | `src/bun/phone-handlers.ts`, `src/bun/phone-crew.ts`, `run` in `src/bun/chops.ts` |
| Dialogs fitting their content (issue 1485), in WKWebView: the grid layout, the sticky title, and a sized dialog | `src/mainview/components/OperationDialog.css` |
| The sidebar's tag filters (issue 1636): ticking tags in the Filters menu, the ticks staying after a restart, and the menu scrolling in a short window with many tags | `src/shared/sidebar-filters.ts`, `src/mainview/components/WorktreeMenu.tsx` |

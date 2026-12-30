# What has not been tried on Windows

These parts of the app should work on Windows, but nobody has tried them
there. Work through them when you have a Windows machine at hand.

What is known to be missing or broken is not here. It has an issue with the
[`windows` label](https://github.com/Coding-M8s/timber-app/issues?q=is%3Aissue+is%3Aopen+label%3Awindows).

- **Add a line** in the same pull request as the change that was not tried on
  Windows: what to try, and where in the code or docs to start. Name the tests
  that skip Windows too.
- **Read the list when you work on a `windows` issue.** Try the lines near your
  change while you are on Windows, and update the list in the same pull
  request.
- **It works:** record the result in [docs/verification](verification/README.md)
  and remove the line. When only part of it was tried, leave the rest.
- **It fails:** open an issue with the `windows` label that says what you saw,
  and remove the line.
- Docs, tests, CI, and developer scripts do not belong here. See
  [AGENTS.md](../AGENTS.md) for the whole rule.

## To try

| What to try | Where to start |
| --- | --- |
| Worktrees grouped by tag in the sidebar (issue 1526): pinned rows first; dragging a row, and Alt+Up and Alt+Down, staying inside its group; changing a tag on the desktop or a paired phone, and the row moving on both | `src/shared/row-blocks.ts`, [Design](design.md) |
| Pictures in diffs (issue 1528): a changed picture in an Uncommitted, Base, and commit diff, and on a paired phone | `src/mainview/components/DiffImages.tsx`. Skipped on Windows: the real repository suite of `tests/diff-images.test.ts`, which only needs a symbolic link for one case, and `tests/diff-images-browser.test.ts` |
| Selecting several changed files (issue 1606) with Ctrl+click, Shift+click, Ctrl+Space, and Ctrl+A, and their right-click menu | `src/mainview/changes-selection.ts`, `src/mainview/components/ChangesFileMenu.tsx`. Skipped on Windows: `tests/changes-selection-browser.test.ts` |
| Merging a plan's pull requests by itself (issue 1554): with "Merge when ready" ticked, the built app merging several, one of them after a rebase and push | `src/bun/auto-merge.ts`. Skipped on Windows: the `gh` suite of `tests/auto-merge-machine.test.ts` |
| Chop editing staying off until the saved preferences are read (issue 1585), in the chops panel and in Settings, Chops | `chopEditBlockedReason` in `src/mainview/chop-format.ts`. Skipped on Windows: `tests/chops-unread-browser.test.ts` |
| Mass-merge from a paired phone (issue 1549, pull request 1634): planning, starting, stopping, continuing, and approving, with the repository paths the phone sends back | Skipped on Windows: `tests/phone-landing-rules.test.ts`, one press on the phone and one in the window at once |
| Finishing a mass-merge closing each landed branch's pull request, with its comment (issue 1552, pull request 1625) | `closeWithGh` in `src/bun/landing-close.ts`. Skipped on Windows: `tests/landing-close.test.ts`, whose stand-in `gh` is a shell script |
| The Containers view (issue 1619) with Docker Desktop: Ctrl+Shift+H, a port's button, a row's menu, and Expected staying after a restart. How it matches paths is issue 1641 | `src/mainview/components/ContainersPanel.tsx`, `src/bun/containers.ts`. Skipped on Windows: `tests/containers-browser.test.ts` |
| Starting, stopping, restarting, and removing one container, and Start all and Stop all of a worktree (issue 1620), with Docker Desktop. Those in no worktree all at once are off there until issue 1644 | `src/bun/docker.ts`, `src/mainview/components/ContainerActionDialog.tsx`. Skipped on Windows: `tests/containers-browser.test.ts` |
| The menu of a branch in the Changes view's Branches section (issue 1613): a click, a right-click, Shift+F10, and the menu key; Copy name; and Open in worktree filling in New worktree | `src/mainview/components/FactsSection.tsx`, `src/mainview/branch-menu-format.ts`. Skipped on Windows: `tests/branch-menu-browser.test.ts` |
| A phone's new session, woken session, and chop refused for a worktree that waits to be removed or is being removed (issue 1623): each says so and starts nothing | `src/bun/phone-handlers.ts`, `src/bun/phone-crew.ts`, `run` in `src/bun/chops.ts` |
| Dialogs fitting their content (issue 1485): a long Discard, Done, and Clean up merged in a tall and a short window, and a paused rebase's conflicts | `src/mainview/components/OperationDialog.css`. Skipped on Windows: `tests/dialog-fit-browser.test.ts` |
| The sidebar's tag filters (issue 1636): ticking tags in the Filters menu, the ticks staying after a restart, and the menu scrolling in a short window with many tags | `src/shared/sidebar-filters.ts`, `src/mainview/components/WorktreeMenu.tsx`. Skipped on Windows: `tests/sidebar-filter-menu-browser.test.ts` |
| Force push held back from the default branch with no `origin/HEAD` (issue 1626): in the built app, a diverged `main` gets none before a fetch, and after Fetch now only when the remote's default is another branch | `askDefault` in `src/bun/fetcher.ts`. Skipped on Windows: `tests/force-push.test.ts` |
| The Changes view's Remotes section (issue 1618): folding and the filter, a remote's and a branch's menu, and Open in worktree switching to a worktree, among them one made in a terminal since the list was read | `src/mainview/components/RemotesSection.tsx`, `src/shared/remote-branches.ts`. Skipped on Windows: `tests/remotes-section-browser.test.ts` |
| Pull in Rebase's place with no `origin/HEAD` (issue 1668): in the built app, the primary checkout on the remote's default branch offers Rebase before a fetch and Pull after Fetch now | `readFallbackBase` in `src/bun/repository-reader.ts`, `askDefault` in `src/bun/fetcher.ts` |

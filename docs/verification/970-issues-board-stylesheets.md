# The issues board and issue details in their own files (issue 970)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Chrome, against the
mock engine.

## What moved

The `components` block of `src/mainview/styles.css` is gone. `styles.css` now
holds only the layer order, the imports, the fonts, the tokens, and the resets.

The issues board's and issue details' rules left the block for one file per
component that draws them:

- `components/IssuesBoard.css`: the board's row in the sidebar, its header,
  summary, pickers, toggles, Tracker field, body, move note, and its quiet and
  loading states. QuickFiltersBar and CustomFiltersMenu draw their buttons
  with its `.board-toggle`.
- `components/NewIssueDialog.css`: `new-issue-*`.
- `components/QuickFiltersBar.css`: `quick-*`. The rules
  `.quick-label .field-input, .quick-milestone .field-input` and their `.on`
  pair stay grouped here, so MilestoneSelect, which the issue's Touches list
  names, has no file of its own: its only rules are half of those groups, and
  splitting them would repeat each block.
- `components/CustomFiltersMenu.css`: `board-filters-*`.
- `components/IssueViews.css`: the columns, cards, and List, the column a
  dragged card is over (`.board-columns.dragging`, `.board-column.dropping`,
  drawn by IssueViews.tsx), and what a List row changes in an issue's parts
  (`.issue-row-milestone .issue-milestone`, `.issue-row .label-chips*`).
- `components/BoardDrag.css`: the drop hint, `.board-drop-command,
  .move-menu-command` (kept grouped), and the drag ghost.
- `components/MoveMenu.css`: `move-menu-*`.
- `components/IssueDetailsPanel.css`: `issue-details*`, `.issue-details
  .markdown-body`, and the comments.
- `components/IssueParts.css`: the assignee (with `.issue-assignee-name,
  .issue-details-field-value`, kept grouped), `.person-initials`, the
  milestone, the priority, and the label chips.
- `components/AssigneeMenu.css`: the block's lines from `.assignee-menu-anchor`
  to `.issue-card-assign-me-mark`, as one slice: the assignee and field
  buttons, the later `.issue-details-field` rule that overrides their padding
  and color, the menu (which FieldMenu draws too), and Assign to me.

The 720px media query split in two, the one edit that is not a plain move:
`.board-body` went to the end of `IssuesBoard.css`, and `.board-columns` and
`.board-cards` to the end of `IssueViews.css`, each after its own base rule. Each half's comment says where the other is, and that the board's body
scrolls, where the old one said "the page".

The rules the block still held from areas moved before also left it, since the
acceptance criteria ask for the block to be gone and no other issue was left
to move them:

- `components/SlackConnectDialog.css` (SlackCallersDialog borrows the failure
  note) and `components/SlackCallersDialog.css`.
- `App.css`: `.window-body`, `.body`, and the 640px query, after its own rules.
- `components/AgentIcon.css`, `components/FeedbackDemo.css`,
  `components/QuitDialog.css` (UnsavedFileDialog borrows `.quit-dialog`),
  `components/WorktreeMenu.css` (both of its slices),
  `components/SidebarIconDialog.css`, `components/HeaderColorDialog.css`.
- `components/TitleBar.css`: the breadcrumb rules, after its own
  `.titlebar-repo` and `.titlebar-branch` rules. Their head comment, which
  named the palette button and the sidebar's parts long since moved, now names
  only the breadcrumb.
- `empty-state.css` and `visually-hidden.css` in `src/mainview/`: rules no
  one component owns, which many draw.
- The reduced-motion `button { transition: none; }` moved from the components
  layer into the reset layer, after the reset's `button` rule. See below.

Each new file is imported with `layer(components)` after
`components/ArenaCompareDialog.css` and before the three unlayered files, in
the order of its first rule in the old block. Rules keep their comments,
except the 720px query's and the breadcrumb's, as above, and the label chips'
note that pointed "below" at a rule now in `IssueViews.css`, which names it.

Comments: `MoveMenu.tsx` said the menu's width was in styles.css; it names
`MoveMenu.css`. Two test comments said a rule's file came "before the
components block"; they no longer name the block. docs/design.md,
"Stylesheets", says where the new files are and what is borrowed, and no
longer says rules wait in the block. `tests/desktop-stylesheets.test.ts` now
expects styles.css to end with the resets.

## Ties

A throwaway script read the components layer's rules in cascade order before
and after the move (each selector of a group on its own, with its media
query), and listed every pair whose order flipped, with equal specificity, a
property in common (a shorthand counts against its longhands), and subjects
that could sit on one element: a class in common, a bare element or `*`, or
two classes written together in one string of a `.tsx` or `.ts` file. Of
24009 flipped pairs, it listed these, and in each the two rules never match
one element:

- `.body` (and in the 640px query) against `.chops-panel-body`, `.sidebar`,
  `.rows`, `.filter`, `.button`, and `.field-input`: moved earlier, into
  `App.css`. The element is App.tsx's `<div className="body">`, with
  `sidebar-right` at most, and no rule has `.sidebar-right` as its subject.
  The word "body" merely shares strings with those classes elsewhere.
  `.window-body` (with `panel-left` or `panel-right`) and the breadcrumb's
  classes, moved earlier into `TitleBar.css`, met no rule at all.
- `.titlebar-space` (margin-left) against `.failure-details > * + *`
  (margin-top): the title bar's spacer is not a child of the failure details.
- `.issue-row-key > * + *` and `.issue-row-actions > * + *` (margin-left)
  against `.board-quiet-title`, `.board-quiet-text`, `.board-quiet-command`,
  `.worktree-menu-check`, and `.worktree-menu-more`: those are not inside a
  List row's key or actions cell.
- `.quick-label .field-input` and `.quick-milestone .field-input` against
  `.board-tracker .field-input` (width, height): the Tracker's select is in
  its own `label.board-tracker`, not in either quick filter.
- `.board-move-note.failed` (color) against `.board-filters-choice.disabled`
  and `.issue-card-status.in-progress`: the move note is IssuesBoard's own
  paragraph.
- `.move-menu` against `.issue-card-title`: named together only in
  BoardDrag.tsx's `OWN_PRESS` selector, not on one element.

The reduced-motion rule: in the reset layer it still follows the reset's
`button` rule (both 0,0,1), so it still turns that transition off. It now loses
to every rule in the components layer; before, it lost only to those more
specific than 0,0,1. No components rule of specificity 0,0,1 or less sets
`transition`: the only element-led ones are `focus.css` (outline) and
`:where(mark.diff-match)` in `DiffFind.css`.

## Commands

- `bun run test tests/desktop-stylesheets.test.ts tests/changes-tab.test.tsx
  tests/sidebar-look.test.ts tests/focus-rings.test.ts
  tests/button-look.test.ts tests/app-identity.test.tsx`: 101 passed.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/issue-details-browser.test.ts tests/issue-moves-browser.test.ts
  tests/issue-assign-browser.test.ts tests/issue-fields-browser.test.ts
  tests/issue-labels-more-browser.test.ts
  tests/issues-board-views-browser.test.ts tests/custom-filters-browser.test.ts
  tests/quick-filters-browser.test.ts tests/saved-filters-browser.test.ts
  tests/new-issue-browser.test.ts tests/milestone-board.test.tsx
  tests/repository-header-look-browser.test.ts
  tests/worktree-tags-browser.test.ts
  tests/issue-tracking-link-browser.test.ts`: 90 passed, 1 failed. No kept
  screenshot changed (`git status` shows none). The failure, "the menu takes
  the keyboard on who has it now, shows each choice's command, and Enter
  assigns once" in `tests/issue-assign-browser.test.ts` (focus is not back on
  the assignee after Enter), fails the same way on this machine at the base
  commit 82724956 with no change, in each of three runs; CI passed it there.
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in 30 changed files). As advice it warns about the moved rules:
  repeated declaration blocks, selector complexity, a font size off the
  scale, all in styles.css before; and `components` as a dead surface in
  styles.css, since the layer is now only named in its order and imports.
- Not tried: the desktop app, macOS, Windows, and the full suite.

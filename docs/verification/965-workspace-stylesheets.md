# The workspace, tabs and sessions in their own files (issue 965)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Every rule of the workspace, its tabs, and its sessions left the
`components` block of `src/mainview/styles.css` for 10 files, imported after
`components/DiscardFilesDialog.css` with `layer(components)`, in this order:

1. `components/Workspace.css`: `.workspace`, `-header`, `-title`, `-meta`,
   `.tabs-row`, `.tabs`, `.tab` with `:hover`, `.selected` and its line,
   `.tab:focus-visible, .tabpanel:focus-visible`, `.workspace-title-line`,
   `.workspace-kind`, `.workspace-actions`, `.workspace-panel`,
   `.workspace-pull`.
2. `components/OpenInEditor.css`: `.workspace-note`, `.row-editor` (the
   button on a worktree row too), `.workspace-editor`, `.editor-problem`.
3. `components/SetupPrompt.css`: `.setup-prompt*`.
4. `components/TerminalPanel.css`: `.session-kind.branded`, `.session`,
   `.sessions`, `.session-controls`, `.session-strip`, `.session-chip-area`,
   `.session-chips`, `.session-chip*`, `.session-kind`, `.session-name`,
   `.session-exit`, `.sleeping-pane`, `.session-unseen`, `.session-rename`,
   their focus rings, `.session-add`, `.session-dot`, `.session-shell`,
   `.session-state`, `.session-close`, `.terminal-screen*`, `.terminal-host`,
   `.session-ended*`, `.terminal-problem`, and the "+" menu,
   `.session-menu*`. FieldMenu, AssigneeMenu, WorkingAgents,
   SidePanelStates, and WorktreeMenu draw their menus with its classes; the
   file's head comment and docs/design.md say so.
5. `components/DocTabs.css`: `.tab-kind`, `.tab-unsaved`, `.doc-pane`,
   `.doc-chip.preview .session-name`, `.doc-chip .doc-icon`.
6. `components/ChildTasks.css`: `.child-badge`, `.child-badge .status-glyph`,
   `.child-tasks*`, `.child-task*`.
7. `components/BackupsSection.css`: `.backups*`, `.backup`, and the list's
   `.backup-*` (the issue names BackupDialogs; the record of issue 964 left
   the backups list for this issue too).
8. `components/BackupDialogs.css`: `.backup-facts*`, `.backup-remaining`.
9. `components/PortsItem.css`: `.ports*`, `.ports-foot` included.
10. `components/PortAddressDialog.css`: `.port-address-dialog`,
    `.port-address-preview`, `.port-address-problem` (PortsItem opens it; no
    other issue names it).

Each file keeps its rules in their old order, with their comments. Two
selector lists that joined a moved rule to another area's are split, with
the same declarations and a comment each: `.session-name` from
`.review-comments-state` (review, issue 968), and `.port-address-problem`
from `.review-link-problem` (Open review link).

The two rules over xterm.js's own styles, `.terminal-host .xterm-viewport`
and `.terminal-host.lent .xterm`, went to `components/terminal-xterm.css`,
imported without a layer after `components/diff-words.css`. The viewport's
rule lost its `!important`: it is now `.terminal-host .xterm .xterm-viewport`,
one class more than xterm.css's `.xterm .xterm-viewport`, so it wins whichever
of the two files the bundle loads first (`.xterm` is the child of
`.terminal-host` that `terminal.open(host)` makes). The issue speaks of two
`!important` rules under `.terminal-host`; only one is. The other,
`.arena-tile-terminal .xterm-viewport`, is the arena's and stays in the block
for issue 969. tests/desktop-stylesheets.test.ts lists the new file among the
unlayered ones and now expects only the arena's `!important` in styles.css.

The flattened `components` layer has 2229 entries before and 2227 after: the
same ones, less the two now outside the layers.

The comment "In a narrow pane the row wraps instead of squeezing the
buttons..." headed `.workspace-done`, a rule since removed (commit
b5763d01 added it); it is deleted. The "App shell (issue 9)" comment, over
the breadcrumb, no longer names the workspace tabs and points at
Workspace.css. The head comment of styles.css names terminal-xterm.css with
the other unlayered files. No component names styles.css for a moved rule.

Stays in the block, as shared or another area's: `.empty`, `.empty-title`,
`.empty-text`, `.empty-actions` (eight panels draw them), `.window-body`,
`.body`, `.agent-icon`, `.worktree-menu*` (seven places open the worktree
menu), `.review-comments-state` and `.tab-count` (review, issue 968; no
source draws `.tab-count` now), `.review-link-problem`,
`.board-title-line .workspace-title` and
`.assignee-menu-item[aria-checked="true"] .session-menu-label` (issues board,
issue 970), and `.arena-tile-terminal .xterm-viewport` (issue 969).

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order. Every imported file comes before the
block in both, so only two kinds of pair can flip: a moved rule against a
block rule that came before it, and two moved rules now in different files.
For each flipped pair it kept those with a shared property (a shorthand and
its longhands count as one), equal specificity, and the same pseudo-element:
4468 pairs.

- 541 set the same value for every property they share, in the same media
  query, so the order does not matter.
- 3904 have subjects whose classes never meet on one line of the
  interface's source, so they cannot match one element.
- 23 have a subject without a class, or classes that meet on some line
  (often as plain words), and were checked by hand:
  - `.slack-connect-step` against `.workspace` (flex, display): Slack's
    step is drawn in Settings, never on the workspace's `main`.
  - `.body` against `.tab` and `.session` (flex, background, min-height,
    display), and `@media (max-width: 640px) .body` against `.session`:
    `.body` is App's one wrapper; no tab or session carries it.
  - `.empty`, `.empty-title`, `.empty-text` against `.tabs`, `.tab`, and
    `.backups` (flex, display, gap, padding, background, font, color): no
    element has `empty*` with one of those classes.
  - `.changes-compare-switch .mode-switch`, `.changes-compare-switch
    .mode-option`, and `.change-group-head .change-group-title` against
    `.session-menu [role="group"]` (display, flex): the Changes panel is
    never inside a menu.
  - `.generate-strip > .generate-in-box` and `.diff-layout-note .button`
    against `.backup-actions .text-button` (margin, padding, font): the
    backups list holds no Generate strip or diff note.
  - `.generated-notice ul` and `.diff-layout-note p` against `.ports-group
    ul` (padding, margin): the ports list holds neither.
  - `.diff-layout-note p` and `.palette-scope > span` against `.backup-facts
    dd` (margin, overflow), and `.run-chop-keys kbd`, `.quick-open-keys kbd`
    against `.backup-facts dt` (color): different elements (`p`, `span`,
    `kbd` against `dd`, `dt`).
  - `.diff-split-row > :first-child` against `.ports-group + .ports-group`
    (border): the diff's rows are never in the ports list.
  - `.issue-row-key > * + *` and `.issue-row-actions > * + *` against
    `.ports-foot` (margin): the ports list is never inside an issue row.

The class test reads class names written on one line; classes built from a
template were checked by hand: DocTabs' `session-chip doc-chip` with
`selected` and `preview`, `chipClassName` (terminal-panel-parts.ts) (`selected`,
`running`, `unseen`, `closing`, `exited`, `sleeping`), ChildTasks'
`child-badge status-*` and `child-task-mark status-*`, and Workspace's
`tab selected`. No moved rule has a bare state class as its subject, and the
state classes join only these components' own classes.

## Commands

- A one-off browser probe (kept out of the repository) opened, over the
  browser sample, each of the first three worktrees of every repository with
  its empty Workspace tab, then with two sessions started, with the first
  chip selected, and with the "+" menu open; the ports list and the port address
  dialog; and a diff tab and a file tab from the Changes view, in a 1280 and
  a 560 pixel wide window. It compared every element's computed style, its
  `::before` and `::after` included, once with the old stylesheets and once
  with the new: 50 views, 23142 element states. The 37 that differed were
  in motion when read, and two runs on the old stylesheets differ in the
  same way: the Changes view's Refresh and spinner while it read the
  worktree, and a "+" menu entry's background mid-transition. The
  `.xterm-viewport` of all 34 terminals had the pane's color, rgb(12, 12,
  14), old and new, not xterm.css's black. The child tasks list, a sleeping
  pane, the ended-session bar, the setup prompt, and the backup dialogs were
  left to the tie check and the tests below.
- `bun run test tests/desktop-stylesheets.test.ts tests/focus-rings.test.ts
  tests/sessions.test.tsx tests/endless-animations.test.ts
  tests/button-look.test.ts tests/session-chips-wrap-browser.test.ts
  tests/terminal-lent-browser.test.ts tests/tab-names-browser.test.ts
  tests/workspace-actions-browser.test.ts tests/workspace-keys-browser.test.ts
  tests/workspace-tab-keyboard-browser.test.ts
  tests/port-addresses-browser.test.ts tests/menu-tooltips-browser.test.ts
  tests/setup-prompt-browser.test.ts tests/screens-desktop-browser.test.ts
  tests/phone-sideways.test.ts`: 122 passed. No kept screenshot changed.
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in the 15 changed files); it warns, as advice, of repeated
  declaration blocks and a font size off the scale in the moved rules, which
  were in styles.css before.
- Not tried: the desktop app, macOS, Windows, and the full suite.

# The arena in their own files (issue 969)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Chrome, against the
mock engine.

## What moved

Every rule of the arena's dashboard and its Compare dialog left the
`components` block of `src/mainview/styles.css`. They sat together in the
block, from the comment "An arena's dashboard (issue 782)" to `.arena-confirm`,
and keep their old order and comments:

1. `components/ArenaDashboard.css`: `.arena-dashboard` to
   `.arena-tile-actions`. Its head comment, the old one, now also says that the
   header borrows `.arena-beta` and `.arena-detail` from
   `RepositorySection.css` and that the New worktree dialog's Arena mode is in
   `worktree-modes/arena.css`.
2. `components/ArenaCompareDialog.css`: `.dialog:has(.arena-compare)` to
   `.arena-confirm`, with a head comment.

Both are imported with `layer(components)` after `components/ReviewFinding.css`,
the dashboard first, and before the three unlayered files.

The rule `.arena-tile-terminal .xterm-viewport { background-color:
var(--bg-pane) !important; }` left the layer for
`components/terminal-xterm.css`, which `styles.css` imports without a layer, as
`.arena-tile-terminal .xterm .xterm-viewport { background-color: var(--bg-pane); }`.
Its one rival is xterm.js's `.xterm .xterm-viewport { background-color: #000 }`
in `@xterm/xterm/css/xterm.css`, also outside the layers. One class more wins
over it whichever file loads first, as `.terminal-host .xterm .xterm-viewport`
already does, so the rule needs no `!important`, which docs/design.md asks
unlayered files to avoid. xterm.js 6.0.0 sets an inline background only on
`.xterm-scrollable-element`, not on `.xterm-viewport`, so no inline style
competes. An arena tile's terminal is never inside `.terminal-host`, so the two
rules in the file never meet.

Comments: no component, test, or moved rule named styles.css for a moved rule
(`grep -rn "styles\.css"` over `src/mainview` and `tests`). The test that
expected the arena's `!important` in styles.css until this move now expects
none there, and the test of `terminal-xterm.css` expects the arena tile's rule
with no `!important`. docs/design.md, "Stylesheets", says where the arena's
rules live, and no longer says the viewport rule waits in the block.

## Ties

Every layered `@import` comes before the `components` block in the cascade, so
the move passes only the rules in the block before the arena's. The rules after
them keep their order relative to the arena's, and the files imported before
`ReviewFinding.css` stay before them. The rules passed, with why each winner
stays the same:

- `.dialog-note.slack-connect-failure` (color): the Compare dialog draws ten
  `.dialog-note`, none with `slack-connect-failure`, and no arena rule sets a
  property on `.dialog-note`.
- `.slack-connect-step`, `.slack-connect-step .field`, `.slack-callers-list`,
  `.window-body`, `.body` (and in the 640px query), `.agent-icon`, `.empty`,
  `.empty-title`, `.empty-text`, `.demo-open`, `.breadcrumb`, `.titlebar-repo`,
  `.titlebar-branch`, `.breadcrumb-fit`, `.breadcrumb-fit .titlebar-repo`,
  `.titlebar-space`, `.worktree-menu`, `.worktree-menu-entry`,
  `.worktree-menu-item`, `.worktree-menu-item[aria-disabled="true"]`,
  `.worktree-menu-note`, `.empty-actions`: none of these classes is drawn on an
  arena element. The arena's elements carry, besides `arena-*`, only
  `workspace`, `button primary`, `text-button`, `dialog-note`,
  `field-hint error`, `visually-hidden`, `status-*`, `seen`, `bucket-*`,
  `missing`, `chosen`, and `failing`, and the status glyph's own `status-glyph`,
  `not-started`, and `status-hand` (ArenaDashboard.tsx, ArenaCompareDialog.tsx,
  StatusGlyph.tsx).
- `.quit-dialog` (width) against `.dialog:has(.arena-compare)` (width): they are
  different dialogs, and their specificity differs (0,1,0 against 0,2,0).
- `button` in the reduced-motion query (transition): specificity 0,0,1 against
  the arena's class rules, and no arena rule sets `transition`.

Order that stays as it was: `.arena-compare th, .arena-compare td` stays after
`.report-table th, .report-table td` (ReviewPanel.css) and before
`.issue-table th` and `.issue-table td` (the block); the arena's files stay after `RepositorySection.css` (`.arena-beta`,
`.arena-detail`), `controls.css`, `Dialogs.css`, `worktree-modes/arena.css`,
and `Workspace.css`.

## Commands

- `bun run test tests/desktop-stylesheets.test.ts
  tests/arena-dashboard-browser.test.ts tests/arena-compare-start-browser.test.ts
  tests/screens-desktop-browser.test.ts tests/arena-form-width-browser.test.ts
  tests/session-chips-wrap-browser.test.ts`: 51 passed. No kept screenshot
  changed (`git status` shows none). No kept screenshot shows the arena, so
  `tests/arena-dashboard-browser.test.ts` gains a test that every tile's
  `.xterm-viewport` has the computed background of `.arena-tile-screen`
  (`--bg-pane`). With the new rule's selector changed to one that matches
  nothing, that test failed (xterm.css's black won); restored, it passed.
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in the changed files). As advice it warns about the moved rules:
  selector complexity of `.dialog:has(.arena-compare)` and of the two
  viewport rules, a repeated declaration block in `.arena-actions` and
  `.arena-confirm`, and a class it cannot find drawn (`bucket-needs-you`, built
  from the bucket's name). All of them were in styles.css before, except the
  complexity of `.arena-tile-terminal .xterm .xterm-viewport`, a new selector:
  one class more than the old one, so it wins over xterm.css without
  `!important`.
- Not tried: the desktop app, macOS, Windows, and the full suite.

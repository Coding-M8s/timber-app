# The side panel's rules in their own files (issue 960)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Eleven files beside their components, imported after `review-chip.css` with
`layer(components)`: SidePanel, SidePanelRail, SidePanelStates, ChopsPanel,
ChopEditor, SoundPicker, BotsPanel, WorkflowsPanel, NewWorkflowForm,
FilesPanel, NewFileBox. Each keeps its rules in their old order, with their
comments.

- SoundPicker.css holds `.alert-state-actions`, which only SoundPicker
  puts on the page, in a chop's editor and in Settings, Notifications. The
  narrow Notifications grid's `.alert-states .alert-state-actions` stays
  with Settings (issue 963).
- No FilesFilter.css: its rows are the Files view's `files-tree` rules, now
  in FilesPanel.css, and its own `files-filtered` has no rule.
- `.chops-panel-list` and `.chops-panel-item` go to ChopsPanel.css; the
  Bots and Workflows views reuse them, as its first comment says.
- `.chop-item-head`, `-name`, `-meta` and `-sound::before` go to
  ChopsPanel.css; Settings' chop cards (settings/ChopsSection.tsx) borrow
  them, as their comment now says.
- Three selector lists were split, with the same declarations:
  `.chop-editor-delete[aria-disabled="true"]` (moved) from
  `.button.danger[aria-disabled="true"]` (stays, issue 962);
  `.bots-slack-lost, .bots-slack-reason` (moved) from
  `.slack-connect-failure` (stays, SlackConnectDialog and
  SlackCallersDialog); `.bots-actions` and `.workflows-item-actions`, one
  copy in each view's file.

Still in the `components` block, named after the side panel but owned by the
Changes view (issue 966), which alone renders them:
`.side-panel-toolbar .changes-filter` and `.changes-filter-icon`,
`.side-panel-refresh` with `@keyframes side-panel-spin` and its
reduced-motion and `data-away` rules, the `.changes-panel .side-panel-footer`
rules, and the two `@container side-panel` queries.

## Ties

A one-off script (postcss, kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order. The same 2228 entries on both sides,
apart from the two selectors below. For every pair whose order flipped, it
listed those with a shared property (shorthands included), equal
specificity, the same pseudo-element, and subject classes that some
`className` in the interface puts on one element together (a class-less
subject counts as matching anything).

Two pairs were real ties, a moved rule against a shared control's rule on
the same button, which the move would have turned around. Each moved
selector now names the class it must beat, (0,2,0) over (0,1,0):

- `.icon-button.side-panel-search-clear` (was `.side-panel-search-clear`):
  the filter's clear button stays 24 by 24, not `.icon-button`'s 30 by 30.
- `.text-button.chops-panel-show-all` (was `.chops-panel-show-all`): Show
  all keeps `margin-top: 2px`, not `.text-button`'s 3px.

The rules the new specificity could now tie with or beat: none matches
these buttons. `.chops-panel-head .icon-button` needs the header, and the
filter is only in the toolbar. `.limits-reset-actions`, `.changes-bar`,
`.backup-actions`, `.note-buttons`, and `.review-bar .text-button`,
`.settings-section > :nth-child(2)`, `.markdown-body > :first-child`,
`.failure-details > * + *`, `.side-panel-rail-menu button`, and
`.text-editor-blame button` need an ancestor these buttons never have. The
rest have a subject tag other than `button` (svg, p, h3, input, and so on).

One more flipped pair shares a property at equal specificity on classes
that never share an element: `.side-panel-menu.session-menu` against
`.session-menu.placed` (both (0,2,0), both `left: auto`). Only the
terminal's menu (TerminalPanel.tsx) is `placed`, and the value is the same.

The other 46 pairs need an ancestor the moved element never has, so no
element matches both:

- `.side-panel-empty h3`, `.side-panel-empty p` against `.markdown-body`,
  `.settings-more`, `.settings-card-status`, `.theme-sample`,
  `.diff-layout-note`, `.agent-sign-in`, `.agent-status`,
  `.agent-usage-key`, `.agent-skill-targets`, `.chops-from-repository`,
  `.chop-cards`, `.issue-details-failure`, and `.file-save-problem` rules:
  the panel's empty state is in none of those.
- `.side-panel-error > svg`, `.side-panel-search > svg` against
  `.row-pull-link`, `.row-issue-link`, `.settings-search-result`,
  `.palette-scope`, and `.issue-milestone` svg rules: same.
- `.failure-details > * + *`, `.issue-row-key > * + *`,
  `.issue-row-actions > * + *` against `.side-panel-empty-actions`,
  `.side-panel-error`, `.chop-item-head`, `.chops-panel-show-all`, and
  `.bots-actions-end`: the panel's parts are not children of those.
- `.settings-rows > :empty`, `.settings-rows > :not(.sidebar-error)`,
  `.settings-section > :not(...)`, `.session-menu [role="group"]` against
  chops and bots row rules and `.side-panel-search .filter`: the panel is not
  in Settings, and no menu holds its rows.
- `.shortcut-row .button`, `.pull-tab-header .button`,
  `.issue-section-body .button` against `.chops-panel-row .chops-panel-run`
  and `.bots-row .bots-slack-action`: other views.
- `.chops-panel-item.dragging .chops-panel-handle` against
  `.side-panel-head .icon-button[aria-disabled="true"]` (`cursor`, both
  (0,3,0)): the grip is in the list, not the header.

## Commands

- `bun run test tests/desktop-stylesheets.test.ts tests/changes-tab.test.tsx
  tests/endless-animations.test.ts tests/sidebar-look.test.ts
  tests/button-look.test.ts tests/focus-rings.test.ts`: 79 passed.
- `bun run test tests/chops-panel-browser.test.ts
  tests/files-panel-browser.test.ts`: 35 passed, with two new checks: the
  clear button measures 24x24, and Show all has `margin-top: 2px`.
- Mutation check: with the two selectors back as they were, both checks
  failed ("30x30" and "3px").
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-settings-browser.test.ts tests/side-panel-rail-browser.test.ts
  tests/side-panel-rows-browser.test.ts tests/bots-browser.test.ts
  tests/changes-quiet-browser.test.ts tests/stage-files-browser.test.ts`: 74
  passed, and no kept screenshot changed.
- After SoundPicker.css: `bun run test tests/desktop-stylesheets.test.ts
  tests/screens-settings-browser.test.ts tests/screens-desktop-browser.test.ts
  tests/chops-panel-browser.test.ts`: 57 passed, no kept screenshot changed,
  and the tie script found no new pair.
- `vite build`: one `components` block, the side panel's files before the
  rules still in the block.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed, the audit
  with advisory styling warnings on the moved rules (duplicate blocks,
  selector complexity, classes built in templates).
- Not tried: the desktop app, macOS, Windows, and the full suite.

# The sidebar's rules in their own files (issue 961)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Thirteen files beside their components, imported after `NewFileBox.css`
with `layer(components)`, nearly in the order their first rule had in the
block (AgentWorktreeList last, though its `.agent-list-summary` came before
SidebarIcon's rules; they share no element):
Sidebar, RepositorySection, RepositoryGroupName, WorktreeRows, WorktreeRow,
ProgressMark, StatusGlyph, ActivityMarks, SidebarResizer, SidebarIcon,
TagField, TagColorPicker, AgentWorktreeList. Each keeps its rules in their
old order, with their comments.

- Two files more than the issue names: ProgressMark.css (`.row-progress`,
  `.progress-*`) and AgentWorktreeList.css (`.agent-list*`, `.agent-rows`).
  Both components are drawn only in the sidebar, ProgressMark only by
  WorktreeRow.
- AgentWorktreeList.css must stay after WorktreeRows.css: its list is
  `rows agent-rows`, and `.agent-rows` beats `.rows` on margin, padding, and
  gap by coming later.
- Borrowed rules go with their owner, and a comment names who borrows them:
  `.chevron` (Sidebar.css; RepositorySection and AgentWorktreeList),
  `.sidebar-note` (Sidebar.css; RepositorySection), `.resizer`
  (SidebarResizer.css; the side panel's resizer), `.arena-beta` and
  `.arena-detail` (RepositorySection.css; ArenaDashboard), `.row`,
  `.row-line`, `.row-name` (WorktreeRow.css; IssuesBoard's Issues row).
- The SidebarIcon list stays whole in SidebarIcon.css:
  `.palette-repository-icon` and `.sidebar-icon-preview` are the same
  `SidebarIconView`, given another class name.
- Split, with the same declarations in each part:
  `.row-agent.seen, .status-glyph.seen` and `.row-agent.asleep,
  .status-glyph.not-started` (WorktreeRow.css and StatusGlyph.css; the row's
  two halves are now one rule each, `.row-agent.seen` and
  `.row-agent.asleep`, with the same declarations);
  `.group-head.colored` and `.repository-group-head.colored` and their
  `::before` and header rules (RepositorySection.css and Sidebar.css);
  `.row-flag.failing` (moved) from `.pull-marker.failing` (stays);
  `.agent-list-summary` (moved) from `.session-name,
  .review-comments-state` (stay); the 640px query's `.sidebar` and
  `.body.sidebar-right .sidebar` (Sidebar.css) and `.resizer`
  (SidebarResizer.css) from `.body` (stays); the reduced-motion `.chevron`
  (Sidebar.css) from `button` (stays).
- `tests/worktree-tags.test.ts` read the colored headers' list as one rule;
  it now checks each copy.

Still in the `components` block, though the sidebar uses them:

- Shared controls (issue 962): `.filter` (the sidebar's filter and the side
  panel's search, SidePanelStates.tsx), `.icon-button`, `.text-button`,
  `.button`, `.sidebar-error` with its title, text and `.info` rules (23
  components draw it), `.path`, the dialog frame and fields.
- OpenInEditor's `.row-editor` and `.workspace-editor`: one component in the
  sidebar's rows and the workspace's header, left for issue 965, with the
  workspace.
- Other areas' rules on sidebar classes: `.child-badge .status-glyph`,
  `.changes-spinner .status-glyph`, `.issues-row .row-line`,
  `.worktree-menu-item .tag-swatch`, `.header-color-dialog
  .tag-color-panel`, `.tag-row .tag-color-choice`, SidebarIconDialog's
  `.sidebar-icon-*` rules, `.agent-icon`, `.session-kind.branded`, and
  `.window-body` and `.body` (App).

## Ties

The one-off postcss script of issue 960 (kept out of the repository)
flattened the old and new stylesheets, imports inlined, into one entry per
selector in the `components` layer, in cascade order: 2235 entries before
and 2234 after, the same ones apart from the selectors below (one more
entry, `.button.tag-choice`) and the two row halves merged above (two
fewer). For every pair whose
order flipped, between a moved rule and one that stays or between two new
files, it listed those with a shared property (shorthands included), equal
specificity, the same pseudo-element, the same tag, and subject classes some
element of the interface carries together.

Seven were real ties: a moved rule against a shared control's rule on the
same button, which the move would have turned around. Each moved selector
now names the class it must beat, (0,2,0) over (0,1,0):

- `.icon-button.group-more`, `.icon-button.repository-group-more`,
  `.icon-button.group-new`, `.icon-button.group-fetch`: a header's buttons
  stay 24 by 24, not `.icon-button`'s 30 by 30.
- `.icon-button.group-clean-up`: Clean up merged stays 24px tall and as
  wide as its mark and count.
- `.text-button.row-removal-details`: Details keeps `margin: 0 4px 0 0`,
  not `.text-button`'s 3px on top.
- `.tag-choice, .button.tag-choice`: Set tag's choices keep `padding: 4px
  9px`, not `.button`'s `0 16px`. The label in a dialog's tag field has no
  `.button`, so `.tag-choice` alone stays.
- `.button.tag-choice[aria-pressed="true"]` ((0,3,0), was (0,2,0)): the
  current tag keeps `--fill-selected` under the pointer, not
  `.button:hover`'s `--fill-strong`. The label's `.tag-choice:has(input:checked)`
  is unchanged.

The rules the new specificity could now tie with or beat: none matches these
buttons. `.chops-panel-head .icon-button`, `.limits-reset-actions`,
`.changes-bar`, `.backup-actions`, `.note-buttons`, and `.review-bar
.text-button`, `.diff-layout-note .button`, `.report-tab .button`,
`.side-panel-rail-menu button`, `.text-editor-blame button`,
`.board-columns.dragging *`, the `.settings-section` and `.settings-rows`
rules, `.session-menu [role="group"]`, `.markdown-body`, and
`.failure-details`, `.issue-row-key`, `.issue-row-actions` children need an
ancestor these buttons never have. `.button:disabled` and
`.button[aria-disabled="true"]` still come later at (0,2,0), so a disabled
choice still takes their color and cursor. The rest have another subject
tag (svg, input, h1 to h6, and so on).

The other flipped pairs that share a property at equal specificity cannot
match one element:

- `.group-fetch[aria-disabled="true"]` against `.icon-button:disabled`
  (color, cursor): Fetch now sets only `aria-disabled`, never `disabled`.
- `.group-status` against `.status-glyph` (flex): a span and an svg.
- `.row-subagents .status-glyph` and `.row-review .status-glyph` against
  `.child-badge .status-glyph` (width, height): a child badge is drawn only
  on a terminal's chip, never inside a row's marks, nor they inside it.
- `.sidebar-foot .sidebar-error` and `.sidebar-bottom .sidebar-error`
  against `.sidebar-error.group-failure` (margin): a repository's failure is
  in the list, not the foot.
- `.color-picker-hex .field-input` against `.field-input.mono` and
  `.settings-section .mono` (font-family): the hex field is `field-input`
  only. Against `.custom-theme-new`, `.agent-usage-key-row`, `.alert-state`,
  `.shortcut-row`, `.arena-group`, `.arena-tool-choice`,
  `.new-issue-label-add`, `.quick-label`, and `.quick-milestone` field rules:
  the picker is in none of those.
- `.tag-choice` against `.button` (padding): the label is not a `.button`;
  the button matches `.button.tag-choice` above.
- `.row-item > .row` against `.button:hover`: a row is `row`, not `button`.
- `.tag-choice:has(input:focus-visible)` and `.tag-color:has(...)` against
  `.session-chip > button`, `.generate-box > textarea`, and
  `.text-editor-blame button` focus rules; `.tag-color input` against
  `.check input` and `.diff-viewed input`; `.tag-field legend` against
  `.settings-choice`, `.theme-grid`, and `.list-field` legends; `.agent-list`,
  `.agent-rows`, `.arena-rows`, `.tag-field`, `.color-picker-hue`, and
  `.sidebar-bottom` against `.failure-details > * + *`, `.issue-row-key > *
  + *`, and `.issue-row-actions > * + *`; `.agent-list-status` against
  `.status-hook-block`: other views, and these parts are in none of them.
- `.row-item > .row`, `.row-item > .row-meta`, the removal-failed row
  rules, `.icon-button.group-clean-up`, `.sidebar-bottom-row .limits-anchor`,
  `.sidebar-bottom .sidebar-error`, `.text-button.row-removal-details`,
  `.button.tag-choice[aria-pressed="true"]`, and `.body.sidebar-right
  .sidebar` against the `.settings-rows`, `.settings-section`, and
  `.session-menu` child rules; `.rows > li.dragging .row` against
  `.settings-dialog .check > input`: the sidebar and Set tag are not in
  Settings or a menu.

## Commands

- `bun run test tests/repository-header-look-browser.test.ts
  tests/sidebar-row-width-browser.test.ts tests/worktree-tags-browser.test.ts`:
  31 passed, with new checks: Fetch now, New, and More in a repository's
  header and a group's More measure 24x24; Clean up merged is 24px tall and
  not 30px wide; Details has `margin: 0px 4px 0px 0px`; a Set tag choice has
  `padding: 4px 9px`, and the current one keeps `--fill-selected` under the
  pointer.
- Mutation check: with the seven selectors back as they were, those checks
  failed ("30x30", 30, "3px 4px 0px 0px", "0px 16px"); with only the
  pressed choice's back, the hover check failed (`rgba(0, 0, 0, 0.1)`, not
  `rgba(0, 0, 0, 0.07)`).
- `bun run test tests/desktop-stylesheets.test.ts tests/sidebar-look.test.ts
  tests/worktree-tags.test.ts tests/button-look.test.ts
  tests/focus-rings.test.ts tests/theme.test.ts tests/sessions.test.tsx
  tests/changes-tab.test.tsx tests/app-identity.test.tsx
  tests/timber-settings-format.test.ts tests/endless-animations.test.ts
  tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts
  tests/repository-groups-browser.test.ts tests/sidebar-icons-browser.test.ts
  tests/sidebar-reveal-browser.test.ts tests/sidebar-pointer-browser.test.ts
  tests/tag-color-picker-browser.test.ts tests/worktree-order-browser.test.ts
  tests/row-activity-marks-browser.test.ts tests/agent-marks-browser.test.ts
  tests/clean-up-merged-group-browser.test.ts
  tests/side-panel-rows-browser.test.ts tests/worktree-tags-browser.test.ts
  tests/repository-header-look-browser.test.ts
  tests/sidebar-row-width-browser.test.ts tests/wheel-routing-browser.test.ts
  tests/working-agents-browser.test.ts
  tests/titlebar-agent-status-browser.test.ts
  tests/changes-icons-browser.test.ts`: 325 passed, 1 failed, the colored
  headers' lookup in `tests/worktree-tags.test.ts`, which read the split list
  as one rule. Changed to check each copy, anchored at a line's start: 12
  passed, and with `.group-head.colored` renamed it failed. No kept
  screenshot changed.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed, the audit
  with advisory styling warnings on the moved rules (duplicate blocks,
  selector complexity, classes built in templates).
- Not tried: the desktop app, macOS, Windows, and the full suite.

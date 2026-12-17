# The shared controls and the dialog frame in their own files (issue 962)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Eight files, imported after `AgentWorktreeList.css` with
`layer(components)`, in this order: `controls.css` (beside styles.css, as
`focus.css` is), then beside their components TimberNotice, TimberUpdateBanner,
AppUpdate, Toasts, TimberFailureDetails, Dialogs, OperationDialog. Appended
there, every earlier file's rules stay before them, as they were when the
block came after every file. Each file keeps its rules in their old order,
with their comments. TimberFailureDetails.css comes before Dialogs.css
although its first rule came later in the block: see Ties.

- `controls.css`, the shared controls no one component owns: `.button` and
  its variants (`.quiet`, `.primary`, `.danger`, `.small`, `[data-reserve]`,
  the disabled rules), `.icon-button`, `.text-button` (with
  `[aria-disabled="true"]` and `.danger`), `.button-row`, `.filter`,
  `.sidebar-error` with its title, text and `.info` rules, `.path`, `.field`,
  `.field-label`, `.field-input` (and `.mono`), `.field-hint` (and
  `.error`), `.field-error`, `.check`, `.check input`, `.check-text`,
  `.check-hint`, and `.progress` with its animation, its reduced-motion rule
  and its `:root[data-away]` rule (one file, as
  `tests/endless-animations.test.ts` asks).
- `components/Dialogs.css`, the frame every dialog shares, OperationDialog's
  or its own `<dialog className="dialog ...">`: `.dialog`, its backdrop,
  `.dialog-form`, `.dialog-title`, `.dialog-fields`, `.dialog-head`,
  `.dialog-note`, `.dialog-foot` (both rules, the sticky one too),
  `.dialog-command`, `.dialog-foot .dialog-command`, `.dialog-buttons`.
- `components/OperationDialog.css`, what OperationDialog adds and other
  dialogs borrow: `.dialog-progress*`, `.dialog-command-label`, the
  `.dialog-foot.labelled` rules, `.dialog-body`, `.dialog-status`, and
  `.dialog.steady` with its short-window query.
- `components/TimberFailureDetails.css`: `.failure*`, and
  `.failure-command, .failure-output`.
- `components/Toasts.css`: `.toasts`, `.toast*`, `toast-in`, and the
  reduced-motion `.toast`.
- `components/TimberNotice.css`: `.notice*`.
- `components/TimberUpdateBanner.css`: `.update-banner*` (AppUpdate draws
  one too).
- `components/AppUpdate.css`: `.update-install`, `.app-update-panel`, and
  `.app-update-panel .about-text`.

Split, with the same declarations in each part:

- `.dialog-command, .failure-command, .failure-output` (Dialogs.css and
  TimberFailureDetails.css).
- `.dialog-foot.labelled .dialog-command` (OperationDialog.css) from
  `.done-preview-command .dialog-command` (stays).
- `.text-button[aria-disabled="true"]` (controls.css) from
  `.button.spark-button[aria-disabled="true"]` (stays).
- The reduced-motion query: `.progress::before` (controls.css) and `.toast`
  (Toasts.css) from `button` (stays).

Merged: the two `.field-error` rules. The second only repeated the first's
font size and color, so one entry fewer. Dropping it also drops its later
place: of the rules between the two, only `.wizard-subtitle` sets the same
properties at (0,1,0), and it is an `h5` in Timber's sections
(TimberSections.tsx), never a field's error. The two `.dialog-command` rules
left side by side by the split are one rule too, as they were adjacent.

Comments that named a moved rule's place now name its file:
`OperationDialog.tsx` (`.dialog.steady` in OperationDialog.css; controls.css
widens a `data-reserve` button), docs/architecture.md (`.dialog.steady`), and
the CSS comments split with their rules (the New worktree and Existing branch
headings, the steady query's sticky footer). docs/design.md, "Stylesheets",
says where shared controls and the dialog frame live.

Still in the `components` block, though they style shared classes: other
areas' rules that change a control or the frame (`.slack-connect-step
.field`, `.saved-base-warning, .dialog-note.saved-base-warning`, the
`.settings-*` rules on dialog, field, check and button classes, `.dialog.palette`,
`.dialog:has(.arena-compare)`, `.commit-box > .sidebar-error`,
`.changes-bar .text-button`, `.button.spark-button[aria-disabled="true"]`,
`.done-preview-command .dialog-command`, and the other `<part> .button`
rules), the reduced-motion `button` rule, `.mode-switch` and `.mode-*`
(ModeSwitch, with the worktree dialog), `.dialog-outcome*` (StartWork and New
worktree), `.empty*` (workspace and panels), and `.demo-open` (FeedbackDemo).

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order: 2232 entries before, 2230 after, the
same ones apart from the two merges above (`.field-error`, `.dialog-command`)
and the Slack selector below. The pairs below were listed before the
`.dialog-command` merge, which joins two adjacent rules and turns no pair.
For every pair whose order flipped, it listed those with a shared property
(shorthands included), equal specificity, the same pseudo-element and tag,
and subject classes that appear together on some line of the interface's
source: 100 pairs. That filter cannot see a selector whose subject has no
class (`.failure-details > * + *`, `> :first-child`), so each pair with one
was checked by hand against every place its parent class is drawn.

Two were real ties. One keeps its old winner by the import order:

- `.failure-details > * + *` against `.dialog-note` (margin). The Rebase
  dialog's More (RebaseDialog.tsx) is a `failure-details` whose lines are
  `dialog-note`s. `.dialog-note`'s `margin: 0` came later and won; with
  Dialogs.css imported first, the details' 6px would have won. So
  TimberFailureDetails.css is imported before Dialogs.css, and
  `tests/rebase-dialog-browser.test.ts` checks those notes have no top
  margin. With the old order back, it failed (`6px` for each note).
  The flips this order adds, `.failure-details > * + *` against
  `.dialog-title`, `.dialog-fields`, `.dialog-foot`, `.dialog-command`,
  `.dialog-progress-text`, and `.dialog-progress-elapsed`, and `.failure`
  against `.dialog`, cannot match one element: the three `failure-details`
  (TimberFailureDetails, RebaseDialog, RebaseConflictsView) hold a summary,
  `failure-*` parts and `dialog-note`s only.

The other is taken as a side repair:

- `.slack-connect-failure` against `.dialog-note` (color). Slack's failure
  line is `dialog-note slack-connect-failure` (SlackConnectDialog,
  SlackCallersDialog), `role="alert"`. `.dialog-note` came later, so the
  failure was drawn in `--text-2`, not the red its own rule asks for. The
  move would have turned it red by order alone; it is now
  `.dialog-note.slack-connect-failure` ((0,2,0)), red whatever the order, and
  `tests/bots-browser.test.ts` checks its color is the theme's `--error`.

Fifteen flipped pairs set the same values, so either order draws the same:
`.button.small` against `.dialog-buttons .button`, `.settings-section-foot
.button`, `.workspace-actions .button`, `.setup-prompt-actions .button`,
`.diff-layout-note .button`, `.rebase-way > .button`, `.pull-tab-header
.button`, `.issue-section-body .button`, `.restart-prompt-buttons .button`,
`.markdown-body > :first-child`, `.report-sync-actions .button`, and
`.report-footer .button`; `.field-input.mono` against `.settings-section
.mono`; `.failure-details summary` against `.settings-more > summary`;
`.dialog` against `.workspace` (background).

The other 84 cannot match one element:

- `.body`, `.workspace`, `.workspace-title`, `.empty`, `.empty-title`,
  `.empty-text`, `.child-badge`, `.tab`, and the Settings and theme parts
  (`.settings-problem`, `.settings-nav-foot`, `.settings-search*`,
  `.settings-section-title`, `.settings-section-text`, `.settings-group-*`,
  `.settings-cards`, `.fetch-interval`, `.settings-choice`, `.theme-*`,
  `.custom-theme-tag`, `.about-*`, `.uninstall-list`,
  `.settings-section-status`) against `.filter`, `.button`, `.dialog`,
  `.field`, `.field-input`, `.progress`, `.check`, `.toast`, `.failure`,
  `.dialog-note`, and `.failure-details > * + *`: containers and text of
  other parts; none of them is a control, and none is a child of a failure's
  details, which holds only a summary, `failure-*` parts and `dialog-note`s.
- `.notice` against `.field`, `.dialog` against `.progress` and
  `.check-hint`, `.failure` against `.check`: different elements.
- `.failure-details > * + *` against `.dialog-command-label` and
  `.field-error`: neither is drawn inside a failure's details.
- `.saved-base-warning` against `.dialog-note`: a note with the class also
  matches `.dialog-note.saved-base-warning` ((0,2,0)), which stays red.
- `.agent-status-label` against `.field-error`: the label is a span inside
  the hint or error, not the same element.
- The `.settings-section` child rules ((0,3,0) and (0,2,0)) against
  `.dialog.steady .dialog-body`, `.dialog-status`, `.dialog-foot`, and
  `.button.small`: only New worktree and the setup wizard are steady, and
  `.button.small` is drawn only in the side panel (BotsPanel, ChopsPanel,
  NewWorkflowForm, WorkflowsPanel, SidePanelStates, and Send review in the
  Changes panel's footer, ReviewNotes), never in Settings.
- `.shortcut-row .button` and `.report-tab .button` against `.button.small`:
  Shortcuts and the Review tab (`.report-tab`, ReviewPanel) draw no small
  button; Send review is in the side panel, not the Review tab.

## Commands

- `bun run test tests/app-identity.test.tsx tests/button-look.test.ts
  tests/changes-tab.test.tsx tests/desktop-stylesheets.test.ts
  tests/endless-animations.test.ts tests/focus-rings.test.ts
  tests/sessions.test.tsx tests/sidebar-look.test.ts tests/test-pages.test.ts
  tests/theme.test.ts tests/timber-settings-format.test.ts
  tests/worktree-tags.test.ts`: 203 passed.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-settings-browser.test.ts tests/bots-browser.test.ts
  tests/dialog-footer-browser.test.ts tests/dialog-dismiss-browser.test.ts
  tests/settings-buttons-browser.test.ts tests/commit-box-browser.test.ts
  tests/done-dialog-browser.test.ts tests/clean-up-merged-browser.test.ts
  tests/rebase-dialog-browser.test.ts tests/settings-layout-browser.test.ts
  tests/side-panel-rows-browser.test.ts tests/workflows-browser.test.ts
  tests/chops-panel-browser.test.ts tests/status-hook-dialog-browser.test.ts
  tests/arena-form-width-browser.test.ts tests/generate-text-browser.test.ts
  tests/mode-switch-focus-browser.test.ts`: 170 passed. No kept screenshot
  changed.
- `bun run test tests/rebase-dialog-browser.test.ts`: 4 passed, with the
  new check on the More notes' margin.
- Mutation check: with the Slack rule's selector renamed so it matches
  nothing, the new check in `tests/bots-browser.test.ts` failed
  (`rgb(82, 82, 91)`, not `rgb(198, 40, 40)`).
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed, the audit
  with advisory styling warnings on the moved rules (duplicate blocks,
  selector complexity).
- Not tried: the desktop app, macOS, Windows, and the full suite.

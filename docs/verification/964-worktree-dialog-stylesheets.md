# The worktree dialogs in their own files (issue 964)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Every rule of the dialogs that act on a worktree left the `components` block
of `src/mainview/styles.css` for 15 files, imported after
`settings/SidePanelOrderField.css` with `layer(components)`, in this order:

1. `components/SetBaseDialog.css`: `.saved-base-warning` and
   `.dialog-note.saved-base-warning` (the Rebase dialog, the workspace, and an
   issue's summary show it too).
2. `components/worktree-modes/ModeSwitch.css`: `.mode-switch`, `.mode-option`
   with `.selected`, its focus ring and its disabled look, `.mode-radio`.
   Changes, the diff, and the file viewer draw the switch too; their rules on
   it (`.changes-compare-switch .mode-*`, `.diff-layout .mode-option`,
   `.file-viewer-title .mode-*`) stay in the block for their areas.
3. `components/NewWorktreeDialog.css`: `.dialog-outcome`,
   `.dialog-outcome-text` and `.dialog-outcome-text.path` (drawn by the New
   branch mode and Start work), `.worktree-dialog`, `.workflow-prompt`.
4. `components/BranchField.css`: `.branch-box`, `.branch-list`,
   `.branch-option` with `:hover`, `.active`, and
   `.chosen .branch-name::after`, `.branch-name`, `.branch-kind`,
   `.branch-note` (ReviewersField draws its options with them).
5. `components/ReviewersField.css`: `.reviewer-*`,
   `.branch-option.reviewer-option`, `.reviewer-option .branch-kind`.
6. `components/worktree-modes/name-field.css`: `.name-field`, `.suggestion*`
   (the arena's Model field borrows `.suggestion`).
7. `components/worktree-modes/model-field.css`: `.model-label`,
   `.arena-group .model-list`, `.model-value`, `.model-note`.
8. `components/DoneDialog.css`: every `.done-*` rule. Clean up merged, Start
   work, Adopt, New issue, and Settings' review group borrow its lines and
   its checkbox.
9. `components/CleanUpMergedDialog.css`: `.clean-up-list`, `-row`, `-name`,
   `-ready-head`, `-select`, `-reason`.
10. `components/CleanUpMergedGroupDialog.css`: `.clean-up-repository`,
    `.clean-up-repository-name`.
11. `components/RebaseDialog.css`: `.rebase-warning`, `.rebase-plan*`.
12. `components/RebaseConflictsView.css`: `.rebase-way*`, `.rebase-note`,
    `.rebase-conflicts*`, `.rebase-advice code` (the view the Rebase dialog
    shows when a rebase stops).
13. `components/worktree-modes/arena.css`: the Arena mode of the New worktree
    dialog: `.arena-task`, `.arena-groups`, `.arena-group*`,
    `.arena-tool-choice*`, `.arena-reserved-list`. Issue 969 takes the
    arena's own views (ArenaDashboard, ArenaCompareDialog).
14. `components/StartWorkDialog.css`: `.start-work-issue`, `-title`,
    `-question`.
15. `components/DiscardFilesDialog.css`: `.discard-files`.

Each file keeps its rules in their old order, with their comments. Three
selector lists that joined a worktree dialog's rule to another area's are
split into two rules each, with the same declarations: `.dialog-outcome` from
`.review-link-place` (Open review link), `.model-label` from
`.quick-open-folder` (quick open), and `.workflow-prompt` from `.arena-task`.
`.review-link-place`, `.quick-open-folder`, `.model-label`, and
`.workflow-prompt` each have a one-line comment of their own;
`.dialog-outcome` sits under NewWorktreeDialog.css's head comment, and
`.arena-task` keeps the Arena mode's comment above it. The flattened `components` layer has
2229 entries before and after, the same ones.

The section comments that headed these rules in the block now head their
files: the New worktree dialog's (issue 6) is split between ModeSwitch.css
and NewWorktreeDialog.css, the Existing branch mode's (issue 7) heads
BranchField.css, and the Done dialog's (issue 8) heads DoneDialog.css. The
two comments stacked under Done's stay in the block for the workspace's
issue (965): the title line's, over its rules, and one on a narrow pane's
row that no rule beside it matches.

Stays in the block, as dialogs or parts no issue of 964 to 970 names, or as
another area's: Open review link (`.review-link-*`), Send prompt
(`.review-dialog`), `.review-agent*` (AgentChoices, drawn by several
dialogs), Backups and their dialogs (issue 965), the ports' address dialog
(`.port-address-*`), the header color dialog (`.header-color-dialog`), the
quit and unsaved file dialogs (`.quit-dialog`), and the sidebar icon dialog.
Check out pull request, Adopt, Sync, Run setup, and Set base (apart from
`.saved-base-warning`) have no rules of their own.

Comments that named styles.css for a moved rule now name its file:
`components/OperationDialog.css` (Done's preview commands, now
DoneDialog.css) and `components/worktree-modes/model-field.tsx`
(`.model-list`, now model-field.css). docs/design.md, "Stylesheets", says
where the mode switch and the borrowed `done-*` lines live.

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order. Every moved file now comes before the
whole block, so only two kinds of pair can flip: a moved rule against a rule
still in the block that came before it, and two moved rules now in different
files. For each flipped pair it kept those with a shared property (a
shorthand and its longhands count as one), equal specificity, and the same
pseudo-element: 5864 pairs.

- 731 of them (701 against the block, 30 moved against moved) set the same
  value for every property they share, in the same media query, so the
  order does not matter. Among the moved pairs: `.reviewer-list-note` and
  `.branch-note`, `.arena-task` and `.workflow-prompt`, and several pairs of
  quiet text (`.done-hint` against `.model-note`, `.rebase-plan-name` against
  `.model-label`) that set the same font size, color, or overflow.
- 5116 (4943 against the block, 173 moved against moved) have subjects
  whose classes never meet on one line of the interface's source, so they
  cannot match one element.
- 17, all against the block, have a subject without a class, or classes
  that meet on some line, and were checked by hand:
  - `.rebase-way > .button` against `.generate-strip > .generate-in-box`,
    `.diff-actions > .diff-editor`, `.diff-actions > .diff-close`,
    `.diff-editor + .diff-close`, and `.review-toggle + .diff-close`
    (margin). `.rebase-way` is drawn only in RebaseConflictsView, which
    draws no Generate strip, diff, or review toggle.
  - `.rebase-plan-end:last-child`, `.arena-group .field`,
    `.arena-group .arena-runs`, `.arena-group > .text-button`,
    `.arena-tool-choice .field-input`, and `.arena-group .model-list`
    against `.session-menu [role="group"]` (flex). The session menu is
    drawn in the workspace, never inside a dialog.
  - `.arena-group .field` against `.pull-tab-header .button` and
    `.issue-section-body .button` (flex): the pull request tab and an
    issue's sections are never drawn in the New worktree dialog.
  - `.arena-group + .arena-group` and `.arena-group .model-list` against
    `.diff-split-row > :first-child` (border): the diff's rows are never
    in the dialog.
  - `.discard-files` against `.issue-row-key > * + *` and
    `.issue-row-actions > * + *` (margin): the Discard dialog's list is
    never inside an issue row.

The class test reads class names written on one line; a class built from a
template or a ternary was checked by hand: `done-files-title ${tone}`
(`modified`, `untracked`), `suggestion-status ${category}`, BranchField's
`optionClass` (`active`, `chosen`), and the ternaries of `mode-option
selected`, `suggestion active`, and `branch-option reviewer-option active`.
No desktop rule has a bare `.modified`, `.untracked`, `.active`,
`.selected`, `.chosen`, `.open`, `.in-progress`, or `.closed` as its
subject, so none of those classes alone ties with a moved rule. OperationDialog
puts `dialog` before a dialog's own class (`dialog steady worktree-dialog`):
the only rule flipped against `.worktree-dialog` is `.row-editor`, a
button in the sidebar's rows.

## Commands

- A one-off browser probe (kept out of the repository) opened, over the
  browser sample's /work/timber, /work/billing, and /work/storefront, the New
  worktree dialog in each mode (New branch, Existing branch, Arena) before
  and after its first field took the keyboard, Clean up merged, and for
  three worktrees of each: Done, Rebase (with its branch box focused), the
  Rebase dialog stopped on conflicts, Set base, Adopt, Sync, and Discard;
  then the issues board and its Start work dialog, and the whole window once,
  in a 1280 and a 560 pixel wide window. It compared every element's
  computed style, its `::before` and `::after` included, once with the old
  stylesheets and once with the new: 192 views, 13524 element states, none
  different. Clean up merged for a group and the Reviewers field's open list
  were left to their browser tests below.

- `bun run test tests/desktop-stylesheets.test.ts
  tests/endless-animations.test.ts tests/focus-rings.test.ts
  tests/button-look.test.ts tests/arena-form-width-browser.test.ts
  tests/arena-issue-suggestions-browser.test.ts
  tests/arena-model-field-browser.test.ts
  tests/clean-up-merged-browser.test.ts
  tests/clean-up-merged-group-browser.test.ts
  tests/discard-files-browser.test.ts tests/done-dialog-browser.test.ts
  tests/mode-switch-focus-browser.test.ts
  tests/rebase-conflicts-settings-browser.test.ts
  tests/rebase-dialog-browser.test.ts tests/reviewers-field-browser.test.ts
  tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts
  tests/start-work-browser.test.ts tests/dialog-dismiss-browser.test.ts
  tests/generate-text-browser.test.ts
  tests/phone-new-worktree-sources-browser.test.ts tests/saved-base.test.ts`:
  124 passed. No kept screenshot changed.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed; the audit
  found no issues in the 20 changed files.
- Not tried: the desktop app, macOS, Windows, and the full suite.

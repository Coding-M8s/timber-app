# Settings and the setup wizard in their own files (issue 963)

Run on Linux x64 with Bun 1.4.5 and headless Chrome, against the mock engine.

## What moved

Every rule of Settings and of the setup wizard left the `components` block
of `src/mainview/styles.css` for 27 files, imported after
`OperationDialog.css` with `layer(components)`, in this order:

1. `components/SettingsDialog.css`: the dialog, its body, close button,
   problem line, list of sections (nav, items, groups, foot), the panel, and
   what Settings changes in the shared controls (`.settings-dialog
   .field-input`, the switch and radio chips on `.check`, `.button.quiet`,
   a fieldset's legend); its part of the 720px query.
2. `components/settings/SettingsSearch.css`: `.settings-search*`, and its
   part of the 720px query.
3. `components/settings/SettingsSection.css`: a section, its head and foot,
   `.dialog-fields` and `.settings-rows` in it, groups, cards,
   `.settings-choice`, `.settings-section .mono`, `.settings-section-status`;
   its part of the 720px query.
4. `components/settings/TagsSection.css`: `.tag-actions`, `.tag-row`,
   `.tag-name`, `.tag-default`, `.tag-problem`.
5. `components/settings/FetchSection.css`: `.fetch-interval`.
6. `components/settings/PullSection.css`: `.pull-cards`.
7. `components/settings/ThemeSection.css`: `.theme-grid`, `.theme-card*`
   (with `.theme-card.chosen .theme-preview`), `.custom-theme*`.
8. `components/settings/ThemeSamples.css`: `.theme-preview*`, `.theme-sample*`.
9. `components/settings/ThemeMaker.css`: `.settings-dialog:has(.theme-maker)`,
   `.theme-maker*` with its 900px query, `.theme-check*`, `.theme-colors`,
   `.theme-color*` (PlanLimitsColorFields borrows `.theme-color-picker`).
10. `components/settings/PlanLimitsColorFields.css`: `.plan-limits-color`.
11. `components/settings/AboutSection.css`: `.about-*` (AppUpdate's panel,
    drawn in About, borrows `.about-text` and `.about-note`), and
    `.settings-group.danger-zone > .settings-rows`.
12. `components/settings/UninstallPanel.css`: `.uninstall-panel`, `.uninstall-list`.
13. `components/settings/ReviewsGroup.css`: `.review-card-text`,
    `.review-confirm*`, `.review-list-foot`.
14. `components/SetupWizardDialog.css`: `.setup-wizard`, `.wizard-step`,
    `.wizard-summary*`.
15. `components/settings/AgentDraftRows.css`: `.agent-row-fields`,
    `.agent-name`, `.agent-command`, `.agent-remove`.
16. `components/settings/StatusHookParts.css`: `.agent-status*` (AgentsSection
    and AgentSkillGroup borrow `.agent-status-label`), `.status-hook-*`.
17. `components/settings/AgentUsageKeyField.css`: `.agent-usage-key*`.
18. `components/settings/AgentSkillGroup.css`: `.agent-skill-*`.
19. `components/settings/AgentsSection.css`: `.settings-more*`,
    `.agent-sign-in p`, `.agent-which`, `.agent-folder`, `.agent-add`
    (MultiplexersSection borrows it), `.agent-default*` with its 720px query.
20. `components/settings/ChopsSection.css`: `.chop-*`, `.chops-from-repository p`.
21. `components/settings/TimberSections.css`: Timber's groups
    (`.settings-section .timber-*`, `.settings-scope-picker`,
    `.settings-card-title`, the workflow cards), `.wizard-subtitle`,
    `.list-field*`, `.workflow-*` (NewWorkflowForm draws these parts in the
    side panel too), `.preset-row` (SettingsLinks borrows it), and
    `.connection-test*` / `.connection-result*` with their 560px query.
22. `components/settings/ShortcutsSection.css`: `.shortcut-*`.
23. `components/settings/NotificationsSection.css`: `.alert-state*`, its
    `@container alert-states` query, and `.settings-rows:has(> .alert-states)`.
24. `components/settings/RestartPrompt.css`: `.restart-prompt*`.
25. `components/settings/PhoneSection.css`: `.phone-*` with its 560px query.
26. `components/settings/LayoutSection.css`: `.settings-arrangement*`.
27. `components/settings/SidePanelOrderField.css`: `.settings-panel-order*`.

Each file keeps its rules in their old order, with their comments. The one
720px query that held the dialog's, the search's, and the section's rules is
split into three, one in each file, with the same rules. The two lists that
mixed AgentsSection's `.agent-sign-in p` with StatusHookParts' rules
(`.agent-sign-in p, .agent-status p` and `.agent-sign-in p,
.agent-status-inline .field-hint`) are split: StatusHookParts keeps its
selectors, and AgentsSection.css has one `.agent-sign-in p` rule with the
three declarations of the two (margin 0, min-width 0, overflow-wrap anywhere),
which no other rule matching those lines sets differently, under a new
one-line comment.

Each file sits where the bulk of its rules were. TimberSections.css and
AgentsSection.css had one or three rules high in the block
(`.settings-section-head > .preset-row` near the top, `.settings-more*` among
the cards) and the rest far below; they are imported after ChopsSection.css
and AgentSkillGroup.css, where the rest were, so the fewer rules move.

Stays in the block, as other areas' rules Settings borrows:
`.done-line, .done-warning, .done-note` and `.done-warning` (ReviewsGroup
draws a `done-warning`), `.commit-output` (AgentsSection draws one),
`.visually-hidden`, and the rules of the parts Settings draws from elsewhere,
already in their own files (SoundPicker, TagColorPicker, ChopEditor,
AppUpdate, TimberFailureDetails, controls.css, Dialogs.css).

No comment in the interface's code, the tests, or the docs named
styles.css for a moved rule, so none needed a new name. docs/design.md,
"Stylesheets", says where Settings' frame and shared parts live.

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order: 2230 entries before, 2229 after, the
same ones apart from the two `.agent-sign-in p` entries made one. For every
pair whose order flipped, it listed those with a shared property (shorthands
expanded to their longhands), equal specificity, the same pseudo-element and
tag. Only two kinds of pair can flip: a moved rule against a rule still in
the block that came before it (each moved file now comes before the whole
block), and two moved rules now in different files.

Moved against the block (73 pairs). None can match one element:

- 21 pairs whose subjects share a class on some line of the source:
  `.shortcut-row .button`, `.shortcut-row .field-input`, `.alert-state .check`
  and `.restart-prompt-buttons .button` against `.slack-connect-step .field`,
  `.reviewer-box > .field-input`, `.workspace-actions .button`,
  `.setup-prompt-actions .button`, `.changes-bar .text-button`,
  `.generate-strip > .generate-in-box`, `.diff-actions > .diff-editor`,
  `.diff-actions > .diff-close`, `.diff-layout-note .button`,
  `.rebase-way > .field`, `.rebase-way > .button`, `.pull-tab-header .button`,
  `.issue-section-body .button`, `.backup-actions .text-button`. The first
  four are drawn only in Settings (ShortcutsSection, NotificationsSection,
  RestartPrompt); none of the others' parents (Slack, the reviewers field,
  the workspace, the setup prompt, the Changes panel, Generate, the diff,
  the Rebase dialog, the pull request and issue tabs, Backups) is drawn in
  Settings, which draws only its own parts, SoundPicker, TagColorPicker,
  ChopEditor, AppUpdate, TimberFailureDetails, OperationDialog, and
  SidePanelRail's icons. The other way round, NewWorkflowForm draws Timber's
  workflow fields in the side panel, but no flipped block rule sits under an
  ancestor the workflows panel has.
- 52 pairs with a subject that has no class, which the class test cannot
  see, checked by hand: `.settings-panel-order [aria-disabled="true"]`
  against other parts' disabled, dragging, or refreshing rules (the session
  chips, Changes, the palette, the menus, the issues board, the arena,
  Markdown checkboxes); `.issue-row-key > * + *` and
  `.issue-row-actions > * + *` against Phone's and Layout's blocks;
  `.markdown-body > :first-child` against
  `.phone-switch-label + .phone-switch-label`; `.diff-layout-note p` against
  the `p` rules of AgentsSection, StatusHookParts, AgentUsageKeyField,
  AgentSkillGroup, and ChopsSection; `.session-kind.branded` against
  `.settings-rows` children; `.diff-split-row > :first-child` and
  `.session-menu [role="group"]` against Timber's group fields. Each pairs a
  Settings part with a part of the workspace, the side panel, the issues
  board, or a menu, never drawn inside Settings, and no Settings part draws
  Markdown.

Moved against moved, in different files: 15 pairs with a classless
subject, of which 9 set the same values (`.settings-more > p`,
`.agent-sign-in p`, `.settings-card-status p`, `.theme-sample p`,
`.agent-status p`, `.agent-usage-key > p`, `.agent-skill-targets p`, all
`margin: 0`; `.settings-rows > :empty` and the narrow window's
`.settings-nav .dialog-title`, both `display: none`). The other six set a
row's padding or top hairline against what `.settings-dialog` gives a field
or a quiet button:

- `.settings-rows > :not(.sidebar-error)` against `.settings-dialog
  .field-input` (padding);
- `.settings-section .settings-rows > * + *` and
  `.settings-rows > .sidebar-error + *` against `.settings-dialog
  .field-input` (top border color);
- `.settings-section > .dialog-fields:not(:has(.settings-group)) > * + *`
  against `.settings-dialog .button.quiet` (border) and
  `.settings-dialog .field-input:focus` (top border color);
- `.settings-section > .dialog-fields > .sidebar-error + *` against
  `.settings-dialog .field-input:focus` (top border color).

They tie only on a field or a button set straight into a panel's rows, with
no `.field` or `.check` around it. No section draws one: rows are labels,
fieldsets, cards and groups (SettingsRows, SettingsSection, SettingsPage),
and in every section and every step of the wizard, a query for
`.settings-rows > .field-input`, `> .button`, or any `input`, `select`,
`textarea`, or `button` there, and the same under a section's
`.dialog-fields`, found nothing (Commands).

The other 628 moved-against-moved pairs have subjects whose classes never
share an element, such as `.settings-search` against `.settings-panel`.
The class test reads class names written on one line; a class passed in a
prop or built from a template escapes it, so those were checked by hand:
`SettingsGroup`'s and `SettingsCard`'s `className` (`danger-zone`,
`chops-from-repository`, `refused`, `custom-theme`), Timber's text field's
`field-input mono`, `settings-arrangement-${part}`, and the ternary classes
`field-hint error`, `dialog-command overridden`, and `connection-result ok`.
None meets a flipped rule with the same specificity and property.

## Commands

- A one-off browser probe (kept out of the repository) opened every Settings
  section and stepped through the setup wizard for the machine and for a
  repository, in a 1280 and a 640 pixel wide window, once with the old
  stylesheets and once with the new, and compared every element's computed
  style, its `::before` and `::after` included: 52 views, 235518 element
  states, none different. In the same views it queried for a field, a
  button, or any form control set straight into `.settings-rows` or a
  section's `.dialog-fields`: none.
- `bun run test tests/desktop-stylesheets.test.ts
  tests/endless-animations.test.ts tests/focus-rings.test.ts
  tests/button-look.test.ts tests/theme.test.ts`: 58 passed.
- `bun run test tests/screens-settings-browser.test.ts
  tests/screens-desktop-browser.test.ts tests/settings-layout-browser.test.ts
  tests/settings-buttons-browser.test.ts
  tests/settings-buttons-dark-browser.test.ts
  tests/settings-buttons-dark-wide-browser.test.ts
  tests/settings-buttons-light-browser.test.ts
  tests/settings-buttons-light-wide-browser.test.ts
  tests/settings-about-browser.test.ts tests/settings-chops-browser.test.ts
  tests/settings-editor-browser.test.ts
  tests/settings-editor-links-browser.test.ts
  tests/settings-executable-browser.test.ts
  tests/settings-fetch-browser.test.ts
  tests/settings-notifications-browser.test.ts
  tests/settings-pull-browser.test.ts tests/settings-rendering-browser.test.ts
  tests/settings-search-browser.test.ts
  tests/settings-set-up-timber-browser.test.ts
  tests/settings-shortcuts-browser.test.ts
  tests/settings-terminal-browser.test.ts tests/settings-timber-browser.test.ts
  tests/rebase-conflicts-settings-browser.test.ts
  tests/workflow-settings-browser.test.ts tests/workflows-browser.test.ts
  tests/dialog-footer-browser.test.ts tests/jira-token-browser.test.ts
  tests/status-hook-dialog-browser.test.ts tests/worktree-tags.test.ts
  tests/shortcut-keys.test.ts`: 176 passed. No kept screenshot changed.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: passed, the audit
  with advisory styling warnings on the moved rules (selector complexity,
  token drift).
- Not tried: the desktop app, macOS, Windows, and the full suite.

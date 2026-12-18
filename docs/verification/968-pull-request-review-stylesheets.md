# Pull requests and review in their own files (issue 968)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Chrome, against the
mock engine.

## What moved

Every rule of the pull request and the review left the `components` block of
`src/mainview/styles.css` for 8 new files, imported after
`components/MarkdownView.css` with `layer(components)` and before the three
unlayered files, and one existing file:

1. `components/OpenReviewLinkDialog.css`: `.review-link-place`, from further
   down `.review-link-places`, `.review-link-problem`, `.review-link-dialog`,
   `.review-link-dialog .dialog-note`, and `.review-link-command code`. Open
   review link was named by no issue of 964 to 970; it is the review's.
2. `components/PullRequestPanel.css`: `.pull-tab*`, `.pull-check*`,
   `.pull-reviewer*`, `.pull-description`, the list
   `.pull-tab-header .button, .issue-section-body .button` (kept whole), and
   `.pull-create*`. GeneratePullRequestDialog draws `.pull-create-body` too;
   the head comment says so.
3. `components/IssueSummary.css`: `.pull-problem`, `.issue-link*`, and
   `.issue-section*`. IssueSummary draws the linked issue in the workspace's
   header and atop the Pull request tab; Workspace.tsx draws `.issue-link` and
   `.pull-problem` too. It is imported after PullRequestPanel.css for two
   ties that must keep their winner (see below).
4. `components/ReviewNotes.css`: `.tab-count`, `.diff-note-text`, `.note-*`,
   `.review-panel` to `.review-question`, the Send review dialog
   (`.review-dialog`, `.review-warning`, `.review-preview`), and from further
   down the review in the Changes footer (`.changes-panel .side-panel-footer
   .review-*`, `.review-send-*` with its container query, the second
   `.review-head` and `.review-head .change-group-title`, `.review-fold`,
   `.review-send`). ReviewComments borrows `.note-buttons` and
   `.note-outdated`; Send prompt borrows the dialog's three. No source draws
   `.tab-count` now; it moved as it was, as issue 965 kept it and issue 966
   moved the undrawn `.changes-panel-empty`.
5. `components/ReviewComments.css`: `.review-comments-state`, `.review-thread*`,
   `.review-comment*`, `.review-elsewhere*`, `.review-comments-line*`,
   `.review-comments-refresh`, `.change-file-comments`.
6. `components/AgentChoices.css`: `.review-agents`, `.review-agent`,
   `.review-agent-state`. AgentChoices draws them in Send review and Send
   prompt; New bot, Slack callers, and Check out pull request draw the same
   rows. Issue 964's record called them AgentChoices' already.
7. `components/ReviewPanel.css`: the Review tab's `.report-*`, with the parts
   ReviewFinding draws too (`.report-text`, `.report-byline`,
   `.report-inline-button`, and the list `.report-pending.failed,
   .report-problem`, kept whole), the verification table, the footer, and the
   720px query.
8. `components/ReviewFinding.css`: `.report-finding*`, `.report-question`,
   `.report-pill*`, `.report-place`, `.report-fix-label`, the decision and its
   choices, the note field, `.report-command`, `.report-pending`,
   `.report-pending .report-inline-button`, `.report-read-only`, the chips,
   `.report-answers`, `.report-initials`, and the list
   `.report-finding .report-text, .report-question .report-text`.
9. `components/Workspace.css` (existing): `.pull-marker.failing` and
   `.pull-marker`, with their comment, after `.workspace-pull`. Only the
   workspace's header draws the marker (workspace-parts.ts).

Each file keeps its rules in their old order, with their comments, plus a head
comment saying what it holds and who borrows it.

One selector list was split, with the same declarations: `.issue-comments,
.review-link-places`. `.issue-comments` stays in the block for the board
(issue 970), with a comment naming OpenReviewLinkDialog.css; fallow's audit
now warns, as advice, that the two blocks repeat.

Comments: no component, test, or moved rule named styles.css for a moved rule.
docs/design.md, "Stylesheets", says where the linked issue and the pull
request's marker live, that ReviewComments and Send prompt borrow from
ReviewNotes.css, that other dialogs draw AgentChoices' rows, and that the
Review tab's shared parts are in ReviewPanel.css.

Left in the block, with no open issue naming them, for issue 970 or a new
one: `.slack-connect*`, `.slack-callers-list`, `.window-body`, `.body`,
`.agent-icon`, `.empty*`, `.demo-open`, `.breadcrumb*`, `.titlebar-*` and
the two narrow-window queries after them, `.quit-dialog`, `.worktree-menu*`,
`.visually-hidden`, `.sidebar-icon-*`, and `.header-color-dialog`.

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector of every rule
occurrence in the `components` layer, in cascade order, `@keyframes` left out:
2226 entries each, the same selectors with the same declarations in the same
media and container queries. It listed every pair whose order flipped and
that shares a property (a shorthand and its longhands count as one), with
equal specificity and the same pseudo-element:

- 645 set the same value for every property they share, in the same context.
- 8539 have subjects whose classes never meet on one element (no two of them
  on one line of the interface's source), or subjects of different tags.
  Among them is the one move toward the top: `.pull-marker` and
  `.pull-marker.failing`, now in Workspace.css, come before every file
  imported after it, whose rules set `color` on other classes. The marker is a
  span with only `pull-marker` and `failing` (workspace-parts.ts), so none of
  those rules matches it.
- 68 were checked by hand:
  - `.issue-row-key > * + *` and `.issue-row-actions > * + *` (margin-left)
    against 29 moved rules that set a margin: `.review-link-places` and
    `.report-*` ones (answers, byline, chip-note, chips, command, decision,
    deductions, details, field-label, finding, finding-title, footer,
    footer-text, heading, initials, list, note-field, older, pending,
    question, read-only, section, section-title, shot, sync-actions, target,
    verdict-text, warnings). None of them is drawn in an issue row.
  - `.board-quiet-with-action > .board-settings` (margin) against
    `.report-tab .button`, `.report-sync-actions .button`, and
    `.report-footer .button` (margin-top): the board's settings button is not
    in the Review tab.
  - `.quick-person.quick-unassigned` (padding) against `.report-tab .button`:
    a quick filter's person is on the board.
  - `.arena-compare th, td` and `.issue-table th, td` against
    `.report-table th, td` (padding, border-bottom, text-align,
    vertical-align, color, font-weight): a cell is in one table only.
  - `.report-pending .report-inline-button` (margin-left) against
    `.report-footer .button` (margin-top), both moved, now ReviewFinding.css
    after ReviewPanel.css: they set different sides.

Two pairs that do meet keep their order by the import order (the script
lists neither as flipped):
`<button class="issue-link pull-problem">` in Workspace.tsx, where
`.issue-link`'s color wins over `.pull-problem`'s, and
`<section class="pull-tab-section issue-section">` in IssueSummary.tsx, where
`.issue-section { padding-top: 0 }` wins over `.pull-tab-section`'s padding.

The same script run on the old stylesheets against themselves listed no flip.

## Commands

- A one-off browser probe (kept out of the repository) bundled the old and the
  new `styles.css` with lightningcss, put each in place of the page's own
  stylesheets in turn, and compared every element's computed style, its
  `::before` and `::after` included, transitions and animations left out:
  the Review tab at 1500 and 700 pixels wide, with a decision, and its Send to
  agent dialog; the workspace's header and the Pull request tab of six
  worktrees; the note form on two diffs, the Changes view with two notes, in a
  900 and a 420 pixel tall window, Base with review comments read, and the
  diff of a file with comments; Open review link with a link and with text
  that is not one. 26 views, 0 different. Each view read twice with the old
  stylesheets matched itself, and a planted rule changed 10 states.
- `bun run test tests/desktop-stylesheets.test.ts
  tests/screens-desktop-browser.test.ts tests/review-panel-browser.test.ts
  tests/review-tab-browser.test.ts tests/review-comments-browser.test.ts
  tests/review-link-browser.test.ts tests/review-saves-browser.test.ts
  tests/review-gutter-browser.test.ts tests/review-helpers-browser.test.ts
  tests/generate-box-browser.test.ts tests/reviewers-field-browser.test.ts
  tests/copy-on-select-browser.test.ts tests/side-panel-rows-browser.test.ts
  tests/diff-split-browser.test.ts tests/diff-search-browser.test.ts
  tests/bots-browser.test.ts tests/focus-rings.test.ts
  tests/button-look.test.ts`: 143 passed. No kept screenshot changed
  (`git status` shows none).
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in the changed files). As advice it warns, in the moved rules, of
  repeated declaration blocks, font sizes off the scale, and a class it
  cannot find drawn (`not-pushed`, set from a state name), all of which were
  in styles.css before, and of the split `.review-link-places` block.
- Not tried: the desktop app, macOS, Windows, and the full suite.

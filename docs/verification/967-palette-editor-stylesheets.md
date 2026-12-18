# The palette, quick open, search, editor and file viewer in their own files (issue 967)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Chrome, against the
mock engine.

## What moved

Every rule of the command palette, quick open, search in files, the chop
search, the text editor, the line's blame, the file viewer, and rendered
Markdown left the `components` block of `src/mainview/styles.css` for 8 files,
imported after `components/DiffFind.css` with `layer(components)` and before
the three unlayered files, in the order the rules first appeared in the block:

1. `components/CommandPalette.css`: `.dialog.palette` to `.palette-keys`;
   from further down, `.palette-empty` and the two `.palette-repository-icon`
   rules. Quick open, search in files, and the chop search draw the box, rows,
   `.palette-mark`, `.palette-shortcut`, footer, and `.palette-empty` too; the head comment says so.
2. `components/RunChopDialog.css`: `.run-chop-filter` to `.run-chop-keys kbd`,
   and from further down `.run-chop-edit`. The lists `.run-chop-where,
   .quick-open-where`, `.run-chop-keys, .quick-open-keys` and their `kbd` rule
   were not split; quick open and search in files draw the `quick-open-*` half
   (FooterKeys in search-box-parts.tsx draws the keys). The head comment says so.
3. `components/QuickOpenDialog.css`: `.quick-open-row` to
   `.quick-open-row.ignored .palette-label`.
4. `components/SearchFilesDialog.css`: `.search-files-*`.
5. `components/FileViewer.css`: `.file-viewer`, `.diff-editor + .diff-editor`
   (left for this issue by issue 966; it matches DiffView's buttons in a diff's
   `.diff-actions` too, where `.diff-actions > .diff-editor`, earlier in
   DiffView.css, already sets the same margin, so it changes something only in
   a file tab's title line), `.file-viewer-body`, the mode switch in its title
   (`.file-viewer-title .mode-*`), `.file-unsaved`, `.file-save-*`,
   `.file-disk-change`; from further down `.file-edit-refusal`,
   `.file-viewer-rendered`, and `.file-image*`.
6. `components/TextEditor.css`: `.text-editor`, `.text-editor-host`, the find
   bar (`.text-editor-find-*`, which DiffFind borrows; left for this issue by
   issue 966), `.text-editor-status`, `.text-editor-hint`.
7. `components/LineBlame.css`: `.text-editor-blame*`.
8. `components/MarkdownView.css`: `.markdown-body` and every `.markdown-*`
   rule. IssueDetailsPanel draws MarkdownView too.

Each file keeps its rules in their old order, with their comments, plus a head
comment where the first comment did not already say what the file holds. The
`.diff-editor + .diff-editor` comment now names DiffView.css for the button.
DiffFind.css's head comment names TextEditor.css for its bar's look.

Left in the block, as another area's: `.issue-details .markdown-body` (the
board's), and `.empty*` and `.visually-hidden`, which FileViewer and the chop
search draw but which every area shares.
The `.palette-repository-icon` lists in `components/SidebarIcon.css` stay
there.

CodeMirror: no rule in the block named a `.cm-*` class, and no moved rule sets
a code color on a span that `codeHighlightStyle` colors, so
`components/codemirror.css` keeps every rule over CodeMirror's own and did not
change.

Comments: no component and no moved rule named styles.css for a moved rule.
docs/design.md, "Stylesheets", says which dialogs borrow the palette's and the
chop search's rules, that the diff's search bar borrows the editor's look,
where the file tab's second title button is placed, and that an issue's
details draw Markdown with MarkdownView.css.

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector of every rule
occurrence in the `components` layer, in cascade order, `@keyframes` left out:
2226 entries each, the same selectors with the same declarations in the same
media and container queries. The block comes after every imported file, so the
only flips are a moved rule against a rule that stays in the block and came
before it, and a moved rule against one it passed when moved up in its file
(`.palette-empty`, `.palette-repository-icon`, `.run-chop-edit`,
`.file-edit-refusal`, `.file-viewer-rendered`, `.file-image*`). The script
listed every pair whose order flipped and that shares a property (a shorthand
and its longhands count as one), with equal specificity and the same
pseudo-element:

- 694 set the same value for every property they share, in the same context.
- 4024 have subjects whose classes never meet on one element (no two of them
  on one line of the interface's source), or subjects of different tags.
- 28 were checked by hand:
  - `.empty` against `.palette-empty` (padding): the palette's empty line is
    an `li` with that one class.
  - `.markdown-body > :first-child` (margin-top) against
    `.pull-reviewers + .pull-tab-line`, `.review-head .change-group-title`,
    `.review-item .note-form`, `.review-bar .text-button`,
    `.issue-row .issue-card-status`, and
    `.board-quiet-with-action > .board-settings`: a child of `.markdown-body`
    is one MarkdownView draws, which carries no class but its own
    `markdown-*` ones, and MarkdownView is drawn only in a file tab and an
    issue's details.
  - `.diff-editor + .diff-editor` (margin-left) against
    `.pull-tab-header .button` and `.issue-section-body .button` (margin-top):
    a `.diff-editor` button sits only in a diff's or a file tab's title line,
    and the two set different sides.
  - `.markdown-body h2` against `.arena-dashboard-title h2`; `.markdown-body
    th, td` against `.arena-compare th, td` and `.issue-table th, td`;
    `.markdown-body p` against `.issue-details-failure p`; `.markdown-body`
    against `.issue-details`: no Markdown is drawn inside the arena's
    dashboard, its comparison, the issue table, or a failure note, and the
    `.markdown-body` div is MarkdownView's own, inside `.issue-details`.
  - `.markdown-checkbox:enabled` (cursor) against
    `.board-filters-choice.disabled` and `.board-columns.dragging *`: a task's
    box is an `input` in MarkdownView; the filters' choices are not, and an
    issue's details sit beside the board's columns, not in them, with every
    task box disabled there (no `onToggleTask`).
  - `.text-editor-hint`, `.file-edit-refusal`, `.markdown-checkbox`, and
    `.palette-repository-icon` (margin) against `.issue-row-key > * + *` and
    `.issue-row-actions > * + *`: none of them is drawn in an issue row.

The same script run on the old stylesheets against themselves listed no flip.

## Commands

- `bun run test tests/desktop-stylesheets.test.ts tests/focus-rings.test.ts
  tests/button-look.test.ts tests/app-identity.test.tsx
  tests/command-palette.test.tsx tests/quick-open-browser.test.ts
  tests/search-files-browser.test.ts tests/run-chop-browser.test.ts
  tests/text-editor-browser.test.ts tests/text-editor-keyboard-browser.test.ts
  tests/text-editor-search-browser.test.ts
  tests/text-editor-navigation-browser.test.ts tests/line-blame-browser.test.ts
  tests/file-image-browser.test.ts tests/markdown-tables-browser.test.ts
  tests/issue-details-browser.test.ts tests/mode-switch-focus-browser.test.ts
  tests/copy-on-select-browser.test.ts tests/wheel-routing-browser.test.ts
  tests/diff-search-browser.test.ts tests/screens-desktop-browser.test.ts`:
  194 passed. No kept screenshot changed (`git status` shows none).
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in the 12 changed files). As advice it warns, in the moved rules, of
  font sizes off the scale (`0.88em`, `13.5px`), repeated declaration blocks,
  and complex selectors, all of which were in styles.css before.
- Not tried: a computed-style comparison in a browser, the desktop app, macOS,
  Windows, and the full suite.

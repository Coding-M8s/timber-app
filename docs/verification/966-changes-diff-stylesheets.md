# The Changes panel and the diff view in their own files (issue 966)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Chrome, against the
mock engine.

## What moved

Every rule of the Changes panel and the diff view left the `components` block
of `src/mainview/styles.css` for 8 files, imported after
`components/PortAddressDialog.css` with `layer(components)`, in the order the
rules first appeared in the block:

1. `components/ChangesList.css`: `.changes-panel-body`,
   `.changes-panel-empty` (no source draws it now; moved as it was, as issue
   965 kept `.tab-count`), `.changes*`, the compare switch's changes to
   ModeSwitch (`.changes-compare-switch .mode-*`), `.change-group*`,
   `.change-row`, `.change-file*`, `.change-counts`, `.change-added`,
   `.change-removed`, the filter, `.changes-no-match`, `.changes-clean`,
   `.changes-more`, `.changes-files > .sidebar-error`; from the end of the
   block, `.side-panel-refresh svg` with its `@keyframes side-panel-spin`, its
   reduced-motion rule and its `:root[data-away]` rule (kept together, as
   tests/endless-animations.test.ts asks), `.changes-panel .side-panel-footer`,
   `.changes-panel .side-panel-footer .commit-box`, and the
   `@container side-panel (max-width: 279px)` rule for `.change-file-folder`.
2. `components/CommitBox.css`: `.commit-box` to `.commit-top`, `.commit-done`,
   `.commit-output` (GenerateText, GeneratePullRequestDialog, and
   AgentsSection borrow it; the file's head comment says so), and
   `.commit-box > .sidebar-error`.
3. `components/GenerateText.css`: `.spark-button`, `.spark-icon`,
   `.button.spark-button[aria-disabled="true"]`, `.generate-box*` (CommitBox
   and PullRequestPanel draw the box around GenerateButton), `.generate-strip*`,
   `.generated-held*`, `.generated-notice*`.
4. `components/KindLetter.css` (the issue does not name KindLetter; it draws
   the letter in the Changes view, a diff's title, and the Files panel):
   `.change-letter` and its three tones.
5. `components/DiffView.css`: `.changes-diff`, `.diff-title`
   and the title line's parts (FileViewer borrows `.diff-title`, `.diff-path`,
   `.diff-area`, `.diff-editor`, `.diff-reading`, `.diff-notice`),
   `.diff-layout*`, `.diff-body*`, `.diff-header`, `.diff-hunk-header`,
   `.diff-gap*`, the unified `.diff-section`, `.diff-line`, `.diff-number`,
   `.diff-marker`, the added and removed tints, the Split rows and
   `.diff-cell-empty`; from further down, the note targets, `.diff-note-plus`,
   the notable, noting, dragging and shown lines, `.diff-drag-label`, and
   `.diff-note` (DiffView draws the box a note is written in; ReviewNotes and
   ReviewComments draw their notes in it).
6. `components/DiffTab.css` (the issue does not name DiffTab; it draws them):
   `.diff-steps`, `.diff-viewed*`, `.review-toggle*`.
7. `components/DiffText.css`: the tints of a changed word
   (`.diff-line.added .diff-word`, `.diff-line.removed .diff-word`) and
   `.diff-line.note .diff-text`.
8. `components/DiffFind.css`: `.diff-find-bar` and the matches,
   `:where(mark.diff-match)` and `.diff-line .diff-match(.current)`, under
   their comment. DiffText draws the marks.

Each file keeps its rules in their old order, with their comments, plus a
head comment where the first comment did not already say what the file holds.
The comment over `.review-panel` ("The Review section at the foot of the
Changes view") stays in the block with it. The second `.changes-diff` rule
under it, `position: relative; min-height: 0`, joined the first in
DiffView.css, which sets neither. The comment that headed the Changes view
now names ChangesList.tsx and the footer, since the review's rules stay. No
selector list was split.

Left in the block, as another area's: `.diff-note-text`,
`.change-file-comments`, both `.review-head .change-group-title`, and
`.changes-panel .side-panel-footer .review-*` (review, issue 968);
`.diff-editor + .diff-editor`, in the file viewer's rules (issue 967);
`.text-editor-find-*`, TextEditor's find bar, which DiffFind borrows (issue
967).

Code colors: only `.diff-line .diff-word` sets `color` on a span that carries
a `codeHighlightStyle` class, and it is already in `components/diff-words.css`,
imported without a layer. A note line's `.diff-text` holds no highlighted
spans, `:where(mark.diff-match)` colors the mark around the spans, and the
numbers and markers are not highlighted, so no moved rule needed an unlayered
file. diff-words.css's comment now names DiffText.css for the tints.

No component's comment named styles.css for a moved rule. docs/design.md,
"Stylesheets", says where the Generate box and the kind letter live, that a
file tab borrows the diff's title line, and that the diff's matches are
DiffFind's; its sentence on the mode switch now says "files" for Changes and
the diff.

## Ties

A one-off postcss script (kept out of the repository) flattened the old and
new stylesheets, imports inlined, into one entry per selector in the
`components` layer, in cascade order, `@keyframes` left out: 2227 entries
each, the same selectors with the same declarations, before the two
`.changes-diff` rules were joined (one entry fewer after, with the same
declarations between them). It listed every pair whose order flipped and that
shares a property (a shorthand and its longhands count as one), with equal
specificity and the same pseudo-element: 1593 pairs.

- 274 set the same value for every property they share, in the same media or
  container query.
- 1314 have subjects with two classes that never meet on one element: never
  on one line of the interface's source, and not among the classes code puts
  together (`lineTone`'s `diff-line` with `added`, `removed`, `context`,
  `note`, `notable`, `noting`, `drag-anchor`, `shown`, and `diff-cell`;
  `text-editor-find-bar` with `FIND_BAR`'s `diff-find-bar`; `change-letter`
  with `kindTone`'s `modified`, `untracked`, `removed`; SidePanelShell's
  `side-panel`, `chops-panel` and their bodies with `changes-panel` and
  `changes-panel-body`; `change-row writable`; `change-file selected viewed`;
  `change-groups` and `changes-clean` with `refreshing`).
- 5 were checked by hand:
  - `.changes` against `@media (max-width: 640px) .body` (flex-direction), and
    `.diff-line` against `.body` (display, min-width): `.body` is App's one
    wrapper, never a Changes list or a diff line.
  - `.changes-files > .sidebar-error` against `.commit-box > .sidebar-error`
    (margin): one error has one parent, and no element is both the file list
    and the commit box.
  - `.side-panel-refresh svg` against `.markdown-body hr` (height) and
    `.report-choice input` (width, height): an `svg` is never an `hr` or an
    `input`.

## Commands

- A one-off browser probe (kept out of the repository) showed, over the mock
  engine, a worktree's Changes view in Uncommitted with a modified, an added
  and a deleted file, then the modified file's diff tab in Unified, with a
  note being written, in Split, with its search open on "const", the view in
  Base, and the Files panel, in a 1500 and a 900 pixel wide window (the 900
  one shows the layout note instead of Split). It compared every element's
  computed style, its `::before` and `::after` included, once with the old
  stylesheets and once with the new: 14 views, 25845 element states, 0
  different. Two runs on the old stylesheets also matched each other. The
  pull request panel's Generate box, the Generate dialog, the Settings
  instructions, a review thread on a diff line, the Review button with the
  Changes view hidden, a file tab's title, and a side panel under 280 pixels
  were left to the tie check and the tests below.
- `bun run test tests/desktop-stylesheets.test.ts tests/focus-rings.test.ts
  tests/endless-animations.test.ts tests/button-look.test.ts
  tests/changes-icons-browser.test.ts tests/changes-quiet-browser.test.ts
  tests/changes-quiet-long-browser.test.ts tests/commit-box-browser.test.ts
  tests/copy-on-select-browser.test.ts tests/diff-colors-browser.test.ts
  tests/diff-search-browser.test.ts tests/diff-split-browser.test.ts
  tests/discard-files-browser.test.ts tests/files-panel-browser.test.ts
  tests/generate-box-browser.test.ts tests/generate-text-browser.test.ts
  tests/review-comments-browser.test.ts tests/review-gutter-browser.test.ts
  tests/review-helpers-browser.test.ts tests/review-panel-browser.test.ts
  tests/review-tab-browser.test.ts tests/screens-desktop-browser.test.ts
  tests/screens-settings-browser.test.ts tests/search-files-browser.test.ts
  tests/shortcut-keys-browser.test.ts tests/side-panel-rows-browser.test.ts
  tests/stage-files-browser.test.ts tests/tab-names-browser.test.ts
  tests/app-identity.test.tsx tests/changes-tab.test.tsx`: 274 passed. No
  kept screenshot changed.
- After the two `.changes-diff` rules were joined and a comment reworded:
  `bun run test tests/desktop-stylesheets.test.ts
  tests/endless-animations.test.ts tests/changes-tab.test.tsx
  tests/diff-split-browser.test.ts tests/review-panel-browser.test.ts
  tests/screens-desktop-browser.test.ts`: 82 passed.
- `bun run typecheck` and `bun run check:fallow:quick`: passed.
- `bunx --no-install fallow audit --base origin/main`: passed (exit 0, no
  issues in the changed files). As advice it warns of repeated declaration
  blocks, complex selectors, and a font size off the scale in the moved rules,
  which were in styles.css before, and calls `.changes-panel-empty` and
  `.diff-find-bar` unused; `.diff-find-bar` is drawn, by name, from
  `FIND_BAR` in src/mainview/diff-search.ts.
- Not tried: the desktop app, macOS, Windows, and the full suite.

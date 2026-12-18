# Commit graph in the Changes view (issue 836)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137, against real temporary repositories (Git) and the mock
engine in the test browser (the window).

The commit files read uses `git diff-tree --diff-merges=first-parent`, which
needs Git 2.31 or later. Only Git 2.43.0 was tried.

## Commands

- `bun run test tests/commit-history.test.ts tests/commit-graph-lanes.test.ts tests/commit-graph-format.test.ts tests/commit-graph-store.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/preferences.test.ts tests/store.test.ts tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/doc-restore.test.ts tests/file-view-format.test.ts tests/changes-tab.test.tsx tests/changes-panel.test.tsx tests/doc-tabs.test.tsx tests/commit-box.test.tsx tests/settings-search-format.test.ts`:
  436 pass, 0 fail.
- `bun run test tests/arena-sessions.test.ts tests/diff-search.test.ts tests/diff-tab.test.ts tests/doc-tabs-restart.test.ts tests/on-screen.test.ts tests/palette.test.ts tests/pane-saves.test.ts tests/status-alerts.test.ts tests/terminal-sessions.test.ts tests/arena-dashboard.test.tsx tests/arena-header-color.test.tsx tests/check-out-pull-request.test.tsx tests/chops-panel.test.tsx tests/dialogs-parts.test.tsx tests/issue-board.test.tsx tests/review-helpers.test.tsx tests/review-mark-store.test.tsx tests/seen-status.test.tsx tests/settings-search-view.test.tsx tests/settings-search-target.test.ts tests/sidebar-reveal.test.tsx tests/start-work.test.tsx tests/waiting.test.tsx tests/workflows-panel.test.tsx tests/working-agents.test.tsx`
  (the tests that import a module this change touched): 583 pass, 0 fail.
- `bun run test tests/commit-graph-browser.test.ts tests/review-panel-browser.test.ts tests/commit-box-browser.test.ts tests/diff-search-browser.test.ts tests/side-panel-rows-browser.test.ts tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts tests/settings-search-browser.test.ts tests/diff-colors-browser.test.ts tests/diff-split-browser.test.ts tests/review-gutter-browser.test.ts tests/tab-names-browser.test.ts tests/changes-quiet-browser.test.ts tests/changes-icons-browser.test.ts`:
  103 pass, 0 fail.
- `bun run test:screens:update`: 30 pass; it wrote new kept images for
  `changes.png` and `diff.png` (the Changes view now has the graph in its
  footer) and `settings-layout.png` (the Layout section's description names
  the new setting). Each was looked at.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: verdict warn, no
  error. It reports five CRAP estimates on the new functions (no coverage
  file was given, so they are static guesses) and advisory styling notes.

## After the review

The final review found, and this change fixes:

- A file opened over a commit's preview tab left both tabs under one id
  (`openFile` did not drop `commitDiffs`). A store test now opens one over
  the other.
- The graph was not read again after a push, a fetch in a terminal, or
  Refresh. Its key now holds each worktree's sync and the count of the
  view's refreshes; a format test checks a push and a refresh.
- The last fetch read only the main `FETCH_HEAD`; it now takes the newest of
  the repository's and its worktrees'. A test writes a linked worktree's.
- A blob's or a tree's hash was read as a commit's message. The commit is
  now named `<hash>^{commit}`; a test asks for both and gets a failure.
- A subject holding the record separator dropped its commit; only one at
  the start of a line splits commits now, with a test.
- A stopped read left "Reading" up, a later page's failure showed above the
  rows, `git stash list` could run gpg, and a stash's index and date were in
  its tooltip only.

Then:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: verdict warn, six
  CRAP or complexity warnings on new functions, no error.
- `bun run test tests/commit-history.test.ts tests/commit-graph-lanes.test.ts tests/commit-graph-format.test.ts tests/commit-graph-store.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/preferences.test.ts tests/store.test.ts tests/file-view-format.test.ts tests/changes-tab.test.tsx tests/changes-panel.test.tsx tests/doc-tabs.test.tsx tests/commit-box.test.tsx tests/doc-restore.test.ts tests/open-in-editor.test.tsx tests/commit-graph-browser.test.ts tests/review-panel-browser.test.ts tests/commit-box-browser.test.ts tests/screens-desktop-browser.test.ts`:
  377 pass, 0 fail.

## Fixes the change needed in tests that were there

- `tests/diff-search-browser.test.ts`, "the bar opens with the text selected
  in the diff", failed 2 runs in 4 with the graph open: its wait for the
  first colored span came before the diff finished drawing its colors and
  changed words, so the line was drawn again under the selection. It now
  also waits until the diff has not changed for 200 milliseconds. With
  that, 8 runs in 8 passed.
- `tests/file-view-format.test.ts`: its state has `commitDiffs`, and a shown
  commit's diff tab is kept.

## What the tests check

- `tests/commit-history.test.ts`, on a real repository of 61 commits with an
  annotated tag, a linked worktree with a rename, a merge, a spare branch, a
  stash, and a remote whose URL has credentials: the pages are 50 and then
  the rest, a commit made between pages does not shift the second page, All
  reads every branch, a branch by name reads it alone and an unknown one is
  empty, an unlisted worktree reads nothing, a commit's files and one
  file's diff against its first parent (a merge's files are what it changed
  against its first parent), the trial sections' branches, stashes, and
  counts, and every read leaves the refs and files as they were.
- `tests/engine-contract/suites/history.ts`: the four reads answer the same
  shapes from the Bun engine and the mock.
- `tests/commit-graph-lanes.test.ts`: a straight line, a merge, a fork, a
  merge into a lane that waits already, a page that goes on from the one
  before exactly as one long page would, a parent printed before its child,
  and a color carried down its lane.
- `tests/commit-graph-format.test.ts`: the badges and their order, words, and
  colors; the lane colors; the time, author, row label, and tooltip; what
  makes the first page be read again; the short sync and sizes; and the
  commit's diff tab's title and notices.
- `tests/commit-graph-store.test.ts`: the graph starts open on This branch
  and the trial sections folded; the pages through the store; an unlisted
  worktree; a commit's file opens in a preview tab that the next replaces,
  a double click keeps one, Previous and Next go round the files, and
  Close takes it away.
- `tests/commit-graph-browser.test.ts`: the first 50 rows show with the
  worktree's branch badge and lanes, scrolling reads the next page from the
  pinned tips, a click opens a commit's files, a click on a file opens its
  diff in a commit's diff tab, Next file goes on, Close closes it, nothing
  is committed; All reads every branch; with the setting on, a branch in
  Branches is read into the graph and its × goes back; a folded graph reads
  nothing on a reload; in a 420-pixel window the Graph and Review headings
  stay in the panel, the files keep 72 pixels, and the window never
  scrolls.
- `tests/commit-box-browser.test.ts` and `tests/review-panel-browser.test.ts`
  still pass with the graph in the footer: the commit box shows 15 lines
  without scrolling, the files keep their room under a 60-line message, and
  the review's notes and its fold still work.

## After CI's first run

CI failed on tests the change had left behind: `tests/tiling-parts.test.ts`
(its store had no `commitDiffs`), `tests/app-shell.test.tsx` and
`tests/settings-layout-browser.test.ts` (Layout has a Changes group now), and
`tests/webkit-tests.test.ts` (the new browser test was in neither list).
`bun run test tests/app-shell.test.tsx tests/settings-layout-browser.test.ts tests/tiling-parts.test.ts tests/webkit-tests.test.ts`:
81 pass, 0 fail. `TIMBER_APP_TEST_BROWSER=webkit bun test tests/commit-graph-browser.test.ts`
failed here before any test with "The page was never 1300 by 900; the screen
may be too small", so the test is listed as not tried on WebKit.

Later runs on CI:

- On CI's runner, a fetch could read the graph again just after a click on
  a commit, and the new first page closed the opened commit. Now an opened
  commit stays open across such reads (`useOpenedCommit`). In the browser
  test, the click goes to the first row's element itself. Three local runs
  of `bun run test tests/commit-graph-browser.test.ts`: 4 pass each time.
- The fallow job reads coverage only from the unit tests, so the graph's
  components counted as 0% tested, and their CRAP scores failed the audit.
  - The paging went into a pure module, `src/mainview/commit-graph-pages.ts`,
    tested by `tests/commit-graph-pages.test.ts`.
  - `tests/commit-graph-render.test.tsx` draws the rows, the opened commit,
    the note, the trial sections' bodies, and a commit diff's lines.
  - The 29 commit graph tests were run with `--coverage --coverage-reporter=lcov`.
    Their lcov was merged with CI's five shards by
    `bun scripts/lcov-to-istanbul.ts`. Then
    `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`
    printed "No introduced issues in 69 changed files" (exit 0), and
    `bun run check:fallow --coverage coverage/coverage-final.json` exited 0,
    with 0 above threshold.
- CI's WebKit job failed twice in three runs on
  `tests/issue-labels-more-browser.test.ts` ("Never happened: the card showed
  every label"). It passes on main. Its click lands at the card's measured
  place, and the commit graph's first read moved it. The test now waits for
  the graph to finish reading before it measures the cards.
  `bun run test tests/issue-labels-more-browser.test.ts`: 3 pass on Chrome.
  WebKit cannot open its 1300 by 900 page here, so CI is its only run.

## Not tried

- Windows and macOS.
- The desktop build, and the graph in the desktop window.
- A large real repository by hand (the paging is checked with the mock's 140
  commits and a 61-commit repository).
- The full suite.

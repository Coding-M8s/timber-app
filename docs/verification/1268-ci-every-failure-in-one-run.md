# CI shows every failure in one run (issue 1268)

## Cause of the terminal find test's failure

The test typed "needle" a second time, inside a clock that makes a search look
slow, to push the next refresh of the find far past the test. The bar's field
already held "needle", so React saw no change and ran no search: the marks
registered by that call were 0. The last search had been fast, so the refresh
after the next write was due in 250 ms. On a slow run it fired between the
test's count of registered marks and the step, and added its four marks to the
step's one: 5 registered, 1 expected, as in runs 51978882585 and 51982949300.

With `Bun.sleep(300)` added before the step's key press, the old test failed
with exactly that output, and the fixed test file passes (22 pass). The test now
types "Needle", a different value, and waits for that search's four marks. The
screen change test retyped its text the same way, so it could pass without any
slow search having run; it is fixed the same way.

## Runs

On Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Chrome 151:

- `bun run test tests/git-hooks.test.ts tests/release-workflow.test.ts
  tests/webkit-tests.test.ts tests/terminal-find-browser.test.ts
  tests/lcov-to-istanbul.test.ts`: 67 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.
- `bun run test tests/terminal-find-browser.test.ts`, 20 times in a row: the
  test this issue names passed 20 of 20. The file passed 18 of 20: see below.
- The pre-push hook, run with an untracked `tests/zz-unlisted-browser.test.ts`:
  the list test failed, the hook printed `pre-push: "bun run test
  tests/webkit-tests.test.ts" failed, so the push was refused.`, exit 1.
- A test run of five files with one failing, `bun test --parallel=4 --coverage
  --coverage-reporter=lcov`, on Bun 1.4.4 and 1.4.5: exit 1, and `lcov.info`
  held all five sources.
- A missing shard coverage file fails the merge:
  `tests/lcov-to-istanbul.test.ts`.

## A CI run with a failed test

Run 51991165850 on pull request 1275, with a temporary commit, since dropped,
that added a failing test to `tests/release-workflow.test.ts`:

- `test (4/5)` and `test-windows` failed on that test. `test (3/5)` failed on
  "the Orchestration row and board on a phone", which this change does not
  touch.
- `fallow` ran and passed. It printed the warning "A test shard did not pass,
  so the coverage scores below may be too low", merged the five shards'
  coverage, and then the audit ("No issues in 13 changed files") and the check
  of the whole repository ran.
- `check` failed.

## Two other tests that failed at random, fixed on the way

"in a split pane, showing another session closes the bar, and closing a session
with its bar open breaks nothing", in the same file, failed in 2 of the 20 runs
above and in main's run 51988133141. 80 ms after the shown session of a split
changes, `focusShownLater` (src/mainview/tiling/tiling.tsx) focuses its
terminal, after an `import()`. On a busy machine that came after Ctrl+F had
given the find bar the keyboard, and took it back. `focusTab` now leaves the
keyboard where it is when the find bar of that terminal's pane has it. The test
holds the late focus and runs it after the bar opened: it failed without the fix
(21 pass, 1 fail) and passes with it (22 pass). Then the file passed 30 times in
a row.

"upright the cards are square and only the board scrolls down" in
`tests/phone-orchestration-browser.test.ts` failed in both CI runs of this
branch, in main's run 51985043154, and 3 of 3 times here. It scrolled the board
right after its first draw, when the board takes a scroll for its own
(src/phone/use-card-place.ts). A log of the hook showed the scroll heard and
ignored, so no card was held through the turn. The test now waits three frames,
one for the board's observer and two for what it does then; a person cannot
scroll that soon after the first draw. With two frames it passed 20 times in a
row and its file 6 times; the third frame came from review.

- `bun run test` of the doc tab, pane, tiling, focus, terminal find, and phone
  orchestration test files (16 files): 247 pass, 0 fail. `bun run typecheck`,
  `bun run check:fallow:quick`, and the audit: no issues.

## Not tried

Windows, macOS, and the full suite (CI runs it).

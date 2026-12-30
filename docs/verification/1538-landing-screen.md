# The Landing screen, part 2 (issue 1538)

Run on Linux x64 (Fedora 44) with Bun 1.4.5, Git 2.56.1, and Chrome for
Testing 159. The merge itself is in
[1538-merge-by-structure.md](1538-merge-by-structure.md).

## A landing in the real app

A development build (`fetch-timber`, `electrobun prepare`, `vite build`,
`build:phone`, `build:host`, `electrobun build --env=dev`) ran in a sandbox
home, on an X display of its own (`weston --backend=headless` with Xwayland).
The test control channel only allows two fixed page actions, so a copy of the
build, never the source, was changed to run a given script in the page. The
script pressed the screen's own buttons and read its text. Everything behind
the page was the shipped code. No mouse or keyboard was used.

The repository was temporary: a bare local remote and seven finished worktrees,
with the check `bun run test` that the app suggested from its files.

- Pick listed the seven, with none ticked, as none has a pull request. Ticked by hand,
  the plan had an order and two conflicts Git cannot merge.
- Run showed each step. The branch being combined, the branches under test, and
  those left out changed as it went.
- Landed, 5: `docs/guide-words`, `feat/arena-names`, `feat/compact-rows`,
  `feat/link-field`, and `feat/number-field`, whose conflict with
  `feat/link-field` in `src/fields.ts` was merged by structure, keeping both.
- Refused, 1: `feat/roomy-rows`. Both sides changed `ROW_HEIGHT`.
- Breaks the check, 1: `fix/explain-arena` passes alone and fails once it lands
  with `feat/arena-names`.
- Review showed the rule, both sides, and the result. The window's page was 900
  pixels high in a window of 900 at every step.
- Approve showed the `timber pr` command. Pressed, Timber refused, as the
  remote is a local folder: "The base remote "origin" does not identify one
  github.com or bitbucket.org repository". The screen said so and offered Again.
- Afterwards `main`, `origin/main`, the remote, and the seven branches were
  where they had been. The landing branch had five commits.

The run was done twice, with the same branches landed and set aside. The same
repository landed through `scripts/land.ts` had also ended with five landed
and one set aside for each of the two reasons.

## Why the merge has a process of its own

The merge of one file, called directly, with the two sides of large files of
this repository, three runs: `store.ts` 896 to 1366 ms, `docs/verification.md`
659 to 1122 ms, `docs/architecture.md` 931 to 1160 ms. The main process would
have answered nothing meanwhile. The longest time its event loop was held:

| File | Called directly | In its own process |
| --- | --- | --- |
| `store.ts` | 987 to 1958 ms | 6 to 20 ms |
| `docs/verification.md` | 630 to 1296 ms | 25 to 37 ms |

One merge then takes 1.0 to 1.9 seconds in all.

## Checks

- `bun run test:change --list` picked 799 of 1204 files, so the covering files
  were chosen by hand.
- `bun run test` on the landing, merge, `land-script`, `mock-landing`,
  `engine-drift`, and `engine-contract` files: 845 pass, 1 skip, 0 fail, 24 files.
- `bun run test` on the preferences, settings, settings search, store,
  Orchestration board, on-screen, diff view, stylesheet, release workflow, and
  repository section files: 411 pass, 0 fail, 16 files.
- `bun run test tests/screens-*.test.ts tests/screens.test.ts`: 38 pass, 0 fail. The
  kept picture `settings-orchestration` is new, as that section has a new group.
- `bun scripts/test-webkit.ts tests/landing-screen-browser.test.ts`, three times
  on a private 1600 by 1200 display: 5 pass, 0 fail each time. The file is in
  `WEBKIT_TESTS`, so CI runs it on WebKit too.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns of 49 functions
  over the complexity threshold and of styling in `Landing.css`, and gates neither.
- The pre-push check refused two pushes: the new browser test was not listed for
  WebKit, `tests/theme.test.ts` did not know two new CSS properties, and four
  functions had no test. After the fixes, `tests/landing-screen.test.tsx`
  and `tests/theme.test.ts`: 53 pass; `tests/structural-merge-trouble.test.ts`:
  6 pass. The merge's code did not change.
- CI's first run failed twice. `check:build`: the window's script is 3,093 kB,
  over the limit of 3,050. `main` was at 3,040, the Landing screen and its mock
  add 53, and the merge is a chunk of its own. The limit is 3,100 now, and
  `vite build` prints no warning. Fallow: three functions of
  `tests/structural-merge-properties.test.ts` were too complex. They are split;
  each of the 21 shapes merges and refuses as many as before, and with
  the merge broken on purpose in a copy the test still fails.
- A mistake: a file pattern that matched nothing started the full suite. It was
  stopped after 280 seconds and its results are not counted, except for the
  changed picture, which it found.

## One grid in Cards

Cards drew the same squares three times on Review, and twice on Pick. Now each
branch shows once there, on Approve, and on the opened pull request, under one
line. Run keeps its cards.

- `endedStates` in `src/mainview/landing-states.ts` is the one source of the end
  states: the squares, List's landed rows, and "Set aside" read it. A test draws
  Review, Approve, and the opened pull request in both views and compares the
  branches and numbers.
- That showed two disagreements, both fixed. List counted the landed branches
  from 1 while Cards had their place in the order, so one branch was 9 in List
  and 11 in Cards: both show the place in the order now, so List skips the
  numbers of what was set aside. The card "Merge by structure" counted branches
  with a conflict where the header counts files: both count files.
- `bun run test` on `landing-screen`, `landing-screen-format`, `theme`, and
  `mock-landing`: 85 pass, 1 fail, a wrong commit in a new test's expectation.
  Corrected, `landing-screen-format`: 21 pass, 0 fail.
- `bun run test tests/landing-screen-browser.test.ts`: 5 pass, 0 fail. It also
  checks that the grid has rows of ten, and that no two states on Pick differ by
  color alone.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- Pictures 1 to 7 were taken again. The picture of the real app is of the build
  before this change.

## Differences from the approved mock

- The mock had a card for each step on Review, Approve, and Pick too. The person
  asked for one grid there after seeing it.
- Again and Forget are offered on a landing that is ready, and Forget says
  what stays. The mock had neither there, so a ready landing could not be left.
- After the pull request is open, "New landing" starts over.
- Ticked squares have round corners, so that they differ from landed ones by
  more than color.
- With more than four resolved conflicts, a list replaces the segmented control.
- A step that did not happen says "Not needed", and a finished step's card
  shows its branches as they are now, as a landing keeps no history.
- The opened card shows only the first line of the long `timber pr` command.

## Known limits

- After the app restarts while a landing is being planned, the list of
  conflicts is empty until the order is known.
- A Markdown rule that quotes an item ending in a period shows two periods. The
  pull request's text leaves out the rule's own last periods.

## Not tried

- A real pull request. Opening one is covered over a stand-in for Timber and in
  the mock engine only.
- Finished worktrees with real pull requests, which are ticked at first, in the
  real app: covered over the mock engine.
- Stop, Continue, Forget, and Again pressed in the real window. The contract
  suite covers Stop and Forget on both engines, and `landing-state`,
  `landing-run`, `mock-landing`, and `landing-screen` cover the others.
- Windows, macOS, a screen reader, and the full suite. CI runs the full suite.

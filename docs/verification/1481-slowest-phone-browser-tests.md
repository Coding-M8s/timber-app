# The slowest phone browser tests check only what needs a browser (issue 1481)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, Timber 0.5.9, and
Google Chrome 151.0.7922.137.

## Time on the laptop

`bun run test:serial <file>`, old and new file back to back, one run each, with
other work going on (load 3 to 11):

| File | Tests before | Tests after | Before | After |
| --- | --- | --- | --- | --- |
| `phone-diff` | 15 | 7 | 37.3 s | 21.6 s |
| `phone-files-search` | 18 | 7 | 32.1 s | 17.2 s |
| `phone-pinch` | 15 | 6 | 44.9 s | 29.6 s |
| `phone-terminal-dictation` | 20 | 3 | 27.6 s | 6.4 s |
| `phone-sideways` | 18 | 13 | 32.4 s | 24.4 s |
| `phone-terminal-select` | 17 | 6 | 36.1 s | 16.8 s |

The time went mostly to pairing a fresh page for every test and to fixed waits.
Tests are joined into walks, the page's clock is moved in place of waiting for a
long press or a resting finger, and waits after a turn are animation frames. The
kept page of issue 1480 is not used: its record found the gain small, and
there are few pages now.

## Checks removed, and what covers each

| Removed from the browser | Covered by |
| --- | --- |
| `phone-diff`: opening 500 lines at a time up to the limit of lines drawn | `phone-diff-fold`: "opens at most 500 lines at a time...", "counts the room by the hunks' lines and every opened line...", "disables the rows and says why once there is no room"; added first to `phone-diff-screens`: "a gap opened in part says how many lines are left..."; the largest-file walk still taps twice |
| `phone-diff`: no rows for an untracked file | `review-helpers`: "only a file whose diff has it on disk as its new side can be filled in"; `phone-diff-screens`: "a diff that cannot be unfolded has no rows". A staged file edited again is still checked in the browser |
| `phone-files-search`: the demo's Files tab and text search | `phone-demo-engine`: "the demo answers the file browser's calls...", "the demo engine answers a text search of a sample worktree..." |
| `phone-files-search`: a name and a text found among 1,200 files | the same file's walks by name (a file in folders never opened) and by text; the drawn rows it checked are now checked on the 1,000-row tree |
| `phone-sideways`: the manifest sets no orientation | moved to `phone-sideways.test.ts` |
| `phone-terminal-dictation`: an abort that throws | `phone-recognizer-dictation`: "an abort that throws leaves the button idle..." (the words kept, added first) |
| `phone-terminal-dictation`: an end that arrives after the abort | `phone-recognizer-dictation`: "works ten times in a row...", "one that never ends holds it only for the limit..." |
| `phone-terminal-dictation`: a start that throws after words, while begun again | added first to `phone-recognizer-dictation`: "one begun again that is refused is told..." |
| `phone-terminal-dictation`: ends by itself and is started again | `phone-recognizer-dictation`: "one that ends by itself is begun again after the words..." |
| `phone-terminal-dictation`: ends as soon as it began | `phone-recognizer-dictation`: "heard only a moment with no word..." |
| `phone-terminal-dictation`: ten times in a row | `phone-recognizer-dictation`: "works ten times in a row..." |
| `phone-terminal-dictation`: starting until heard, waiting for one that never ends | `phone-recognizer-dictation`: "says it listens only once the microphone is heard", "one that never ends..."; `phone-desktop-dictation`: "the button and its line say what happens..." (the line, added first) |

In `phone-terminal-select`, the test named for swapping ends never crossed them.
A drag in the joined walk now does, in place of it. In `phone-pinch` no check is
removed. It no longer loads with fit to width already saved, and reaches it by
the button instead; `phone-terminal-size-browser`, "Fit to width shows every
column...", reloads the page and checks the fit.

## That the changed waits still catch bugs

Each was put into `src/phone/` for one run of the file, then taken out:

| Bug put in | What failed |
| --- | --- |
| A turn never puts the list's place back | `phone-sideways`: the place in a list |
| The page's own clamp counts as the person's scroll | `phone-sideways`: the place in a list |
| A swipe reaches the program while text is selected | `phone-pinch`: the wheel walk |
| The diff screen is not keyed by its file | `phone-diff`: the Previous and Next walk, and its two quick taps run without the steps before them |
| A rested finger's lift still glides | `phone-pinch`: the first swipe walk |
| An edge scrolls a finger that never moved toward it | `phone-terminal-select`: the edges walk |
| A finger that drifts still long presses | `phone-terminal-select`: the swipe and tap walk |

## Commands

- `bun run test` with the six browser files, `phone-diff-screens`,
  `phone-recognizer-dictation`, `phone-desktop-dictation`, `phone-sideways`,
  `review-helpers`, and `webkit-tests`: 118 pass, 0 fail, twice.
- After the review's fixes, `bun run test` with the `phone-terminal-dictation`,
  `phone-pinch`, `phone-terminal-select`, `phone-files-search`, and `phone-diff`
  browser files: 29 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no dead code,
  complexity, or duplication. It warns that test cases are fewer, which is this
  change.
- Not tried: Windows, macOS, WebKit, a real phone, the full suite.

## The 50 slowest files on CI

Median of each file's time in the `timings-*` artifacts of the five green CI
runs on `main` at b472fa4f, ed56cc36, 77ab990a, e3bf4e8d, and db2936d1, before
this change. All 1,149 files took 4,464 s by those medians, and these 50 took
2,029 s. The sorting is from each file's tests and fixed waits, not from a trial
of shrinking it.

### Can shrink (24)

| File | Median s | Range s | Why |
| --- | --- | --- | --- |
| `dialog-window-browser.test.ts` | 58.3 | 48 to 79 | 33 tests, each a fresh dialog: join walks |
| `focus-return-browser.test.ts` | 55.6 | 54 to 86 | 21 tests or more: join walks |
| `phone-direct-typing-browser.test.ts` | 54.0 | 53 to 63 | walks to join and fixed sleeps; after issue 1174 |
| `phone-colors-browser.test.ts` | 50.9 | 38 to 52 | join walks; its sleeps are a small part |
| `sync-action-browser.test.ts` | 45.1 | 41 to 59 | 25 tests from few pages: join walks |
| `changes-sections-browser.test.ts` | 45.0 | 38 to 61 | 18 tests; what is drawn is tested without a window already |
| `phone-terminal-input-browser.test.ts` | 41.6 | 39 to 57 | fixed sleeps, one of 1.4 s, and 21 tests |
| `phone-changes-browser.test.ts` | 40.0 | 26 to 41 | join walks over one worktree |
| `copy-on-select-browser.test.ts` | 39.1 | 34 to 47 | 30 tests: join walks |
| `commit-graph-browser.test.ts` | 36.8 | 32 to 47 | 12 tests: join walks |
| `chops-panel-browser.test.ts` | 36.5 | 29 to 51 | 28 tests: join walks |
| `phone-places-browser.test.ts` | 36.2 | 34 to 50 | 13 tests: join walks |
| `phone-history-browser.test.ts` | 34.1 | 32 to 41 | fixed sleeps are about 1 s of it: needs its own look |
| `phone-terminal-links-browser.test.ts` | 33.6 | 33 to 43 | join walks; its sleeps are a small part |
| `review-tab-browser.test.ts` | 32.8 | 23 to 38 | join walks |
| `diff-edit-browser.test.ts` | 31.4 | 30 to 45 | join walks |
| `review-saves-browser.test.ts` | 30.6 | 25 to 36 | join walks |
| `phone-tap-choice-browser.test.ts` | 30.4 | 27 to 34 | fixed sleeps are about 1 s of it: needs its own look |
| `search-files-browser.test.ts` | 29.5 | 24 to 38 | join walks |
| `phone-terminal-browser.test.ts` | 29.4 | 27 to 44 | a pairing for almost every test: join |
| `phone-screens-browser.test.ts` | 28.3 | 25 to 39 | join walks on the demo |
| `phone-live-changes-browser.test.ts` | 27.8 | 27 to 31 | join walks; its sleeps are a small part |
| `phone-settings-gear-browser.test.ts` | 26.6 | 24 to 35 | 13 tests and many pages: join walks |
| `phone-plan-limits-browser.test.ts` | 25.8 | 21 to 37 | 15 tests and many pages: join walks |

### Needs the browser (20)

| File | Median s | Range s | Why |
| --- | --- | --- | --- |
| `phone-files-search-browser.test.ts` | 71.8 | 65 to 83 | done here; scrolling, focus, layout |
| `phone-diff-browser.test.ts` | 64.5 | 63 to 81 | done here; colors, layout, long tasks |
| `phone-pinch-browser.test.ts` | 59.6 | 56 to 73 | done here; touch and scrolling |
| `phone-terminal-select-browser.test.ts` | 57.2 | 55 to 75 | done here; touch and copying |
| `phone-sideways-browser.test.ts` | 52.3 | 49 to 67 | done here; layout |
| `screens-settings-browser.test.ts` | 48.0 | 37 to 56 | screenshots |
| `phone-terminal-dictation-browser.test.ts` | 46.8 | 45 to 61 | done here; taps and page events |
| `phone-edit-browser.test.ts` | 44.7 | 42 to 50 | editing by touch |
| `settings-buttons-light-wide-browser.test.ts` | 42.4 | 31 to 60 | button layout |
| `settings-buttons-dark-browser.test.ts` | 42.3 | 33 to 56 | button layout |
| `phone-actions-browser.test.ts` | 37.6 | 25 to 41 | trimmed by issue 1424 |
| `settings-buttons-light-browser.test.ts` | 37.0 | 28 to 50 | button layout |
| `changes-quiet-long-browser.test.ts` | 36.7 | 35 to 38 | 30 seconds of real time is the test |
| `jump-focus-browser.test.ts` | 36.6 | 35 to 55 | where the keyboard ends up |
| `settings-buttons-dark-wide-browser.test.ts` | 35.9 | 27 to 47 | button layout |
| `wheel-routing-browser.test.ts` | 34.6 | 34 to 40 | a real mouse wheel |
| `phone-move-browser.test.ts` | 33.2 | 31 to 41 | drag by touch |
| `phone-field-size-browser.test.ts` | 30.6 | 29 to 38 | computed font sizes |
| `side-panel-rows-browser.test.ts` | 29.1 | 28 to 48 | row layout |
| `phone-files-browser.test.ts` | 26.2 | 26 to 33 | one walk of the Files tab, six tests |

### Not a browser test (6)

| File | Median s | Range s | Why |
| --- | --- | --- | --- |
| `engine-contract/bun.test.ts` | 83.8 | 83 to 107 | real Git, Timber, or processes |
| `phone-arenas-real.test.ts` | 51.2 | 30 to 58 | real Git, Timber, or processes |
| `done.test.ts` | 36.5 | 36 to 49 | real Git, Timber, or processes |
| `repository-list.test.ts` | 31.1 | 28 to 48 | real Git, Timber, or processes |
| `phone-removal.test.ts` | 30.5 | 25 to 36 | real Git, Timber, or processes |
| `terminals.test.ts` | 29.2 | 28 to 31 | real Git, Timber, or processes |

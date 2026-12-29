# Desktop browser and real Git tests: the same checks in less time (issue 1508)

Run on Linux x64 (kernel 7.3.9, 18 cores) with Bun 1.4.5 (`.bun-version` is
1.4.4), Git 2.43.0, Timber 0.5.10, and Google Chrome, with other work going on
(load 4 to 11).

## Where the time went

Browser files: each test loads its page again, and loads were about a third to
a half of a file's time (`dialog-window-browser`: 34 loads, 13 to 18 s of 36 to
45 s). The test server sent no cache headers, so every load fetched and
compiled the app's development build again. The server now lets the browser
keep the built scripts. Tried and left out: a minified test build (no gain) and
asking every 5 ms, not every 25, whether the page is ready (no gain). The rest
of a file's time is calls to the browser that wait for a frame, and the app
drawing.

Keeping the scripts was measured on CI: four runners each ran the 204 browser
test files that do not import `support/phone-page` four times, twice with no
header and twice with scripts kept, in turn (run 52434401325). Each runner was
faster with scripts kept, by 7% to 11% a round, and the sum of the per-file
medians fell from 2891 s to 2652 s (8.3%). The 8 rounds with scripts kept had
no failure (1424 tests each).

Keeping every built file, not only scripts, was tried first and left out. The
commit graph's "a row moved from under the pointer" test failed in 2 of 10 runs
of the pull request's CI, and in 7 of 20 runs of shard 1/8 against 0 of 20 with
no header, the same files in the same order (run 52429537585): after the rows
moved under a resting pointer, Chrome left `:hover` on the row that had gone
and sent no `pointerleave`. With scripts only kept it failed in 0 of 20 runs of
that shard (run 52432073700). Which of the other files brings it on, and why,
is not known.

Real Git files: the time is the runs of the installed Timber that the code
under test makes, about 0.1 to 0.4 s each.

| File | Timber runs | Time in Timber | File's time |
| --- | --- | --- | --- |
| `engine-contract/bun` (before the split) | 263 | 36 s | 43 s |
| `repository-list` | 133 | 23 s | 24 s |
| `phone-arenas-real` | 61 | 20 s | 21 s |
| `done` | 76 | 21 s | 25 s |
| `phone-removal` | 66 | 15 s | 15 s |

Git itself is a smaller part: 1.6 to 8 s of each file's time, summed over its
processes. A prepared repository was not copied: most files make theirs once.
`phone-arenas-real` makes one for each test (7 s of 18 s), and 5 s of that is
Timber making the arena, whose attempts Git and Timber keep by absolute path,
so a copy would have to be edited by hand. No real Git test was changed for
speed.

## The split files

The three slowest files whose parts are independent are two files each. Test
bodies are unchanged. A split shortens the longest file, not the total: each
new browser file starts a browser of its own.

| Before | After |
| --- | --- |
| `dialog-window-browser` | that file (issue 837) and `dialog-remember-browser` (issue 838) |
| `focus-return-browser` | that file (palette, and back in the window) and `focus-return-rows-browser` (issue 1145) |
| `engine-contract/bun` | that file (the window's build) and `engine-contract/phone` (a phone's build) |

The original three files and the six new ones, run with `bun run test:serial`
and a JUnit report, name the same 220 tests with the same number of assertions
each, 890 in all. The only addition is `engine-contract/phone`'s own "finds the
installed Timber, so its suites are not skipped", so 221 tests and 891
assertions.

The new browser files are in `NOT_ON_WEBKIT_YET`, each with the reason of the
file it came from. `tests/timings.json` is left to the weekly refresh, so until
then the new files are balanced as files with no time.

## Times on CI

Seconds. Before is the median of five green runs of `main` (52385934620, 52386496672, 52405898905, 52405974534, 52411900433). After is the median of the ten CI attempts of `f730ccb3` (run 52443289851).

| File | Before | After |
| --- | --- | --- |
| `dialog-window-browser` | 49.8 | 28.3 |
| `dialog-remember-browser` (split from it) | | 32.6 |
| `focus-return-browser` | 65.8 | 24.0 |
| `focus-return-rows-browser` (split from it) | | 31.1 |
| `engine-contract/bun` | 97.1 | 57.0 |
| `engine-contract/phone` (split from it) | | 28.3 |
| `dialog-frames` (a comment only) | 0.2 | 0.3 |

No real Git test was changed for speed. The slowest, unchanged, moved only with the runner: `repository-list` 33 to 37 s, `phone-arenas-real` 48 to 46 s, `done` 42 to 38 s, `phone-removal` 20 to 28 s.

## Ten CI runs

| Attempt | Result |
| --- | --- |
| 1, 3, 4, 8, 9 | passed |
| 2 | a phone test's setup hook timed out after 60 s (`git add theirs.txt`, `tests/support/phone-page.ts:98`) |
| 5 | `phone-terminal-dictation-browser.test.ts:171` |
| 6 | the same dictation test; on Windows, `issue-link` "the reads of one repository run one after another" |
| 7 | the same dictation test; `phone-history-browser.test.ts:249` |
| 10 | `phone-history-browser.test.ts:249` |

No test in a file this pull request changes failed, and no failed test loads its page from the changed test server: the phone tests use the app's phone server. The dictation and history failures are in issue 1527, fixed by #1532, which was merged after these runs, the `issue-link` one also failed in an earlier run without this change (52048823897), and the setup timeout was not seen in the 36 earlier failed runs read. The three named tests passed all ten attempts of the earlier commit `1d11904c`, which has the same phone code.

The first version kept every built file. In ten CI runs of `1d11904c` (run 52419609358), attempts 1 to 7 passed; 8 and 9 failed in `commit-graph-browser` ("the card went with its row"); 10 failed in `phone-swipe-browser.test.ts:121` and `phone-terminal-select-browser.test.ts:182`, both served by the app's phone server; #1532 fixed those too.

## Commands

- `bun run test` with the two dialog files, the two focus files, the two engine
  contract files, `webkit-tests`, `engine-drift`, and `refresh-timings`: 328
  pass, 0 fail.
- `bun run test` with `changes-icons-browser`, `files-panel-browser`,
  `phone-keep-browser`, `phone-clean-up-browser`, and `screens-phone-browser`
  (the ones that watch requests, or load a page from the changed server): 27
  pass, 0 fail.
- After the rebase onto `main`, `bun run test tests/webkit-tests.test.ts`: 2
  pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns of one
  clone, the hook setups of the two new support files.
- The pull request has the time of each of the 204 browser files, with and
  without the header.
- Not tried: Windows, macOS, WebKit on this machine, the full suite.

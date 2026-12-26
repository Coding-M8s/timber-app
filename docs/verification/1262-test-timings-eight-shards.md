# Weekly test timings, a split phone terminal test, eight shards (issue 1262)

Run on Linux x64 (18 cores) with Bun 1.4.5 (`.bun-version` is 1.4.4), Git 2.43,
and Google Chrome 151.

## Locally

- Before the split, `bun run test tests/phone-terminal-browser.test.ts`: 60
  pass, 0 fail, 154 seconds.
- After, `bun run test tests/phone-terminal-browser.test.ts
  tests/phone-terminal-input-browser.test.ts
  tests/phone-terminal-dictation-browser.test.ts
  tests/phone-terminal-size-browser.test.ts`: 60 pass, 0 fail, 57 seconds. The
  JUnit reports of the two runs name the same 60 tests.
- `bun run test:serial` on the four files: 60 pass, 0 fail, so the shared setup
  works with one process too.
- `bun run test` on the four files, `tests/refresh-timings.test.ts`,
  `tests/release-workflow.test.ts`, and `tests/webkit-tests.test.ts`: 88 pass,
  0 fail.
- After the dictation file's two settings tests moved to the input file, the
  four files again: 60 pass, 0 fail, the same 60 test names.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no findings.
- `bun scripts/refresh-timings.ts` on the `timings-*` artifacts of three main
  runs (52004239164, 52000601722, 51995235620): drift 0.242 under the limit of
  0.25, file left as it was.

## In CI

The time of `check` is from the start of the run's first job to the end of
`check`, so that waiting behind an earlier run on the same branch is left out.

| Run | Shards | `check` | `test` jobs | `webkit` jobs |
| --- | --- | --- | --- | --- |
| 52004239164 (main, before) | 5 and 2 | 314 s | 224 to 285 s | 184 to 238 s |
| 52000601722 (main, before) | 5 and 2 | 314 s | 203 to 279 s | 155 to 217 s |
| 51995235620 (main, before) | 5 and 2 | 320 s | 183 to 290 s | 151 to 276 s |
| 52008179105 (this change) | 8 and 3 | 357 s | 142 to 204 s | 117 to 196 s |
| 52010242081 (this change) | 8 and 3 | 306 s | 108 to 201 s | 102 to 158 s |
| 52011114652 (this change) | 8 and 3 | 264 s | 134 to 208 s | 117 to 162 s |

The first two runs of this change waited behind other runs: their jobs started
up to 3 minutes after the first one. In the last, no job started more than 14
seconds late, so it is the one to compare: `check` took 264 seconds against 314
to 320. The issue estimated about 3 minutes.

The organization is on GitHub's Free plan, which runs 20 standard jobs at once.
A run now starts 15 jobs at once instead of 11, so two runs at a time wait for
each other more than before.

The one file before the split took 181 to 210 seconds in CI. In run
52011114652 the four took 54, 58, 65, and 69 seconds, and `tests/timings.json`
holds those. In the two earlier runs, with two dictation tests still in the
dictation file, it took 67 and 69 seconds and the other three 48 to 55. The
dictation file is over the issue's 60 seconds: its tests mostly wait for the
quiet time to run out.

## Not tried

- The weekly workflow itself, which GitHub runs only from `main`. It also needs
  "Allow GitHub Actions to create and approve pull requests", which the
  organization did not allow when this was written: turning it on for the
  repository answered HTTP 409.
- Windows, macOS, and the full suite locally.

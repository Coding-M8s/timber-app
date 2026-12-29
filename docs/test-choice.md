# What a short test run misses

`scripts/test-choice.ts` and the **Measure a test choice** workflow
(`.github/workflows/test-choice.yml`) score a way of choosing which test files
to run: how many bugs the full run catches that the chosen files do not, and
how long the chosen files take (issue 1505). Run it on GitHub Actions, not on a
laptop: it runs tests for hours.

## Running it

Start the workflow by hand, in the Actions tab or with:

```bash
gh workflow run test-choice.yml -f choice='bun "$CHOICE_TOOLS/scripts/my-choice.ts"'
```

To score [`test:change`](test-change.md), record the map at the commit being
measured, so that planted bugs are chosen for as in daily use; past changes are
compared with their own base and the newer map is taken to describe it:

```bash
gh workflow run record.yml --ref <branch>   # once it ends, once more
gh workflow run test-choice.yml --ref <branch> -f map='<id> <id>' \
  -f choice='bun "$CHOICE_TOOLS/scripts/test-change.ts" --paths --as-recorded --base "$CHOICE_BASE"'
```

| Input | Meaning | Default |
| --- | --- | --- |
| `choice` | The command to score. Empty scores the baselines alone. | empty |
| `map` | Runs of [Record test dependencies](test-records.md) on one commit, separated by spaces, whose maps the command is given, united, in `TIMBER_TEST_MAP`. | empty |
| `part` | `development` or `sealed` ([below](#the-seed-and-the-sealed-part)). | `development` |
| `seed` | Orders the sample; a sealed run's also chooses its cases. | the committed one |
| `bugs` | Planted bugs. | 200 |
| `group` | The most bugs planted together under the full suite. | 12 |
| `merged` | The most merged pull requests to time, newest first. | 100 |
| `jobs` | The most jobs at once. | 8 |

The report is in the run's summary and its `report` artifact.

## The command being scored

It is any shell command. It runs in a checkout of the change, with:

- `CHOICE_BASE`: the commit to compare with,
- `CHOICE_TOOLS`: the checkout of this tool, so that a script which a past
  commit does not have still runs.

It prints the test files to run, one path a line, relative to the checkout. On
a case where it prints a path that is no test file there, exits nonzero, or
runs out of time, it counts as picking no file: a miss when the full run
catches the bug. The report says how many cases it failed on, and leaves them
out of its times. The baselines are scored as ever.

It is not handed the seed or a token, but it is not isolated from the runner
either, so score a sealed run only with a command you have read.

Three choices are scored in every run without being asked: the full suite,
`bun test --changed` (`scripts/choose-changed-tests.ts`), and the same without
the browser tests (`*-browser.test.ts`).

## The cases

**Planted bugs** (`scripts/test-choice/plant.ts`) are small edits of
`src/**/*.{ts,tsx,css}`, found in the syntax tree: a flipped condition, a
removed call, a changed number or boolean, a dropped style rule. The sample
takes the kinds in turn, so read the results by kind too: real bugs are not
spread that way, and style rules, which few tests reach, are many of the
misses.

Each bug is first planted alone under the files the choices picked. The full
run includes them, so a bug they catch needs no full run. The bugs no choice
caught are planted together, at most one in a file and `group` in a group (each
shard groups its own, so groups are often smaller), and every test file runs.
A file that fails is narrowed down by halving the group. Those bugs leave the
group and the run goes round again, since one bug can hide another.

**Past changes** (`scripts/test-choice/collect.ts`), since 2026-11-16:

- Merged pull requests, for the test time of a real change. No test runs.
- Failed pull request runs of CI whose log names a test file that failed. The
  merge CI tested is made again, and the named files run. Runs from forks are
  left out, as are failures of the Windows, WebKit, and desktop jobs.

## What is counted

- A failure is real when it repeats with the change and the same test passes
  without it. Others are listed as flaky.
- A file that does not load, crashes, or hangs fails as a whole, under the
  name `(the file)`.
- **Caught by the full run**: some test fails for real. **Missed**: the choice
  picked no file in which one does.
- **Escaped both**: every test passes with the bug. Not a miss.
- Also apart: bugs that fail a file only together, past runs that did not fail
  again or could not be rebuilt, errors, and cases there was no time for. None
  of them counts as caught, missed, or escaped.

The full run is what `bun run test` runs on Linux. The desktop test, the WebKit
run, and Windows are not part of it.

The first figures for the three built-in choices are in
[the record of issue 1505](verification/1505-measure-test-choice.md#baselines).

## Time

For each change and choice, two figures, with their median, 90th percentile,
and worst:

- **Sum of file durations**, from `tests/timings.json` (a past commit's own
  first; the median for a file in neither).
- **Job minutes**, as CI would run those files: four workers a job, 30 seconds
  of setup, as many jobs as keep each no longer than one of the full suite's
  eight, each job rounded up to a whole minute. It is computed, not measured.

## The seed and the sealed part

A case is named by where it is (`src/a.ts:12:3:removed-call`, `run-123`,
`pr-45`). Its name and a committed seed put half of all cases in the
**development** part, the same for everyone. Of the other half, the sealed
seed holds back two thirds: the **sealed** part is a third of all cases, chosen
by the seed, and no development run can show one of them. A planted bug's name
holds its line and column, so that is so of runs on one commit: once `main`
moves, some bugs change names, and with them parts.

- Keep the sealed seed out of the repository. It is 32 or more random hex
  characters (`openssl rand -hex 32`), as the result files are public and a
  short seed could be guessed from them.
- A sealed run prints counts only. Its result files are encrypted with the
  seed, and only the report job, after every shard has ended, decrypts them.
- The report names what was missed. Two sealed runs with different seeds share
  about two thirds of their cases, so after one report a second draw is only
  partly unseen.

## Limits of a run

A shard starts no new case after its time (five hours, an hour and a half of it
kept for the groups) and reports the rest as not finished. What the groups
settle is saved as they go. A shard that left no results is counted at the top
of the report.

Collecting reads each failed run's logs with the workflow's token, which GitHub
allows 1,000 requests an hour for the whole repository. Past that it waits for
the next hour, so the job can take some hours, and other workflows' requests in
the same hour can be refused.

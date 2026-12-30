# Test records

A test record says what one test file depends on. The **test map** holds the
record of every test file at one commit. [Choosing which tests a change can
break](test-change.md), and [reusing a result another worktree
has](test-change.md#reusing-results), are both built on it, so
the rule throughout is: a dependency that cannot be followed is named as
unknown, never left out.

## Making records

```bash
bun run test:record /tmp/records                        # every test file (slow)
bun run test:record /tmp/records tests/a.test.ts        # a few
bun run test:record /tmp/records --shard=1/8            # one shard of eight
bun scripts/record/cli.ts merge map.json.gz a/map.json b/map.json
bun scripts/record/cli.ts compare a/map.json b/map.json
```

A recording runs on Linux only, needs `strace`, and follows Chrome, not
WebKit. It writes `<dir>/map.json`, `<dir>/times.json` with each file's time,
and `<dir>/logs/` for the files that did not pass. It is opt in: a normal
`bun run test` does none of it.

The [Record test dependencies](../.github/workflows/record.yml) workflow
records every file in eight shards and merges them. It runs by hand, on a
pull request that changes the recorder, and on `main` when
[the nightly look](../.github/workflows/record-nightly.yml) starts it: after a
night with something merged, or before the last map is deleted. A run with a
failed job is not taken for a map, so the last good one stays in use.

## How it works

1. **Each test file runs alone under `strace`**, so every file that any of its
   processes opens is seen: Bun, Git, Timber, Chrome, shells. By default each
   file read this way is a dependency **as a whole**. Everything below only
   makes that finer.
2. **Functions of `src`** are followed by instrumenting the source
   (`scripts/record/functions.ts`): each function body tells when it first
   runs, and each file when its load-time code does. Bun is served
   instrumented copies by a preload (`BUN_INSPECT_PRELOAD`, so programs Bun
   starts get it too), and does not then open the real file. So an open of a
   real `src` file is a read of it as something else, and names the whole
   file.
3. **Pages** of browser tests come from two builds, made once per recording
   with the same instrumentation. `tests/support/browser.ts` has each Chrome
   tab report the functions that run, as they first run, and ask Chrome which
   CSS rules it used. Chrome looks up no name during a recording.
4. **Listings** of folders by Bun code are told by the preload, since Bun's
   module resolver opens folders all the time. Other programs' opens of
   folders are seen by `strace`.
5. **A journal** file takes what the processes say; the runner reads it with
   the trace and writes the record (`scripts/record/record.ts`).

Chrome's own coverage is not used: it gives offsets in a built file, loses a
page's data when the page reloads itself, and would give Bun and the page
different rules.

## Format

`map.json`, one JSON object:

```jsonc
{
  "version": 1,
  "commit": "<sha>",           // "-changed" is added when the tree had changes
  "platform": "linux",
  "versions": { "bun": "...", "git": "...", "timber": "...", "chrome": "...", "chrome-pinned": "..." },
  // Every function body of each file named in a "ran", numbered from 1 in this order:
  // [startLine, startColumn, endLine, endColumn, name]. Columns are from 1, the end just past
  // the body. Parameters and signatures are not part of a body.
  "source": { "src/shared/x.ts": [[3, 30, 9, 2, "parse"]] },
  // What each page build read as whole files and packages, besides the instrumented files.
  "builds": { "pages": { "files": ["vite.config.ts"], "packages": ["react"], "absent": [], "listed": [] } },
  "tests": {
    "tests/x.test.ts": {
      "ran": { "src/shared/x.ts": [0, 1] },   // 0: its load-time code; the rest: function bodies
      "files": ["tests/fixtures/a.json"],     // read as whole files
      "checked": ["src/shared/y.ts"],         // asked whether it is there, never opened
      "absent": [".mailmap"],                 // looked for and not found
      "listed": ["docs/verification"],        // folders listed, maybe with all their folders
      "outside": ["~/.gitconfig"],            // read outside the project, under the home folder
      "packages": ["react"],                  // under node_modules
      "programs": ["git", "timber", "chrome"],// "chrome-pinned" is the screenshot tests' Chrome
      "builds": ["pages"],                    // page builds used: see "builds" above
      "sheets": ["src/mainview/styles.css"],  // source style sheets its pages loaded
      "rules": ["@media (max-width: 600px) | .sidebar .row"],
      "rulesPartial": "a page left its document by itself",
      "skipped": ["a test name"],
      "unknown": ["reached the network: 93.184.216.34 (git)"]
    }
  }
}
```

Empty fields are left out.

### Rules for readers

- A test file that is not in `tests`, or has `unknown`, depends on anything.
  Its other fields are then only a lower bound. [`test:change`](test-change.md#unknown-and-missing-records)
  takes a page's window and a browser's last words as lost and no more.
- A test that uses a build depends on everything that build's record holds.
- Compare a change with `source` by character position. A change inside a body
  belongs to the innermost body that holds it, and reaches the tests whose
  `ran` has that number. Any other change is load-time code and reaches every
  test whose `ran` has the file. An insertion belongs to the innermost body
  strictly around that point. A reader that compares syntax trees may narrow
  a load-time change to what reads the changed value, as
  [`test:change`](test-change.md#code) does.
- A file that was deleted, renamed, or no longer parses reaches every test that
  names it anywhere. A new file has no record: the reader needs its own rule.
  [`test:change`](test-change.md#code) picks the tests that ran any of a removed
  file or read it whole.
- A file in `files` reaches the test whatever part of it changed. Function
  detail never narrows that.
- `checked`: only the file's being there matters, so removing or renaming it
  reaches the test and editing it does not.
- `absent`: a new file at that path reaches the test.
- `listed`: a file added, removed, or renamed in that folder, or anywhere
  below it, reaches the test.
- `programs`: a different version of one, as `versions` names them, reaches
  the test.
- `outside`: a result may be reused on another machine only when these files
  are the same there.
- A change that breaks a page build, such as removing an export another module
  imports, fails every test that uses the build, not only the pages that load
  the module.
- CSS: `rules` may narrow only an edit of declarations in a rule that stays,
  or the removal of a whole rule. An added rule, a changed selector or at-rule
  condition, `@keyframes`, `@font-face`, and anything else reaches every test
  with the file in `sheets`. With `rulesPartial`, treat every rule of `sheets`
  as used. [`test:change`](test-change.md#style-sheets) narrows added rules,
  and the short records, by the classes a selector needs.
- Pins: `bun` is `.bun-version`, `timber` is `timber-pin.json`,
  `chrome-pinned` is `chrome-pin.json`. A change of `bun.lock` reaches the
  tests and builds that list the changed package.
- `skipped` names the tests that did not run. Where a machine would skip
  differently, the record says too little for it.
- Publish the union of several recordings of one commit (`merge` makes it):
  code that runs only sometimes is otherwise missed. `merge` refuses maps made
  with different versions of a program, as CI shards can be while GitHub rolls
  out a new runner image.

### Why a record is unknown

| Reason | Meaning |
| --- | --- |
| `did not pass while recorded`, `did not end` | It may have stopped early. It is tried twice. |
| `was not recorded` | A test file with no record. |
| `tests were skipped where ... is missing` | A program the tests need was not installed. |
| `reached the network: ... (program)`, a name server too | The result depends on something outside. |
| `read the project's Git data` | It depends on the history or the index. |
| `started a browser whose pages were not followed` | A Chrome not started by the test support. |
| `a page opened a window, which is not followed` | |
| `a page started a Worker, ...` | |
| `a browser was gone before it told all it ran` | |
| `a page loaded a built style sheet of another build` | |
| `started a Worker, which the recorder cannot follow` | |
| `used io_uring, which the recorder cannot see into` | |
| `records other tests, ...` | The recorder's own test: a traced process cannot be traced again. |

## Limits

- Two recordings of one commit differ. Which functions run and which CSS rules
  Chrome uses depend on timing where work is left to timers or the background,
  so publish the union.
- A page that reloads itself loses the CSS rules of the first load, and its
  record says `rulesPartial`. Function detail is not lost.
- Fallow's cache (`.fallow/`) is not recorded: a cache does not change a
  result.
- The downloaded Timber (`vendor/`) is recorded as the program `timber`, with
  its version, not by its files.
- Records describe a Linux run on Chrome. Code that runs only on Windows,
  macOS, or WebKit is not in them.
- Environment variables, the clock, and the machine's speed are not recorded.
- A name looked up through a local service's socket, as `systemd-resolved`
  offers, is not seen.
- What a running program outside the test's processes does, such as a system
  service reached through a local socket, is not followed.
- A file Git ignores, such as a build's output, is recorded like any other
  file of the project, so a reader that hashes what a record names has to
  take it from the disk.
- A test that builds with Vite or `Bun.build` itself, or starts a program
  without the preload, names every source that reads as a whole file.

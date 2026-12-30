# Contributing to the Timber app

Bug reports, platform reports, and focused pull requests are welcome.

## Before you start

- Report bugs and propose features through
  [GitHub issues](https://github.com/Coding-M8s/timber-app/issues/new/choose).
  Problems with the Timber CLI itself belong in
  [Timber's issues](https://github.com/Coding-M8s/timber/issues).
- Report security problems privately; see [SECURITY.md](SECURITY.md).
- Open an issue before a pull request that changes behavior, so the scope can
  be agreed first. Small fixes and documentation corrections can go straight to
  a pull request.
- Some things are out of scope: a built-in code editor, and reimplementing
  Timber's worktree rules in the app.

## Licensing of contributions

The app is source-available under the
[MIT License plus Commons Clause v1.0](LICENSE), not an OSI-approved open-source
license. By submitting a contribution you confirm that you have the right to
submit it and agree that it is licensed under those same terms.

## Set up

You need Git and Bun 1.4.4. On Linux, the desktop app also needs the
[libraries an installed app does](docs/install-linux.md#what-you-need).

```bash
bun install --frozen-lockfile
bun run dev:web
```

`bun run dev` runs the desktop app. Its first run downloads the Electrobun
toolchain into `~/.hutch/` and the SDK into the project's `.hutch/`. It uses
the newest Timber release on your PATH, or the pinned one after
`bun run fetch:timber` (see
[the bundled Timber](docs/architecture.md#the-bundled-timber)).

Before a pull request:

```bash
bun run typecheck
bun run check:fallow:quick
bun run test
```

`bun run check:fallow` runs [Fallow](https://fallow.tools/docs/) over the
whole repository and fails on unused files, exports, types, and
dependencies, on import cycles, and on health: a function over Fallow's
default limits of complexity (cyclomatic 20, cognitive 15) or of risk
(CRAP 30). Its settings, and the reason for each thing it is told to
ignore, are in `.fallowrc.json`; no limit is raised and there is no
baseline. It does not fail on duplication. CRAP scores a function from its
complexity and how much of it the tests run, so the full check needs
measured coverage: run `bun run coverage` (the whole suite, a few minutes)
first, or it estimates coverage and fails on about two hundred functions.
For a check in seconds, `bun run check:fallow:quick` runs everything but
health. CI runs `check:fallow` with the coverage the test shards measured,
on every pull request and on main.

On a pull request, CI also runs
`bunx --no-install fallow audit --base origin/main`, which checks only the
code the change touches, complexity and duplication included, so a pull
request fails on what it adds. Run by itself, that command estimates coverage
(unless `coverage/coverage-final.json` is there) and passes functions CI then
fails. `bun run check:audit` is the same audit with measured coverage, and the
pre-push hook (below) runs it:

- It runs the test files that import what the branch touched
  (`bun test --changed`, from where the branch left `origin/main`), without the
  browser tests, and audits with their coverage. A change with no TypeScript or
  JavaScript file runs no test.
- It takes seconds for a change few tests import, and one to two minutes for a
  change to a widely imported file such as the store or the `Engine` contract,
  which most changes here are. Every push pays it, an amend or a rebase too.
- It can report a function that only tests it did not run cover: a browser
  test, or a test that reaches the function by another way than an import. Then
  run `bun run coverage` and `bun run check:fallow`; if they pass, push with
  `git push --no-verify`.
- It does not see everything CI does. CI also checks the whole repository, so a
  change can fail there on a function in a file it does not touch, and CI
  audits the branch merged with `main`, not the branch as it is.

When CI fails on CRAP, test the function or split it. How coverage reaches
Fallow, and what it leaves out, is in
[the architecture](docs/architecture.md#test-coverage-for-fallow).

`bun run dev:web` shows the interface in a browser with sample data and is the
fastest way to work on it.

`bun install` turns on the repository's Git hooks in `.githooks` by setting
`core.hooksPath` for the clone and all of its worktrees (its `prepare` script,
`scripts/install-hooks.ts`). A clone that already points `core.hooksPath`
somewhere else keeps its setting. To turn them on by hand:

```bash
git config core.hooksPath .githooks
```

- `commit-msg` refuses a commit message with AI attribution.
- `pre-push` fetches `origin/main`, then runs `bun run typecheck`,
  `bun run check:fallow:quick`,
  `bun run test tests/webkit-tests.test.ts` (every browser test is listed for
  [WebKit](docs/decisions/0003-webkit-browser-tests.md) or says why not), and
  `bun run check:audit` (above, last because it takes longest) in that order.
  It stops at the first that fails, names it, and refuses the push. It clears
  the variables Git gives a hook, such as `GIT_DIR`, so that a test's own
  temporary repository never acts on yours.
  It checks the working tree, not only the commits being pushed, and refuses to
  run without `node_modules`. A push that only deletes branches runs no check.
  `git push --no-verify` skips it. It always audits against `origin/main`, so
  in a fork where `origin` is your fork, keep your fork's `main` up to date.

A worktree runs the hooks its checked-out commit has, so a branch cut before
a hook was added gets it once rebased onto `main`.

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev:web` | Interface in a browser, sample data, hot reload |
| `bun run dev:phone` | [Phone page](docs/phone.md#the-demo) in a browser on the demo (sample data), port 5174 |
| `bun run start` | Desktop app, built once; ends when the window closes |
| `bun run dev` | Desktop app, rebuilt and relaunched on change. [Keeps watching](docs/architecture.md#desktop-development-commands) after the window closes (Ctrl+C stops it) |
| `bun run dev:hmr` | Desktop app with interface hot reload; ends when the window closes |
| `bun run test` | Unit tests in parallel ([running tests](#running-tests)), including Git tests in temporary repositories. The ones that list real repositories need Timber and are skipped without it. A few drive an installed Chrome or Chromium (`CHROME_BIN` names another) and are skipped without one. On Linux x64 the screenshot tests need `bun run fetch:chrome` first |
| `bun run test:desktop` | Build the app and test it under xvfb: quit and start again, pane Copy and Paste, and tab drag, Linux only ([the desktop test](docs/architecture.md#the-desktop-test)) |
| `bun run test:webkit` | The browser tests listed for WebKit, in WebKitGTK through WebKitWebDriver under xvfb, Linux only ([browser tests](docs/architecture.md#browser-tests)) |
| `bun run typecheck` | Type check without the Electrobun toolchain |
| `bun run typecheck:desktop` | Type check against the real Electrobun SDK |
| `bun run check:fallow` | Unused files, exports, and dependencies, import cycles, and complexity and risk scores; run `bun run coverage` first ([Fallow](#set-up)) |
| `bun run check:fallow:quick` | The same without complexity and risk scores, in seconds |
| `bun run coverage` | Every test with coverage, written to `coverage/` for Fallow's risk scores ([how](docs/architecture.md#test-coverage-for-fallow)) |
| `bun run build:web` | Build the interface only |
| `bun run check:build` | Build the interface and fail on any warning, as CI does |
| `bun run build` | Build the desktop app |
| `bun run pin:timber` | Bundle the newest Timber release ([raising it](docs/releasing.md#raising-the-bundled-timber)); `--check` only says whether it is bundled |
| `bun run icons` | Remake the [app icons](docs/architecture.md#app-identity) from the logo (needs ImageMagick) |
| `bun scripts/record-readme-demo.ts` | Record the README's demo again after the interface changes, or only the scenes named after it (needs Chrome and ffmpeg) |

`bun run build` makes an installer, not an app that runs in place: running
`build/stable-linux-x64/Timber/bin/launcher` replaces the Timber you have
installed. See
[installing the Linux build](docs/architecture.md#installing-the-linux-build).

## Running tests

On Linux x64, run `bun run fetch:chrome` once first: without the
[screenshot tests](#screenshot-tests)' Chrome, their three files fail, and
`bun run coverage` stops before it writes its map.

What a shorter run would miss is measured on GitHub Actions; see
[docs/test-choice.md](docs/test-choice.md).

While working, `bun run test:change --list` says which test files your change
can break and why, and `bun run test:change` runs them
([docs/test-change.md](docs/test-change.md)). `bun run test:change --quick`
runs only the 2 minutes of them most likely to fail; CI is the full check. Look
at the list first: a change that runs everything is better left to CI.

```bash
bun run test:change --quick           # 2 minutes of the tests the change can break
bun run test:change                   # every test file the change can break
bun run test                          # every file, in parallel workers
bun run test tests/terminals.test.ts  # one file, or a few
bun run test:serial                   # one process, files still isolated, for debugging
bun run test:desktop                  # the built app: restart, pane menu, and tab drag (Linux)
bun run fetch:chrome                  # the pinned Chrome of the screenshot tests (Linux x64)
bun run test:screens:update           # write the screenshot tests' kept images (Linux x64)
bun run test:webkit                   # the browser tests listed for WebKit, in WebKitGTK (Linux, needs webkit2gtk-driver)
```

`bun run test` is `bun test --parallel=4 --timeout=30000 --timings
tests/timings.json`, run by `scripts/test.ts`. That gives the run a temporary
folder of its own (TMPDIR, TEMP, and TMP name it, for the tests and every
process they start) and runs `bun test` in a process group of its own. When
the run ends, passing, failing, or stopped with Ctrl+C or SIGTERM, it stops
what the tests left running and removes the folder. A run killed outright
leaves its folder until the next run, which removes the folders of runs whose
process is gone. A plain `bun test` has none of this. Bun starts four workers, so several runs at once, such as
one per worktree, do not saturate the machine, and each test file
gets a fresh global, module registry, and environment. The tests in one file
still run one after another. So a test file must not depend on another: make
its own temporary folders with `mkdtemp`, listen on port 0, and wait for what
it can observe rather than for a fixed time. Do not add `--concurrent` or
`--no-isolate`: tests change environment variables and mocks.

Every test may take 30 seconds, not Bun's default 5, because a test that
starts Git, Timber, or a browser can be slow on a machine busy with other
files. Bun ignores a `timeout` key in `bunfig.toml`, so the flag is in
`package.json`. A file that calls `setDefaultTimeout` sets its own.

CI runs the Linux tests as eight shards (`bun run test --shard=N/8`) on
separate runners, with the build in a job of its own, which fails when it
prints any warning (`bun run check:build`; fix the cause, do not filter the
warning out), and the desktop test
(`bun run test:desktop`, [the desktop test](docs/architecture.md#the-desktop-test))
in another, which builds the app and needs WebKitGTK and xvfb. `tests/timings.json`
holds each file's duration as measured in CI, so Bun balances the shards by
time and starts the slowest files first. `scripts/test.ts` gives Bun a copy
of it in the run's folder: a test file it does not list gets the median of
the listed durations, and a file that is gone is left out, so adding,
renaming, or removing a test file needs no edit to it. A shard can never
finish faster than its slowest file, so split a file that takes much more
than 40 seconds in CI.

The browser tests (`*-browser.test.ts`) build their pages once and keep the
builds in `node_modules/.cache/timber-test-pages`, and the phone page's in
`node_modules/.cache/timber-test-phone-page`, built again when the sources
change; see [the architecture](docs/architecture.md#browser-tests). Delete
those folders to build them again regardless. A browser a test file left
open, such as after a failed test, is closed when the file ends
(`tests/support/cleanup.ts`).

Once a week the [Refresh test timings](.github/workflows/timings.yml)
workflow joins the `timings-<shard>` artifacts of the last green CI runs on
main and, when the durations changed enough to matter
(`scripts/refresh-timings.ts`), opens a pull request with the new
`tests/timings.json`. CI does not start on a pull request that a workflow
opened: select **Approve workflows to run** on it, then review and merge it.
The workflow can also be run by hand, from the Actions tab or with
`gh workflow run timings.yml`. It needs "Allow GitHub Actions to create and
approve pull requests" (Settings, Actions, General) on in the organization and
in the repository.

### Recording what each test uses

`bun run test:record <dir>` runs each test file on its own and writes what it
depends on to `<dir>/map.json`: the functions of `src` it ran, the CSS rules
its pages used, the files it read, and the programs it started. It runs on
Linux only and needs `strace`. It is slow, so record a few files here
(`bun run test:record /tmp/records tests/a.test.ts`) and leave all of them to
the [Record test dependencies](.github/workflows/record.yml) workflow. See
[test records](docs/test-records.md).

### Screenshot tests

The screenshot tests (`tests/screens-*-browser.test.ts`) compare the main
screens with their kept images in `tests/screens`, on Linux x64 only; see
[the architecture](docs/architecture.md#screenshot-tests). They run on a
pinned Chrome (`chrome-pin.json`), the same as CI's, whatever Chrome is
installed: `bun run fetch:chrome` downloads it once for every worktree. It
needs `unzip`. When a change moves a screen on purpose, run
`bun run test:screens:update` and look at the new images before committing
them.

When you cannot run them, on another system, CI's `screen-diffs-<shard>`
artifact holds the kept, current (`.now.png`), and difference images of a
failed screen; copy the current image over the kept one.

To change the Chrome version, run `bun run fetch:chrome --pin <version>`, then
`bun run test:screens:update`, and commit `chrome-pin.json` with any images
that changed. Older versions stay in
`~/.cache/timber-app-tests/chrome` (under `XDG_CACHE_HOME` when set), about
414 MB each; delete the folders you no longer need.

## Making changes

Read [AGENTS.md](AGENTS.md), the [architecture](docs/architecture.md), and the
[design](docs/design.md) before you change behavior. The rules there apply to
every contributor. The ones that most often matter in review:

- Keep changes small: one topic per branch and pull request.
- The interface talks only to the `Engine` contract in `src/shared/engine.ts`.
  Add a capability there first, then implement it in the Bun process and in
  the mock engine, with tests.
- Creating, rebasing, and removing worktrees goes through Timber, and every
  action that runs a Timber command shows that command first.
- Invoke Git with an executable plus an argument array. Never build shell
  commands from user input.
- Test Git changes against real temporary repositories, and check that
  read-only queries leave files and refs intact.
- Do not use the em dash character (U+2014) anywhere. Use plain punctuation.
- Keep secrets, real environment files, and private details out of code,
  fixtures, logs, and commits.
- Keep `README.md` short. Put detail in a focused document under `docs/`.

## Closing a bug

Whoever closes a bug records why it happened, so
[bugs by cause](docs/bugs-by-cause.md) shows which work would prevent the
most bugs:

- Fill in the bug's "Cause" and "Test that would have caught it" by editing
  the issue. A bug filed without the template has no such headings: add them
  at the end of its description.
- "Test that would have caught it" names the kind of test, and says whether
  the fix added it, or why no test could have.
- Give it one `cause:` label. Their meanings are in
  [bugs by cause](docs/bugs-by-cause.md#the-causes).

## Commits and pull requests

- Do not add AI coauthor trailers or AI authorship signatures to commits or pull
  request descriptions. Reviewers check for them. Check a message locally with
  `bun run check:attribution --message-file <path>`.
- In the pull request, list the exact verification commands you ran and what
  they printed. Do not claim a platform works unless you tested it.
- Add the same record to the repository as its own file,
  `docs/verification/<issue>-<short-name>.md`; see
  [what a record holds](docs/verification/README.md). Do not add to
  `docs/verification.md`: it is closed to new records.
- `bun run typecheck`, `bun run check:fallow:quick`,
  `bun run test tests/webkit-tests.test.ts`, and `bun run check:audit` must
  pass before you push; the pre-push hook runs them. CI runs `bun run test` and `bun run check:fallow`
  in full.

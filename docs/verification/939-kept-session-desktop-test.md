# The desktop test keeps a session running through a quit (issue 939)

Run on Linux x86_64 (Pop!_OS, kernel 7.2) with Bun 1.4.5, Git 2.43.0, and
xvfb-run, against a development build of the app made by the script.

The issue asks for the run time in docs/verification.md. That file is closed
since issue 971 (see [README.md](README.md)), so it is recorded here.

## Commands

- `bun run test:desktop` before the change: 1 pass, 0 fail. "Desktop
  tests: build 7.5 s, tests 5.4 s."
- `bun run test:desktop` with the change (a fresh build, which the new
  `kept` field of `GET /state` needs): 2 pass, 0 fail, 15 `expect()` calls.
  "Desktop tests: build 4.7 s, tests 10.0 s."
- `bun scripts/test-desktop.ts --no-build`, three more times: 2 pass, 0
  fail each, tests 11.0 s, 10.5 s, and 10.7 s. The new test adds about 5 s
  to the run.
- `bun run test tests/test-control.test.ts`: 16 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the 5
  changed files.

## What the new test checks

`tests/desktop-restart.test.ts`, "keeps a shell running through a quit with
Keep sessions running on, and has the same one back on the next launch":

1. The sandbox's settings save `keepSessions: true`. A shell opened through
   the window answers `tty`, and `GET /state` says it is kept.
2. It sets a variable and prints a marker computed by the shell, so the
   typed command line cannot match it.
3. After a quit without `stopKept`, one session host runs from the sandbox,
   its socket under the sandbox's XDG_RUNTIME_DIR
   (`timber-app-host-dev-*`), with processes under it.
4. The second launch has the same session id back, running, kept, restored
   from the saved session, its chip shown, the marker in its output,
   and the host and every process under it before the quit still run.
5. Typing `tty; echo again-$KEY` answers a `/dev/pts/` path and the
   variable from the first launch, and only one shell is in the repository.
6. After a quit with `stopKept`, no process of the sandbox is left.

## After the review

The helpers got tests of their own, `quit` names the processes left when the
app is gone but they are not, and the docs no longer claim the chip's place
is checked.

- `bun run test tests/desktop-app-support.test.ts tests/test-control.test.ts`:
  22 pass, 0 fail, 62 `expect()` calls.
- `bun scripts/test-desktop.ts --no-build`: 2 pass, 0 fail, tests 10.8 s.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 7 changed files.

## In CI

The `desktop` job of pull request 1029's first run (ubuntu-24.04) passed in
1 min 7 s: 2 pass, 0 fail, "Desktop tests: build 9.9 s, tests 19.0 s". The
first test took 9.0 s and the new one 6.3 s. In the same run `test (3/5)`
failed once in `tests/phone-terminal-browser.test.ts` ("the text size (issue
811)"), which this change does not touch. That file passed locally (54 pass,
0 fail), and the job passed when run again.

## Not tried
- macOS and Windows: the desktop test runs on Linux only.
- The full suite.

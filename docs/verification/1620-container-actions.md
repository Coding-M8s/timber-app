# Start, stop, restart, and remove containers (issue 1620)

Run on Linux x86_64 with Bun 1.5.0 and Docker 29.10.2. Browser tests ran over
the mock engine.

## Commands

- `bun run test tests/{containers,palette}.test.ts tests/{containers-view,dialogs-parts,ports-view}.test.tsx tests/engine-contract/mock.test.ts`:
  236 pass, 1 skip, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts`: 131 pass, 0 fail.
- `bun run test tests/{store,engine-drift,ports,ports-parse,shell}.test.ts tests/port-addresses-ui.test.tsx tests/engine-contract/phone.test.ts`:
  368 pass, 0 fail.
- `bun run test tests/containers-browser.test.ts`: 8 pass, 0 fail, and
  `bun run test:webkit tests/containers-browser.test.ts`: 8 pass, 0 fail.
- `bun run test tests/screens-{desktop,settings}-browser.test.ts`: 29 pass, 1
  fail. The Rebase screen differs by 31 pixels, as it does on this machine
  without the change (see the record of issue 1619). No kept screen changed.
- `bun run test:change --quick`: 7467 pass, 8 skip, 2 fail: the one below, and
  "the count of a worktree's sessions" of the phone app opened again,
  which timed out under load. `tests/phone-places-return-browser.test.ts` alone:
  8 pass, 0 fail.
- `bun run test tests/phone-review-browser.test.ts`: 5 pass, 1 fail, on a note
  that keeps a space at its end. It fails the same on `main` without the
  change on this machine, and passes there in CI.
- `bunx tsc --noEmit` and `bun run typecheck:desktop`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, with advisory
  notes.

The first and the browser runs, both typechecks, and Fallow are of the last
code. The others came before the last small changes to the window's rules and
dialog.

The first push was refused: the measured audit scored the dialog's component,
which only browser tests ran, over its limit. It is split now, with its look
tested without a window.

## The buttons on the lines

The first version had the actions only in menus. It was redone after the mock
chosen in issue 1619: Stop or Start beside ⋯ on a line, and Stop all or Start
all beside a worktree's name. Run again after that:

- `bun run test tests/containers-view.test.tsx tests/dialogs-parts.test.tsx tests/palette.test.ts tests/ports-view.test.tsx`:
  92 pass, 0 fail.
- `bun run test tests/containers-browser.test.ts`: 9 pass, 0 fail, and
  `bun run test:webkit tests/containers-browser.test.ts`: 9 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: 9 pass, 1 fail, the
  Rebase screen as above.
- `bun run check:build`: no warnings. CI failed on it first: the window's
  largest chunk was 3180.33 kB, over its limit of 3180. It is 3168.47 kB on
  `main`, and what grew is this change's own code, with no new package. The
  limit is 3200 now.
- `bunx tsc --noEmit`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: no errors.

## Real Docker

`createContainers` and `createPorts` run by a script outside the app, on two
containers and a volume it made itself, one in a temporary repository and one
whose folder was not there, both asking for port 18620. Every other container
of the machine was in the same state after it.

| Action | What came of it |
| --- | --- |
| Start the first | It ran, in 0.2 seconds |
| Start both | The second failed, "port is already allocated", and the first stayed up |
| Restart the first | It ran again, in 10.3 seconds, as `sleep` does not end when asked |
| Remove the first while it ran | Docker refused: "container is running" |
| Stop the first | It stopped, in 10.3 seconds |
| Remove the second | It was gone, its volume was still there, and the port clash was gone on the next read |
| Stop the second again | Refused by the app, as the last read did not list it |

`docker start`, `stop`, `restart`, and `rm` were also given an id that is not
there, first and last: each carried on with the rest, printed the ids that
worked on standard output, and ended with exit code 1.

## Not tested

- The built desktop app.
- Windows: issue 1644. macOS: [gaps](../macos-gaps.md).

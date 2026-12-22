# Waking a sleeping session from the phone (issue 1164)

Run on Linux x64 with Bun 1.4.5, headless Chrome, and the mock engine's sample
sessions. Every test run had `--parallel=1`.

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no dead code or copied
  code introduced. It warns of three functions by an estimate, since there is no
  coverage here: `look` (mock-terminals.ts), a function in session-wakes.ts, and
  `listedPlace` (terminals.ts). Unit tests run all three.
- `bun run test tests/session-wakes.test.ts tests/session-layout.test.ts
  tests/terminals-kept.test.ts`: 215 pass. One start for two requests, a start
  called off, a changed command, a pick under way, and a permission turned off
  while the session host is waited for.
- `bun run test tests/engine-contract/bun.test.ts`: 94 pass. `mock.test.ts` and
  `desktop.test.ts` there: 54 pass, 1 skipped. Listing and waking a real sleeping
  shell, on the main process's engine, the phone's, and the mock.
- `bun run test tests/phone-wake-browser.test.ts tests/engine-drift.test.ts
  tests/phone-bridge.test.ts tests/engine-core.test.ts
  tests/phone-section.test.tsx`: 292 pass. The browser test is the page over the
  real bridge: nothing shows or is asked while the switch is off, the command
  shows before Start, one started on the desktop leaves the list, and rows and
  buttons are at least 44px upright and sideways.
- `tests/phone-wake-params.test.ts`, `tests/phone-sleeping-plan.test.ts`,
  `tests/phone-protocol.test.ts`, `tests/phone-demo-engine.test.ts`,
  `tests/phone-pairing.test.ts`, `tests/phone-mock.test.ts`,
  `tests/phone-samples.test.ts`, `tests/webkit-tests.test.ts`,
  `tests/desktop-requests.test.ts`, `tests/phone-files-params.test.ts`,
  `tests/phone-handlers.test.ts`, `tests/phone-socket-engine.test.ts`,
  `tests/mock-sleeping-agents.test.ts`, `tests/mock-terminals.test.ts`,
  `tests/session-sleep.test.ts`, `tests/session-restore.test.tsx`,
  `tests/saved-chips.test.ts`, `tests/sleep-window.test.tsx`,
  `tests/sleeping-chip-window.test.tsx`, `tests/store.test.ts`,
  `tests/phone-sideways-browser.test.ts`, `tests/phone-actions-browser.test.ts`,
  and three of the `tests/settings-search-*` files: pass.
- `bun run test tests/screens-settings-browser.test.ts` with
  `TIMBER_UPDATE_SCREENS=1`: 20 pass, no picture changed.
- `bun run test tests/terminals.test.ts`: 199 pass, 1 fail: "one whose subfolder
  is gone comes back in the worktree, and says so (issue 953)". It fails the same
  way on `main` on this machine: the shell here prints a bracketed paste sequence
  where the test waits for a line break.
- `bun run test tests/phone-arenas-real.test.ts`: 8 pass, 1 fail: "listing,
  comparing, and the Base list and diff of an attempt change no file or ref". It
  fails the same way on `main` on this machine: Bun writes its own cache files in
  the test's home folder while the test compares the folder.

After the review and the first CI run, which found that a phone's wake could end a
kept agent the session host handed over meanwhile, and that the mock engine started
sessions a moment later than before:

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test tests/session-wakes.test.ts tests/terminals-kept.test.ts
  tests/engine-core.test.ts tests/engine-drift.test.ts`: 159 pass. Two new cases
  in `terminals-kept` wake a chip from a phone while the host hands its session
  over: it is answered that session, which runs on.
- `bun run test tests/check-out-pull-request.test.tsx
  tests/engine-contract/mock.test.ts tests/session-wakes.test.ts
  tests/session-restore.test.tsx tests/phone-wake-browser.test.ts`: 156 pass, 1
  skipped.
- `bun run test tests/terminals.test.ts`: 199 pass, and the same 1 fail as above.

## Not tried yet

On a real iPhone, with "Allow waking sleeping sessions from phones" on in
Settings, Phone, on the desktop:

- Open a worktree with a sleeping agent, tap it under Asleep on the Sessions tab,
  and press Start. The sheet shows the command first, and the agent comes back in
  its conversation on the phone.
- Start a sleeping session on the desktop while the phone shows the list. It
  leaves the phone's list at once.
- The same list and sheet with the phone sideways.

Not tried: the full suite, coverage, macOS, and Windows.

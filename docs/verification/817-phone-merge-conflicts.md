# Merge conflicts resolved from the phone (issue 817)

- On Linux with Git 2.56.1, after a rebase onto `origin/main`:
  `bun run test` with 33 of the 765 test files, those that cover the change
  (conflicts, the phone's bridge, pairing, handlers, protocol, screens and
  demo, the Changes reads and writes, the store, and the settings search):
  687 pass, 0 fail. The full suite was not run here; CI runs it.
- `tests/phone-conflicts.test.ts`, on real temporary repositories with the
  phone's own sheets, the bridge's parameter checks, and the main process's
  code: a rebase and a merge resolved by side and continued; a side that
  deleted the file; a rebase that conflicts again; Abort, which for a rebase
  also resets other edits to tracked files and for a merge keeps them; a hook
  that stops Continue; a cherry-pick whose next commit cannot start, told as a
  failure; lines starting with `#` dropped from a message; a stash; an index
  lock; and every refusal, with nothing changed.
- `tests/phone-bridge.test.ts`: both calls refused before their handler while
  the switch is off, answered once it is on, and refused again on the same
  connection once it is off.
- `tests/phone-conflicts-browser.test.ts`, in headless Chrome at a phone's
  size, in the demo: the sides, the sheets, the back gesture, Abort, and a
  window that never scrolls. Its pictures were looked at, in the light theme.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run
  check:fallow:quick`, and `bunx --no-install fallow audit --base origin/main`
  passed.
- After a rebase onto issues 813, 815, and 927, the two requests joined the
  engine contract suites (`tests/engine-contract/suites/conflicts.ts`): on a
  real merge stopped on a conflict, both engines resolve, continue, and abort
  it alike, and refuse with nothing changed. `bun run typecheck` passed. The
  mock and main process contract files, `tests/phone-bridge.test.ts`,
  `tests/phone-action-screens.test.tsx`, and
  `tests/phone-conflicts-browser.test.ts` passed on one worker.
- In CI, `tests/screens-settings-browser.test.ts` then failed on the Phone
  section: 7064 pixels changed, all from the new switch and what it moves
  down. Its kept image is now CI's own `settings-phone.now.png`, looked at
  first.
- Not tried: a real phone, the desktop app's own window, macOS, and Windows.

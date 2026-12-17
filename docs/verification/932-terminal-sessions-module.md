# Sessions and terminals get their own module (issue 932)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0, against the mock engine and,
for the contract suites, the real engine core on temporary repositories.

- The issue asked to check sessions against the closure before starting.
  They fit: about 45 closures with 8 pieces of state of their own
  (`restoreAsked`, `terminalsListed`, `sleptChips`, `waking`,
  `sleepChecked`, `askingTerminal`, `setupEndings`, `watched`), whose rules
  hang together and use little else of the store. `store.ts` went from 7517
  to 6961 lines; `terminal-sessions.ts` has 641.
- Before the change, `bun run test` on tests/session-restore.test.tsx,
  session-sleep.test.ts, sessions.test.tsx, terminal-store.test.tsx,
  kept-sessions.test.ts, saved-chips.test.ts, arena-sessions.test.ts,
  worktree-setup-session.test.ts, workflow-agent-session.test.ts,
  sleep-window.test.tsx, sleeping-chip-window.test.tsx,
  session-timber.test.ts, and terminals.test.ts: 415 pass, 0 fail.
- After it, `bun run test` on every test file that calls `createAppStore`
  and touches terminals, sessions, chips, sleep, snooze, restore, or setup
  (142 files, found with `grep -l createAppStore tests/*.ts* | xargs grep -l
  -E "openTerminal|savedChips|snooze|sleep|startSessionsIn|restore|terminal"`),
  plus tests/engine-contract/mock.test.ts, tests/engine-contract/bun.test.ts,
  and tests/arena-sessions.test.ts: 3176 pass, 0 fail, across 145 files. No
  existing test was changed.
- `bun run test tests/terminal-sessions.test.ts`, the new tests with a fake
  host and no store: 29 pass, 0 fail. The fake host swaps in a new state
  object on every change, as the store does.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no dead code.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 6 changed files.

Not run: the full suite (CI runs it), the desktop build, any platform but
Linux.

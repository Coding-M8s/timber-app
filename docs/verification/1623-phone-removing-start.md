# A phone starts nothing in a worktree being removed (issue 1623)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/phone-removing-start.test.ts` before the change, as the
  file first was: the four tests of a refused start (waiting, removing, during a
  phone's own Done, and a removal that begins during the start) failed on what
  the phone was answered. The two others failed because the test did not yet
  give the parts they ask for.
- A wider run of 73 test files (the chop, clean-up, engine contract, phone,
  removal, review send, session wake, and kept terminal tests): 1589 pass,
  4 skip, 17 fail. All 17 were in
  `tests/phone-orchestration-plan-browser.test.ts`, which builds the phone's
  parts by hand and did not give the two new ones. With them:
  `bun run test tests/phone-orchestration-plan-browser.test.ts`: 17 pass, 0 fail.
- After the last review fixes, `bun run test tests/phone-removing-start.test.ts
  tests/engine-drift.test.ts tests/phone-handlers.test.ts
  tests/phone-crew.test.tsx tests/chops.test.ts tests/engine-core.test.ts
  tests/phone-orchestration-plan-browser.test.ts tests/phone-bridge.test.ts
  tests/engine-contract/phone.test.ts`: 495 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: passes with one warning,
  `run` in `src/bun/chops.ts` went from 10 to 11 in cyclomatic complexity.
- That the real terminals ask the start gate after the wait for the session
  host is in `tests/terminals-kept.test.ts`, which the wider run included.
- Not tried: a real phone, the built desktop app, Windows, macOS, the full
  suite.

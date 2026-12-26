# Phone: reads wait their turn instead of failing as busy (issue 1287)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

## Commands

- `bun run test tests/phone-socket-engine.test.ts tests/phone-dispatch.test.tsx tests/phone-issue-board.test.ts tests/phone-issue-writes.test.ts tests/phone-issue-screens.test.tsx tests/phone-workspace-reads.test.ts tests/phone-current-desktop.test.ts tests/phone-bridge.test.ts tests/phone-orchestration.test.tsx tests/phone-crew-questions.test.tsx tests/phone-read-queue.test.ts`:
  414 pass, 0 fail, across 11 files.
- `bun run test` with every `tests/phone-*-browser.test.ts` that uses the
  phone page or the bridge, `tests/screens-phone-browser.test.ts`, and
  `tests/settings-unlock-keys-browser.test.ts` (49 files): 455 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  17 changed files.

## What the tests check

`tests/phone-socket-engine.test.ts`, against a stand-in desktop on a
hand-moved clock: six reads are sent at once and the rest in order; a read's
time limit starts when it is sent; a busy answer is asked again after 400,
800, up to 2,000 ms, six times in all, and keeps its turn; other errors are not
asked again; a lost connection or a closed engine fails waiting reads with
"Not connected to Timber." and sends none of them; and, over every method of
`PHONE_METHODS`, only the calls the bridge counts as reads wait.

## Not tried

A real phone, two phones at once, a desktop build, Windows, macOS, and the
full suite.

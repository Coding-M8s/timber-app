# The phone's socket engine derives its requests from PHONE_METHODS (issue 1035)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0. No phone or desktop build was
used: the change is the page's engine and the table, checked by tests against a stand-in desktop on a real
WebSocket with a hand-moved clock.

## Commands

- Before the refactor, with the new pinned tests added to the old hand-written engine,
  `bun run test tests/phone-socket-engine.test.ts -t "issue 1035"`: 3 pass, 0 fail. The pinned list of every
  method's wait and words held for the engine as it was.
- After the refactor, `bun run test tests/phone-socket-engine.test.ts`: 67 pass, 0 fail. Three older tests were
  changed from option-relative waits to the table's absolute ones (tag and color, `closeTerminal`, `sendUploads`).
- `bun run test tests/bot-overview.test.ts tests/desktop-requests.test.ts tests/phone-action-params.test.ts tests/phone-action-screens.test.tsx tests/phone-arena-compare.test.ts tests/phone-arena-params.test.ts tests/phone-arena-screens.test.tsx tests/phone-arenas-real.test.ts tests/phone-attachments.test.ts tests/phone-attachment-store.test.ts tests/phone-bridge.test.ts tests/phone-chop-params.test.ts tests/phone-commit-screens.test.tsx tests/phone-conflicts.test.ts tests/phone-connection-log.test.tsx tests/phone-diff-screens.test.tsx tests/phone-done-discard-taps.test.ts tests/phone-done-discard.test.tsx tests/phone-done-params.test.ts tests/phone-edit-session.test.ts tests/phone-files-handlers.test.ts tests/phone-files-params.test.ts tests/phone-files-screens.test.tsx tests/phone-history-screens.test.tsx tests/phone-order-params.test.ts tests/phone-protocol.test.ts tests/phone-reconnect.test.ts tests/phone-removal.test.ts tests/phone-repositories.test.ts tests/phone-repository-screens.test.tsx tests/phone-sideways.test.ts tests/phone-socket-engine.test.ts tests/phone-upload-params.test.ts tests/phone-watch-params.test.ts tests/phone-workflows.test.tsx tests/phone-write-params.test.ts tests/phone-writes.test.ts`: 727 pass, 0 fail, across 37 files (every test file that imports
  `src/shared/phone/methods.ts` or `src/phone/socket-engine.ts`).
- `bun run typecheck`: no errors.
- The `args` check of the table's type, by hand: giving `setBotEnabled` two names, `updateIssue` none, and
  `listTags` one each failed `bun run typecheck` at that entry; the file was then put back.
- `bun run check:fallow:quick`: no issues.
- The pinned test, by hand: with `previewDone`'s `waitMs` taken out, `bun run test tests/phone-socket-engine.test.ts -t "issue 1035"`
  gave 2 pass, 1 fail; the file was then put back.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in the 5 changed files.

## What the tests check

- `tests/phone-socket-engine.test.ts`, "how long each request waits": a list pinned by hand gives every method the
  table had (but `hello` and the save's parts) its class of wait (answer, read, or write, from the page's options)
  or its own wait (15, 30, or 60 seconds), and its words with no answer: may still have run (`writeUnknown`), only
  not answered, or nothing for a call the page does not wait on. The test runs with options of 100, 200, and 300
  milliseconds, unlike the defaults and every wait of its own, so it tells a class from a fixed wait. It sends
  every method of the table to a desktop that holds its answer and checks the timer set, that the call still waits
  a millisecond before it, and the message at it; a method not pinned is checked against its own entry, so a new
  one needs no test line. One more test checks a file save's start and part (the short wait, plain) and finish
  (60 seconds, may have run).
- The tests of the packed requests (`readMoveSupport`, `updateIssue`, `setHeaderColor`, `setBotEnabled`, and the
  four moves) check the record sent and that its own `params` reader takes it.

## Not tried

- A real phone, and the full suite (CI runs it).

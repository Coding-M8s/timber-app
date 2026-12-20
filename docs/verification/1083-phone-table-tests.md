# One table test per phone request rule, then drop the per-request repeats (issue 1083)

Run on Linux x64 (kernel 7.2.15) with Bun 1.4.5, Git 2.43.0 and Timber 0.5.4.

Before the change, `bun run test tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts`: 226 pass, 0 fail.

After it:

- `bun run test tests/phone-samples.test.ts tests/phone-socket-engine.test.ts tests/phone-bridge.test.ts`: 201 pass, 0 fail, 2171 expect() calls (after the review's fixes below).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: "No issues found".
- `bunx --no-install fallow audit --base origin/main`: exit code 0, with 2 warnings, each "weakened-tests (removed-tests)": `tests/phone-bridge.test.ts` 161 to 160 test cases, `tests/phone-socket-engine.test.ts` 62 to 34. They are the point of the change.
- `wc -l`: `tests/phone-bridge.test.ts` 3005 to 2874 lines, `tests/phone-socket-engine.test.ts` 1212 to 764, 579 lines fewer in the two. The samples and their pure test are new: `tests/support/phone-samples.ts` and `tests/phone-samples.test.ts`.
- A method added to `PHONE_METHODS` without a sample does not compile: `PHONE_SAMPLES` is a `Record` over every method but `hello`, whose reader refuses every request. An event added without samples does not compile either (`PHONE_EVENT_SAMPLES`).

## Each rule broken by hand

Each break was made in the source, its table test run, and the source put back.

| Break | Command | Result |
|---|---|---|
| `answer` in `src/bun/phone-bridge.ts` no longer asks `stillConnected` before a handler | `bun test tests/phone-bridge.test.ts -t "issue 1083"` | 1 fail: "every engine request of a connected phone reaches its handler as read, and none of a phone removed behind the bridge's back, ..." |
| `admitted` in `src/bun/phone-bridge.ts` no longer returns the permission's refusal | same | 1 fail: "a request with a permission is refused while it is off, ..." |
| The requests loop of `src/phone/socket-engine.ts` sends `null` for a call of no argument and shifts each `args` field by one | `bun test tests/phone-socket-engine.test.ts -t "issue 1083"` | 1 fail: "each request sends its sample as it is, which its entry's reader takes, ..." |
| The `noticeCleared` reader in `EVENT_READERS` takes an empty session | `bun test tests/phone-samples.test.ts tests/phone-socket-engine.test.ts -t "issue 1083\|event"` | 2 fail: "each reader reads a good payload as it should, and drops a malformed one", and "each event is heard through its own listener as read, ..." |

Only the half of the removal test where the phone is removed behind the bridge's back (`pairing.revoke`) fails when the `stillConnected` check in `answer` is dropped. After `bridge.revoke` the bridge closes the socket at once, so no later request of that socket reaches `answer` at all; that half checks that nothing reaches a handler and that a new connection is refused.

## After the review

The final review asked for these, now done: the page's request table also checks that every request it waits on is never sent while not connected (two such lines had been cut with the tests of the moves and of `watchWorktree`); the permission table sits in a describe of its own and asserts each permission guards at least one method; the bridge's `revoke` test is named for what it checks; the list of save requests is shared by the two tables; `docs/phone.md` says a new method or event needs its samples. The test run, typecheck, `check:fallow:quick` and the audit above were run again after them, with the results above.

Not tried: Windows, macOS, the full suite, the browser tests.

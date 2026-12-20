# The bridge answers a phone's socket calls through a typed table (issue 1081)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

## What changed

- `PhoneSocketResult<Method>` (src/shared/phone/methods.ts) is the result of each socket-kind method, read from the
  phone's own interfaces (`PhoneTerminals`, `PhonePush`, `PhoneUploads`, `PhoneHandover`, `readPermissions` and
  `watchWorktree` of `PhoneLive`) and from `PhoneFileSaveCalls` (src/shared/phone/file-saves.ts), the calls
  `saveWorktreeFile` makes in turn. A socket method with no entry there fails to compile.
- The bridge answers every socket-kind method from one table, `socketAnswers` (src/bun/phone-bridge.ts), typed
  `SocketAnswers`: each entry takes the socket and `PhoneParams<Method>` and gives `PhoneSocketResult<Method>`. The
  `AtOnce` methods must give it at once; `watchWorktree` and `finishFileSave` give a promise, answered when it settles,
  as before. `answerSocket` chooses which by method, not by what the entry gives, since a `void` entry made async
  would still compile. `answerUpload` and `watch` are folded into the table. The one cast left is in `answerSocket`,
  of the looked-up entry to a function of unknown params, as `call` does with `handlers[method]`: the params were already taken by that
  method's own reader in `admitted`. No `params as` cast remains for a socket method.
- The page (src/phone/socket-engine.ts) asks socket methods through `ask`, typed `Promise<PhoneSocketResult<Method>>`,
  with one cast of the wire's JSON inside it. No `as ReturnType<...>` cast remains, nor the `as { id: string }` and
  `as PhoneSaveResult` of a save.
- `setPush` now tells the window (`onChange`) just before the phone's answer, not just after. The window is told the
  same; the phone is answered the same. The only difference: if telling the window threw, the phone used to get `null`
  and then a second, error answer for the same request; now it gets the one error.

## By hand: one side changed, the other fails to compile

Each was a temporary edit, undone right after.

- `PhoneUploads.startUpload` declared to answer `Promise<{ key: string }>`. `bunx tsc --noEmit` printed, among others:
  `src/bun/phone-bridge.ts(701,35): error TS2741: Property 'key' is missing in type '{ id: string; }' but required in type '{ key: string; }'.`
- The bridge's `readPermissions` entry made to answer `pairing.vapidKeys()`. This shows the table holds the bridge to
  the declared result; the other two checks show a changed declaration failing on both sides. `bunx tsc --noEmit` printed:
  `src/bun/phone-bridge.ts(689,26): error TS2739: Type 'VapidKeys' is missing the following properties from type 'PhonePermissions': conflicts, edit, removal, repositories`
- `PhoneFileSaveCalls.startFileSave` declared to answer `Promise<{ saveId: string }>`. `bunx tsc --noEmit` printed:
  `src/bun/phone-bridge.ts(695,37): error TS2741: Property 'saveId' is missing in type '{ id: string; }' but required in type '{ saveId: string; }'.`
  and `src/phone/socket-engine.ts(380,12): error TS2339: Property 'id' does not exist on type '{ saveId: string; }'.`

A `void` result takes any value in TypeScript, so the table's entries for those have block bodies: the first run of
the tests below caught `seeTerminal` answering what `onSeen` returned instead of null.

## Commands

- `bun run test` on the 68 test files that import the bridge, the socket engine, `file-saves`, or the phone's methods
  (`grep -ln "phone-bridge\|socket-engine\|file-saves\"\|phone/methods" tests/*.ts*`): 1126 pass, 1 fail. The failure was
  `seeTerminal tells the desktop this phone shows the session, answers null, and takes only a session id (issue 827)`,
  answered `1` instead of `null`; fixed with the block bodies above.
- After the fix, `bun test tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts`: 226 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in the changed files; 2 inherited complexity
  findings in src/bun/phone-bridge.ts (`ready` and `handleFetch`, both unchanged). `answerSocket` is no longer among them.
- After the final review: `answerSocket` chooses waiting by method, and a test that `watchWorktree` answers null on a
  bridge without `edits`. Results below under "After the review".
- Not tried: the full suite, a real phone, Windows, macOS.

## After the review

- `bun run typecheck`: no errors.
- `bun test tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts tests/engine-drift.test.ts`: 301 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 7 changed files.

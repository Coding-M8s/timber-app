# Drop tests that repeat what a shared test already covers (issue 1074)

Run on Linux x64 (kernel 7.2.15) with Bun 1.4.5, Git 2.43.0 and Timber 0.5.4:

- `bun run test tests/phone-socket-engine.test.ts tests/phone-bridge.test.ts tests/store.test.ts tests/fetch-store.test.tsx tests/file-tree-module.test.ts tests/files-panel.test.tsx tests/arenas-view.test.tsx`: 462 pass, 0 fail, 2603 expect() calls.
- `bun run typecheck`: first run failed with `tests/files-panel.test.tsx(13,15): error TS6196: 'WorktreeFolderRequest' is declared but never used.`, since the only test that used the type was removed. After the import was dropped: no errors.
- `bun run test tests/files-panel.test.tsx`, after that fix: 29 pass, 0 fail.
- `bun run check:fallow:quick`: "No issues found".
- `bunx --no-install fallow audit --base origin/main`: exit code 0, with 7 warnings, one per changed file, each "weakened-tests (removed-tests)". They are the point of the change: 13 test cases fewer in all (54 to 53, 26 to 25, 25 to 24, 31 to 29, 160 to 158, 67 to 62, 108 to 107).

Checked by reading, for each removed test or part, the test that still covers it:

- `tests/phone-socket-engine.test.ts`: five tests of how long a request waits, and the same check at the end of six more. Covered by "each request of the table waits as pinned or as its entry says, and says so when no answer comes", which runs every entry of `PHONE_METHODS`. Two tests that answer a held request at the last moment stay (the file browser's reads, Done and Discard), so a late answer that still arrives is checked.
- `tests/phone-bridge.test.ts`: "noticeCleared goes to every paired phone" and "a sidebar change, pull requests, agents, and push go sealed to every paired phone". The bridge's `send` is one function for every event, covered by "go sealed to every paired phone, never to a socket still pairing, and never in clear". Five single `writes` checks that the full sorted list of writing methods in the same test already holds.
- `tests/store.test.ts`, `tests/fetch-store.test.tsx`, `tests/file-tree-module.test.ts`: one test each of "told again after the engine could not be told". Covered by `tests/told.test.ts`, "the bridge throws, then comes up, and the value is sent again". Each caller keeps a test that it tells the engine.
- `tests/files-panel.test.tsx`: two tests of late folder answers through the whole store. Covered by `tests/file-tree-module.test.ts`: "only the latest answer for a folder lands", "an answer for a folder closed meanwhile is dropped", and "a failed read says why and keeps what showed".
- `tests/arenas-view.test.tsx`: "an attempt whose agent was started with Start agent meanwhile gets no second one". Covered by `tests/arena-sessions.test.ts`, "an attempt whose agent was started by hand meanwhile is passed over".

Looked at and kept, because the caller's test checks something its covering test does not:

- The lists of refused request shapes in `tests/phone-bridge.test.ts`. The `tests/phone-*-params.test.ts` files test each reader by itself, so only the bridge's tests show that each method uses its own reader.
- `tests/session-restore.test.tsx`, "closing a sleeping chip while it starts leaves nothing running": it runs on the mock engine, where the session's event comes before the answer.
- `tests/store.test.ts`, "a late failure of an older reload is dropped as well": the store's own handling of a failed read.

Not tried: Windows, macOS, the full suite, the browser tests.

# The demo uses the desktop's upload, save, and removal rules (issue 1080)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

## What changed

- `src/shared/phone/upload-ledger.ts` (`createUploadLedger`) counts a phone's
  attached files: a part must start where the last ended and stay inside the
  size, a file is whole once its size came, and a send takes only whole files
  of the phone that asks and uses them up. `createPhoneUploads`
  (`src/bun/phone-uploads.ts`) and `demoUploads` (`src/phone/demo-engine.ts`)
  both count by it. The desktop keeps its own rules on top: which phone and
  which connection may use a file, the folders, the limit of 20, and the
  sweeps. The demo keeps only the counts, not the bytes, since nothing reads
  them. It now reads its requests with the bridge's readers
  (`readUploadStartParams`, `readUploadPartParams`, `readUploadSendParams`).
- `src/shared/phone/file-saves.ts` gains `changedSinceOpened` (the rule that
  the file still holds the text the edit started from, with its words),
  `forPhone` (a write's answer as a phone gets it), and `saveIfUnchanged`
  (a save over an engine's `readWorktreeFile` and `writeWorktreeFile`). The
  demo saves through `saveIfUnchanged`. The desktop does not: it keeps
  `WorktreeFiles.writeIf`, whose refusal runs with the file open right before
  the write, where it must also ask that `edit` is still on, that the phone is
  still connected, and where the real path is known for the `.git` check. Its
  refusal calls `changedSinceOpened`, so the rule is written once.
- `src/shared/phone/remove-with-sessions.ts` (`removeWithSessions`,
  `closeSessionsOf`) ends a removed repository's sessions, or a removed
  worktree's, one close failing not stopping the others. The desktop's
  `removeListed` and Done (`src/bun/phone-handlers.ts`) and the demo's
  `removeRepository` use it.
- The demo now answers in the desktop's words: an out-of-order part says
  "This part starts at 0, but 3 bytes came. Attach the file again.", and a
  refused send says why as the desktop does.

## Tests

The rules are tested once, in the new shared tests. The demo's own tests of
uploads, saves, and removal were deleted and replaced by a short wiring test
of each and one test that the demo and a desktop store give the same message for an
out-of-order part. The exhaustive part-message cases moved out of
`tests/phone-uploads.test.ts`, and the "only that repository's sessions, a
failing close does not stop the others" case out of
`tests/phone-repositories.test.ts`; each keeps a wiring test.

- `tests/phone-upload-ledger.test.ts`: the three part refusals in the desktop's
  order and words, an unknown or another phone's file, a send of a file not
  whole, unknown, or another's, using up, and dropping.
- `tests/phone-save-if-unchanged.test.ts`: `changedSinceOpened` for the same
  text, another text, and a file that is no longer text; `forPhone`;
  `saveIfUnchanged` saving, refusing a changed file with nothing written, and
  passing a missing file's answer on.
- `tests/phone-remove-with-sessions.test.ts`: only the removed repository's
  sessions end, a failing close does not stop the others, nothing ends when
  the removal did not happen, and a worktree's removal ends only its sessions.
- `tests/phone-demo-engine.test.ts`: the same out-of-order message from the
  demo and from `createPhoneUploads` on a temporary folder, and the demo's
  wiring: a whole file sent once, editing allowed and a save read back, and a
  removed repository's sessions ended.

## Commands

- `bun run test tests/phone-demo-engine.test.ts tests/phone-uploads.test.ts tests/phone-file-saves.test.ts tests/phone-repositories.test.ts tests/phone-removal.test.ts tests/phone-handlers.test.ts tests/phone-upload-params.test.ts tests/phone-upload-ledger.test.ts tests/phone-remove-with-sessions.test.ts tests/phone-save-if-unchanged.test.ts tests/phone-bridge.test.ts`:
  310 pass, 0 fail, across 11 files (after the review's fixes).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 16 changed files.

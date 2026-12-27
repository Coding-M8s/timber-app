# Phone: the microphone stops working after two uses (issue 1358)

No real iPhone or Android phone was tried. Every check below ran against a
stand-in recognizer and a stand-in microphone, in Bun and in Chrome.

## Cause

Read in the code and in WebKit's main branch, not seen on a phone:

- The page stopped a recognition and started the next without waiting for the
  end. In `SpeechRecognitionServer::handleRequest`, the old recognition's late
  end then marks the new one inactive (`setInactive`), so it ignores `abort()`
  and never ends.
- "aborted" and "no-speech" showed nothing, and a recognition that ended within
  300 ms was not started again, so the button said "Listening" with nothing
  listening.
- Not confirmed: that either is what happened on the reporter's iPhone. No
  cause was found in the desktop path's code.
- A second route, also only read: WebKit's task `abort` returns without an end
  when its task is already gone. A start after the page's limit can then meet
  the same fault.

## Run

Linux x86_64, Bun 1.4.5, Git 2.43.0, Google Chrome 151.0.7922.137.

- `bun run test` on the 48 files of the phone page's tests (every
  `tests/phone-*browser.test.ts` that uses the phone stand-ins,
  `screens-phone-browser`, and the dictation, recorder, recording, report, and
  direct screens tests): 509 pass, 0 fail.
- After the review's fixes, `bun run test
  tests/phone-recognizer-dictation.test.ts tests/phone-desktop-dictation.test.ts
  tests/phone-terminal-dictation-browser.test.ts
  tests/phone-terminal-input-browser.test.ts
  tests/phone-direct-typing-browser.test.ts
  tests/phone-direct-screens.test.tsx`: 108 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

Not tried: a real iPhone or Android phone, Safari or WebKit, Windows, macOS,
the full suite.

After a rebase onto main (issues 1350 and 1354), with no conflicts:
`bun run typecheck`, `bun run check:fallow:quick`, the fallow audit, and
`bun run test tests/phone-first-load.test.ts
tests/phone-later-screens-browser.test.ts` (2 pass, 0 fail) all passed.

After a second rebase onto main (issue 1359), a report holds both the hidden
field's changes and dictation's lines: `bun run typecheck` had no errors, and
`bun run test tests/phone-report-log.test.ts tests/phone-report-browser.test.ts
tests/phone-direct-typing-browser.test.ts tests/phone-direct-input.test.ts
tests/phone-direct-typing.test.ts
tests/phone-terminal-dictation-browser.test.ts
tests/phone-direct-screens.test.tsx
tests/phone-terminal-input-browser.test.ts` gave 154 pass, 0 fail.

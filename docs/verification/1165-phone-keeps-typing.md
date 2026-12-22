# Keeping what is typed while the phone is not connected (issue 1165)

Run on Linux x86_64 (Fedora 44) with Bun 1.4.5 and headless Chrome at a phone's size, against the real phone
bridge and terminal sessions with a stand-in pseudo terminal that records what is typed. No phone was used.

## Looked at in real programs

In a real pseudo terminal, `stty -a -F /proc/<pid>/fd/0` from another process says `icanon -echo` while bash's
`read -s` waits, `-icanon -echo` at bash's own prompt, and `icanon echo` while `cat` runs. Only the first
counts as hidden. The macOS command (`stty -f`) was written from its documentation and not run.

## Commands

Each was run with `--parallel=1`.

- `bun run test tests/phone-direct-typing-browser.test.ts`: 24 pass, 0 fail. The connection is lost with the keyboard
  up, words are typed and corrected, a reload, another session, Send once, Discard, 44px buttons upright and
  sideways, hidden input, a removed phone, and the switch off.
- `bun run test tests/phone-kept-typing.test.ts tests/hidden-input.test.ts tests/phone-direct-input.test.ts tests/phone-direct-screens.test.tsx tests/phone-protocol.test.ts`:
  56 pass, 1 fail; the test's own expectation was wrong, and `tests/phone-direct-input.test.ts` alone then gave 28 pass, 0 fail.
- `bun run test tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts tests/phone-samples.test.ts tests/phone-demo-engine.test.ts tests/phone-direct-typing.test.ts`:
  291 pass, 0 fail.
- `bun run test tests/phone-terminal-browser.test.ts`: 60 pass, 0 fail.
- `bun run test tests/phone-direct-screens.test.tsx tests/phone-turn-repair.test.tsx tests/phone-appearance.test.ts tests/phone-current-desktop.test.ts tests/phone-rows.test.tsx`:
  100 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors. `bunx --no-install fallow audit --base origin/main`:
  no introduced issues.

After the review (wrapped prompts, one more ask after the last output, a limit on the asks, no file sent while not
connected), again:

- `bun run test tests/phone-kept-typing.test.ts tests/phone-direct-input.test.ts tests/phone-direct-typing.test.ts tests/phone-direct-screens.test.tsx tests/phone-bridge.test.ts`:
  271 pass, 0 fail.
- `bun run test tests/phone-direct-typing-browser.test.ts`: 24 pass, 0 fail.
- `bun run typecheck`: no errors. The Fallow audit: no introduced issues.

After the rebase onto issue 1163 (answer buttons):

- `bun run test tests/phone-answer-browser.test.ts`: 4 pass, 0 fail. One new test: answers and waiting words together.
- `bun run test tests/phone-direct-typing-browser.test.ts`: 24 pass, 0 fail.

After the rebase onto db2936d1, with the switch on until turned off (issue 1223), on Linux x86_64 with Bun 1.4.5:

- `bun run test tests/phone-direct-screens.test.tsx tests/phone-kept-typing.test.ts tests/hidden-input.test.ts tests/phone-direct-input.test.ts tests/phone-protocol.test.ts tests/phone-bridge.test.ts tests/phone-samples.test.ts tests/phone-socket-engine.test.ts tests/phone-demo-engine.test.ts tests/theme.test.ts tests/phone-appearance.test.ts tests/engine-drift.test.ts tests/phone-typing-field.test.ts`:
  496 pass, 0 fail.
- `bun run test --parallel=1 tests/phone-direct-typing-browser.test.ts tests/phone-answer-browser.test.ts tests/phone-screens-browser.test.ts tests/screens-phone-browser.test.ts tests/phone-settings-gear-browser.test.ts tests/phone-tap-choice-browser.test.ts`:
  65 pass, 1 fail. The failure was the kept image of the demo's terminal, which now shows its waiting words. It was
  looked at and updated, and `tests/screens-phone-browser.test.ts` then passed.
- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

CI run 52376330602 then failed one test of `tests/phone-terminal-browser.test.ts`, which expected the keyboard button to
be off while not connected. With the switch on it stays on, so the test now looks at the other keys.
`bun run test --parallel=1 tests/phone-terminal-browser.test.ts`: all pass.
Run 52377647758 failed one more, in `tests/phone-terminal-input-browser.test.ts`, for the same reason. It had passed
before only when the connection was lost before the desktop's answer came. It now runs with the switch off.
`bun run test --parallel=1 tests/phone-terminal-input-browser.test.ts`, twice: all pass.

## Not tried yet

Nothing was tried on a real phone, on macOS, or on Windows. What to try is in [docs/phone.md](../phone.md), "Issue 1165".

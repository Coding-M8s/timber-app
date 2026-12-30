# Phone: send a review's decided findings to an agent (issue 1521)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, and Chrome
151.0.7922.137:

- `bun run test tests/review-send.test.ts tests/review-artifact-format.test.ts
  tests/phone-review-screens.test.tsx tests/phone-review-state.test.ts
  tests/phone-review-browser.test.ts tests/phone-chops-view.test.ts
  tests/phone-chops-browser.test.ts tests/phone-dispatch.test.tsx
  tests/phone-dispatch-browser.test.ts tests/phone-protocol.test.ts
  tests/phone-bridge.test.ts tests/phone-removal.test.ts
  tests/engine-drift.test.ts tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts
  tests/engine-contract/phone.test.ts tests/store.test.ts tests/theme.test.ts
  tests/phone-appearance.test.ts tests/phone-field-size-browser.test.ts
  tests/phone-actions-browser.test.ts tests/phone-conflicts-browser.test.ts
  tests/phone-workflows-browser.test.ts
  tests/phone-orchestration-plan-browser.test.ts
  tests/phone-demo-engine.test.ts`: 1013 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn, no new finding.
- `bun run check:build`: exit 0, no warning.

Seen in the phone page's demo in headless Chrome at a phone's size, down to
320 pixels wide: Copy and "Send to agent…" at the end of the Review tab, and
the "Send decisions" sheet with the running agent, the new one, its command,
and the message. The browser test found the sheet's Send button squeezed to
24 pixels by a long message, which `src/phone/styles.css` now keeps at full
height for every action sheet.

Not tried: a real phone, a real desktop build with a paired phone, a real
agent receiving the paste, Windows, macOS, WebKit, and the full suite.

After the implementation review's fixes (the sheet reads again before it
offers Send, and more tests):

- `bun run test tests/review-send.test.ts tests/phone-review-screens.test.tsx
  tests/phone-review-browser.test.ts tests/phone-bridge.test.ts
  tests/engine-contract/mock.test.ts tests/phone-protocol.test.ts
  tests/phone-demo-engine.test.ts tests/phone-appearance.test.ts`: 406 pass,
  1 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, `bunx --no-install fallow audit --base
  origin/main`, and `bun run check:build`: as above.

After a rebase onto `808527e7` (no conflict), `check:audit` in the pre-push
hook found two functions of the sheet with no test that counts for coverage,
so one send's ending moved to `src/phone/review-send-view.ts`:

- `bun run test tests/review-send.test.ts tests/phone-review-browser.test.ts
  tests/phone-review-screens.test.tsx`: 37 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:audit`: exit 0.

After a second rebase, onto `c2efe08e`, with one conflict in the list of
requests in `tests/engine-contract/engines.ts` (both sides kept):

- `bun run test tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts
  tests/engine-contract/phone.test.ts`: 314 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.

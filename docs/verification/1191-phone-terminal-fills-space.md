# Phone terminal: no empty space over the keys (issue 1191)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5 and Google Chrome for Testing
159.0.8154.112:

- Before the fix, the two first tests under "issue 1191" in
  `tests/phone-terminal-browser.test.ts` failed: the last line never stood over
  the keys.
- `bun run test` of `tests/phone-mirror.test.ts`, `phone-wrapped-pane`,
  `phone-tap-move`, `phone-swipe`, `phone-terminal-select`,
  `phone-terminal-place`, `phone-reflow`, `phone-appearance`,
  `desktop-stylesheets`, `theme`, `screens-phone-browser`, and the browser tests
  `phone-terminal`, `phone-terminal-size`, `phone-terminal-select`,
  `phone-terminal-links`, `phone-terminal-input`, `phone-terminal-dictation`,
  `phone-attachments`, `phone-pinch`, `phone-sideways`, `phone-desktop-size`,
  `phone-answer`, `phone-places`, `phone-direct-typing`, `phone-settings-gear`,
  `phone-actions`, `phone-field-size`, `phone-orchestration`,
  `phone-plan-limits`, `phone-tap-choice`, and
  `tests/phone-direct-screens.test.tsx`: all pass.
- `bun run test:webkit` of the `phone-terminal`, `phone-terminal-size`,
  `phone-terminal-select`, `phone-terminal-links`, `phone-terminal-input`,
  `phone-attachments`, `phone-direct-typing`, `phone-pinch`,
  `phone-settings-gear`, `phone-sideways`, `phone-desktop-size`, `phone-answer`,
  and `phone-tap-choice` browser tests: all pass.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes, with complexity
  warnings on functions that were already large.
- `bun run check:build`: builds.

The kept image `tests/screens/phone-terminal.png` was updated: the demo's few
lines stand over the keys instead of at the top.

Not tried: a real iPhone, in Safari or in the home-screen app, a photo from a
camera, Windows, macOS, the full suite. The report that the space came after
attaching a photo is not confirmed.

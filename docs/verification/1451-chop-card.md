# One line per chop, with a card for the details (issue 1451)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0, Git 2.98.0, Timber 0.5.9,
and Chromium 159.0.8154.112; the screenshots with the pinned Google Chrome for
Testing 159.0.8154.112. The browser tests run over the mock engine.

- `bun run test tests/chops.test.ts tests/mock-chops.test.ts tests/chop-order.test.tsx
  tests/chop-sounds.test.tsx tests/chop-target.test.ts tests/hover-card.test.ts
  tests/chops-panel-edit.test.tsx tests/chops-panel-format.test.ts
  tests/chops-panel-parts.test.ts tests/chops-panel-steps.test.ts
  tests/chops-panel.test.tsx tests/commit-graph-render.test.tsx
  tests/phone-chops-view.test.ts tests/webkit-tests.test.ts
  tests/engine-drift.test.ts tests/run-chop.test.tsx tests/refresh-timings.test.ts`:
  366 pass, 0 fail.
- `bun run test tests/chops-panel-browser.test.ts tests/chops-card-browser.test.ts
  tests/chops-order-browser.test.ts tests/commit-graph-browser.test.ts`: 55 pass,
  0 fail. `chops-card-browser` drives the card with a real pointer and real key
  presses: the rest before it opens, the next one following, the pointer and
  Tab going into it, Escape, Space, its star, Copy, Edit, and Run, none during
  a drag or beside a menu, and, with the panel on each side, at 240 and 560
  pixels and over the workspace in windows 700 and 427 pixels wide, that it is
  inside the window, a long text scrolls in it, and the page does not grow.
- `bun run test tests/side-panel-rows-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/menu-tooltips-browser.test.ts
  tests/settings-chops-browser.test.ts tests/phone-chops-browser.test.ts`: 39
  pass, 0 fail.
- `bun run test tests/engine-contract tests/screens-desktop-browser.test.ts
  tests/screens-settings-browser.test.ts`: 287 pass, 1 skip, 1 fail. The
  failure is the Rebase screen, 31 pixels off its kept image. The same test on
  an unchanged copy of `origin/main` (e5fbc9e9) fails the same way on this
  machine, so its image was left as it is. Only `tests/screens/chops.png` was
  taken again.
- The pre-push hook's related tests then found two in
  `tests/repository-agents.test.tsx` that read the old footer, and its coverage
  asked for unit tests of what only the browser tests drove. After that change,
  `bun run test tests/chop-card.test.tsx tests/chops-panel-steps.test.ts
  tests/repository-agents.test.tsx tests/hover-card.test.ts`: 71 pass, 0 fail,
  and the second line's four browser files again: 55 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 1, with two
  functions this change does not touch in files it does (`run` in
  src/bun/chops.ts and `readPersonalChop` in src/shared/chops.ts), scored by a
  static estimate without coverage. The pre-push hook's `check:audit` scores
  them with measured coverage.
- Screenshots of the Bots, Workflows, Changes, and Files views and of
  Settings, Chops, taken before and after with the pinned Chrome, are the same
  byte for byte.
- Seen by eye beside the approved mock, dark and light, with its own sample
  chops: 4, 12, and 30 chops, and the card of a prompt.
- Not tried: the desktop build with a real engine, WebKit, Windows, macOS, a
  screen reader, and the full suite.

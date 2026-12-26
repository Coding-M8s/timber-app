# Changes view opens on Uncommitted, Base comes second (issue 1212)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137.

Before any edit, on `origin/main` at 6bdd389d:

- `bun run test` over the 80 test files that name the Changes view, its
  comparison, or the saved choice: 1646 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-phone-browser.test.ts tests/screens-settings-browser.test.ts`:
  32 pass, 0 fail.

After the change:

- `bun run test` over those files and the changes-sections, commit graph, app
  shell, screenshot, and WebKit list tests (88 files): 1734 pass, 10 fail. Two
  were the kept images of the Changes and diff screens, which show the new
  default. Six in `tests/review-panel-browser.test.ts` and two in
  `tests/changes-tab.test.tsx` had relied on Base being the default.
- `bun run test tests/changes-tab.test.tsx tests/review-panel-browser.test.ts`,
  after those tests chose Base: 47 pass, 0 fail.
- `bun run test:screens:update`: wrote `tests/screens/changes.png` and
  `tests/screens/diff.png` and no other image. Both were looked at: Uncommitted
  is first and chosen, with the commit box and the Unstaged and Untracked
  groups under it.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-phone-browser.test.ts tests/screens-settings-browser.test.ts
  tests/screens.test.ts`: 39 pass, 0 fail.
- `bun run test:webkit tests/review-panel-browser.test.ts
  tests/side-panel-rows-browser.test.ts`: 10 pass, 1 fail. The failure is the
  Bots row test in `tests/side-panel-rows-browser.test.ts`, which fails the
  same way on the unchanged `origin/main` files here.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues.

Not tried: Windows, macOS, a real phone, the built desktop app, the full suite.

After rebasing onto `origin/main` at 793f998e (issue 1228), with no
conflicts:

- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: all pass.
- Tests were not rerun here; CI runs them.

CI, on Google Chrome 158.0.8127.88, drew the commit box's resize handle
differently: 36 pixels of the Changes and diff screens. The kept images are
now CI's renders, from its `screen-diffs-3` artifact, so those two screens
differ by those pixels on this machine's Chrome 151.

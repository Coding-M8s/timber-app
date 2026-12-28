# Which chops run, in the chops panel (issue 1455)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0 and bash. The browser tests run
over the mock engine.

- `bun run test tests/session-chop.test.ts tests/foreground.test.ts
  tests/terminal-parse.test.ts tests/terminals.test.ts
  tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts
  tests/engine-drift.test.ts tests/chop-card.test.tsx tests/review.test.ts
  tests/terminals-kept.test.ts`: 804 pass, 1 skip, 1 fail. The failure was the new
  kept-session test, whose fake host named the wrong process; with that fixed,
  `bun run test tests/terminals-kept.test.ts` is 81 pass, 0 fail. New here, with a
  real bash and its terminal: a chop of several commands is one run, a command that
  ends at once leaves no dot, a program that turns bracketed paste on itself still
  runs and Ctrl+C ends it, a shell without bracketed paste never says it runs, a
  renamed chop still runs, and a kept session is judged once when it is adopted.
- The contract case ("a session records the chop that started it") runs against
  the mock engine, the window's build, and a phone's build: 406 pass, 1 skip,
  0 fail with `tests/engine-contract/` and four more files.
- 20 unit and render test files of the chops, the mock engine, and the terminal
  panel: 420 pass, 3 fail. The three were new tests in tests/chops-panel.test.tsx
  that did not read the chops first; fixed, that file is 39 pass, 0 fail.
- `bun run test tests/chops-groups-browser.test.ts tests/chops-card-browser.test.ts
  tests/chops-panel-browser.test.ts`: 44 pass, 0 fail. The new tests click a tile,
  see the dot on it and on a closed group, go back to its session with one
  click, and run it again from the menu; and end a chop while its menu, its card,
  or a half typed form is open. That one first failed: "Run again" left the open
  menu and took the keyboard with it. The menu now keeps the entries it opened with.
- `bun scripts/test-webkit.ts tests/chops-groups-browser.test.ts`, on WebKitGTK
  under xvfb: 13 pass, 0 fail.
- `bun run check:build`: passes.
- `bun run test tests/chops-search-browser.test.ts tests/chops-order-browser.test.ts
  tests/run-chop-browser.test.ts tests/phone-chops-browser.test.ts
  tests/settings-chops-browser.test.ts`: 36 pass, 0 fail.
- `tests/endless-animations.test.ts` checks from the stylesheets that the dot stands
  still under reduced motion and while the window is away.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/screens-phone-browser.test.ts`: 10 pass, 1 fail. The failure is the Rebase
  screen, 31 pixels off its kept image, as recorded for an unchanged `main` on this
  machine in 1451-chop-card.md.
- `createTerminalSessions` with this machine's own bash startup files and the chop
  `sleep 1 && sleep 1`, then `sleep 1` on a second line: running from 113 ms to
  3129 ms after the start, told once each.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: passes.
- Seen by eye beside the approved mock, dark and light, with its own 12, 30, and
  100 sample chops.
- The first CI run failed tests/desktop-stylesheets.test.ts: the dot's stylesheet was
  imported by its component, not by styles.css. Fixed, that file with
  tests/endless-animations.test.ts, tests/chop-card.test.tsx, and
  tests/chops-panel.test.tsx is 55 pass, 0 fail, and
  tests/chops-groups-browser.test.ts 13 pass, 0 fail. The same run also failed one
  test of tests/phone-history-browser.test.ts, which passes here, three times of three.
- Not tried: the desktop build, a real agent's prompt chop, zsh and fish (not
  installed here), macOS, Windows, a screen reader, and the full suite.

# Right click on empty tab-strip space (issue 1380)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137:

- `bun run test tests/session-chips-wrap-browser.test.ts` with the new tests
  and without the fix: 12 pass, 3 fail. The three new tests failed because the
  right click's default action was not prevented.
- `bun run test tests/session-chips-wrap-browser.test.ts
  tests/terminal-store.test.tsx tests/sessions.test.tsx
  tests/terminal-panel-parts.test.ts tests/tiling-parts.test.ts`: 135 pass,
  0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

The tests send synthetic `contextmenu` events. They show that the page refuses
the webview's menu on the empty strip, not that the native menu stays closed.

Not tried: a right click by hand in the built app, WebKit, macOS, Windows, and
the full suite.

# `bun run build` prints no warnings (issue 1354)

Run on Linux x64 with Bun 1.4.5, Node 25.9.0, Vite 8.3.8.

## Warnings before and after

- `bun run check:build` on the unchanged tree (db17bcef, with the new script
  copied in): exit 1. For both configs it printed the config loading warning
  and the large chunk warning, and one `INEFFECTIVE_DYNAMIC_IMPORT` each
  (`terminal-view.ts`, `mock-file-changes.ts`).
- `bun run check:build` on the changed tree: exit 0, stderr holds only Bun's
  echo of each command.
- `bunx vite build --config vite.config.ts --configLoader native` and the same
  with `vite.phone.config.ts`: both built.

## The phone's first load

Every script and stylesheet `dist-phone/index.html` names, in bytes, gzip by
`node:zlib` for both sides.

| | Before | After |
| --- | --- | --- |
| Scripts | 1,458,905 (460,556 gzip), 1 file | 1,015,855 (326,783 gzip), 4 files |
| Stylesheets | 84,396 (15,556 gzip) | 84,396 (15,556 gzip) |

The screens loaded as soon as the page has drawn are another 412 kB (128 kB
gzip) chunk, so a phone downloads about as much as before, with less of it
before the first screen.

The window's largest script went from 3,416.89 kB to 2,863.14 kB: xterm and
the drawn terminals now load when a terminal first shows.

## Tests

- `bun run test` with the 81 files below: 1320 pass, 0 fail.
- After that, `useLaterScreens` moved into `ScreenUnderSettings` for the
  audit. Run again after the move: the phone first load, later screens, page,
  terminal, files, arena, clean up, keep, and screens files (55 pass, 0 fail).
- After review, with the new `tests/phone-later-screens-browser.test.ts`:
  `bun run test tests/phone-later-screens-browser.test.ts
  tests/phone-later-screens.test.tsx tests/phone-first-load.test.ts
  tests/check-web-build.test.ts tests/webkit-tests.test.ts`: 17 pass, 0 fail.
- On the final code: `bun run typecheck` with no errors,
  `bun run check:fallow:quick` with no issues,
  `bunx --no-install fallow audit --base origin/main` with no introduced
  issues, `bun run check:build` exit 0, and the by hand walks below.

- After a rebase onto origin/main (28fb4eab), the pre-push hook's audit ran the
  related tests with coverage: 6195 pass, 1 fail.
  `tests/release-workflow.test.ts` held the CI build job's old command, and now
  expects `bun run check:build`: `bun run test tests/release-workflow.test.ts`
  passes.

- CI's Fallow job then failed "Check the whole repository": the new unit test
  imported `src/phone/App.tsx`, so coverage counted its functions, and
  `ReportScreen.tsx`'s, as untested. The test now draws `drawLater`
  (`src/phone/screens/LaterScreen.tsx`) instead. `bun run test
  tests/phone-later-screens.test.tsx tests/phone-later-screens-browser.test.ts
  tests/phone-first-load.test.ts tests/phone-page-browser.test.ts --coverage`:
  15 pass, 0 fail, and the lcov file names neither file. That a screen with
  nothing to show stays Workspace while the screens load has no test now.

- After a rebase onto origin/main (279c78f2, issue 1346), with one conflict in
  `src/phone/App.tsx`: `bun run check:build` exit 0, and `bun run test
  tests/phone-first-load.test.ts tests/phone-later-screens.test.tsx
  tests/phone-later-screens-browser.test.ts
  tests/phone-clean-up-browser.test.ts tests/screens-phone-browser.test.ts`:
  14 pass, 0 fail. The phone's first load, scripts: 1,464,720 (462,770 gzip)
  on 279c78f2, 1,020,660 (328,088 gzip) with this change; stylesheets 84,814
  on both.

The files:

```
tests/arena-dashboard-browser.test.ts
tests/arena-dashboard.test.tsx
tests/check-web-build.test.ts
tests/file-icons.test.ts
tests/phone-answer-screens.test.tsx
tests/phone-appearance.test.ts
tests/phone-arena-browser.test.ts
tests/phone-arena-compare.test.ts
tests/phone-arena-moves.test.tsx
tests/phone-arena-params.test.ts
tests/phone-arena-screens.test.tsx
tests/phone-arenas-real.test.ts
tests/phone-bridge.test.ts
tests/phone-clean-up-browser.test.ts
tests/phone-clean-up.test.tsx
tests/phone-conflicts-browser.test.ts
tests/phone-demo-engine.test.ts
tests/phone-direct-screens.test.tsx
tests/phone-dispatch.test.tsx
tests/phone-files-browser.test.ts
tests/phone-files-format.test.ts
tests/phone-files-handlers.test.ts
tests/phone-files-params.test.ts
tests/phone-files-place.test.ts
tests/phone-files-screens.test.tsx
tests/phone-files-search-browser.test.ts
tests/phone-first-load.test.ts
tests/phone-keep-browser.test.ts
tests/phone-keep-place.test.ts
tests/phone-later-screens.test.tsx
tests/phone-orchestration.test.tsx
tests/phone-page-browser.test.ts
tests/phone-remove-with-sessions.test.ts
tests/phone-save-if-unchanged.test.ts
tests/phone-sw-build.test.ts
tests/phone-terminal-browser.test.ts
tests/phone-terminal-dictation-browser.test.ts
tests/phone-terminal-feed.test.ts
tests/phone-terminal-hold.test.ts
tests/phone-terminal-input-browser.test.ts
tests/phone-terminal-keys.test.ts
tests/phone-terminal-links-browser.test.ts
tests/phone-terminal-output.test.ts
tests/phone-terminal-place.test.ts
tests/phone-terminal-select-browser.test.ts
tests/phone-terminal-select.test.ts
tests/phone-terminal-size-browser.test.ts
tests/phone-upload-ledger.test.ts
tests/phone-workflows.test.tsx
tests/screens-phone-browser.test.ts
tests/search-files-browser.test.ts
tests/search-files-start.test.ts
tests/search-files.test.ts
tests/terminal-answer.test.ts
tests/terminal-appearance.test.tsx
tests/terminal-bare-path-browser.test.ts
tests/terminal-drop.test.ts
tests/terminal-find-browser.test.ts
tests/terminal-find.test.ts
tests/terminal-focus.test.ts
tests/terminal-format.test.ts
tests/terminal-links.test.ts
tests/terminal-panel-parts.test.ts
tests/terminal-parse.test.ts
tests/terminal-path-open.test.ts
tests/terminal-paths-split.test.ts
tests/terminal-paths.test.ts
tests/terminal-path-target.test.ts
tests/terminal-program-copy.test.ts
tests/terminal-recordings.test.ts
tests/terminal-redraw.test.ts
tests/terminal-search-view.test.ts
tests/terminal-sessions.test.ts
tests/terminal-store.test.tsx
tests/terminal-view-parts.test.ts
tests/terminal-web-links-browser.test.ts
tests/terminal-widths-browser.test.ts
tests/terminal-widths.test.ts
tests/terminal-wrapped-path-browser.test.ts
tests/theme.test.ts
tests/tiling-parts.test.ts
```

## By hand

The built `dist/` and `dist-phone/`, each served from 127.0.0.1 and opened in
headless Chrome:

- Phone: Welcome drew and the later screens' chunk was fetched; "Try the demo"
  fetched the demo and showed Workspace; a session's mark opened its terminal,
  which drew its text. No page errors.
- Window: Open terminal fetched the terminal's chunks, the terminal drew with
  xterm's stylesheet applied, and Ctrl+Shift+F from it opened search. The
  screen looked the same as the unchanged build's. No page errors.
- `bun run dev:web` and `bun run dev:phone`: each answered 200 on its port.
- `bun run build` (the full desktop build), in this tree and in a new copy of
  its files after `bun install --frozen-lockfile`: exit 0, no warning.
- `bun run test:desktop`: exit 0, 2 and 3 pass, 0 fail.

Not tried: Windows, macOS, a real phone, the full suite.

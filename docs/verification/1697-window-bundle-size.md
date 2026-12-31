# Window bundle back under the chunk limit (issue 1697)

The mock engine and its sample data moved out of the window's first script:
`createEngine` in `src/mainview/engine/index.ts` imports them from the new
`src/mainview/engine/browser.ts` only in a plain browser tab, as it already
imported the desktop engine only in the desktop window.

## Machine

Windows 11 Home 10.0.26300, x64. Bun 1.4.5, Git 2.50.1.windows.1, Timber
0.5.10, Google Chrome 159.0.8154.113. Vite 8.3.8.

## Sizes

What took the room was read from a source map of the window's script
(`vite build --sourcemap`, then the bytes of each mapped segment summed by
source file). The largest parts were react-dom (208 kB), the store (87 kB),
and the mock engine: `src/mainview/engine/mock*.ts` together came to 314 kB,
with the shared runners only the mock uses on top.

| Build | `dist/assets/index-*.js` | Limit |
| --- | --- | --- |
| main, 0c5cf6f8 | 3,303.32 kB (gzip 987.34 kB) | 3300 kB, warning |
| this change | 2,576.42 kB (gzip 753.24 kB) | 3300 kB, 724 kB under |

The new chunk `dist/assets/browser-*.js` is 557.47 kB (gzip 181.81 kB) and is
loaded only in a browser tab. The phone page's script, `dist-phone/assets/index-*.js`,
is 698.32 kB and did not change.

## Commands and results

- `bun run check:build`: exit 0 on its second run. Its first run printed
  Rolldown's `[PLUGIN_TIMINGS]` note (the `timber-file-icons` plugin took 25% of
  a 4 s build while other workers ran tests on the machine) and so exited 1;
  the chunk size warning was gone in both runs.
- `bun run test tests/window-first-load.test.ts tests/phone-first-load.test.ts`:
  2 pass, 0 fail.
- The same test with `src/mainview/engine/index.ts` from origin/main: fails,
  listing `src/mainview/engine/mock-sync.ts`, `mock-crew.ts`, and the rest in
  the first load.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed files.
- The built `dist/` served over http and opened in headless Chrome
  (`--headless=new --virtual-time-budget=8000 --dump-dom`): the plain page drew
  the sidebar with 8 group headers and no "could not start" message, and
  `?timber=not-found` showed "Timber is not installed".

The desktop window itself was not started for this change: its path in
`createEngine` is unchanged.

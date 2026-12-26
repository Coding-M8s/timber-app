# Terminal find follows a full-screen program's redraws (issue 1217)

2026-12-26, Linux x86_64, Bun 1.4.5, Git 2.43, headless Google Chrome 151 and
WebKitGTK 2.52.6 for the browser tests, Claude Code 2.1.358 in the app.

## Commands

- `bun run test tests/terminal-search-view.test.ts tests/terminal-find.test.ts
  tests/terminal-find-browser.test.ts`: 41 pass, 0 fail. The browser file
  redraws the alternate screen in place with the cursor put back and no line
  feed, erases, scrolls, deletes a line, holds drawing back over several
  writes, and resizes, and reads the marks from the list xterm draws from.
- `bun run test:webkit tests/terminal-find-browser.test.ts` (WebKitGTK under
  xvfb): 22 pass, 0 fail.
- The eleven new browser tests run against `main`'s `terminal-find.ts`: ten
  fail. The one that passes changes the size, which the addon already searches
  again for. Several of the ten stop at a check for the current match's own
  mark, which `main` never makes, so the count does not say that each
  reproduces the bug. The run in the desktop app below does.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: passes.

## In the desktop app

A development build (`electrobun build --env=dev`) under `xvfb-run`, in a
sandbox HOME, driven by the test control channel and XTEST. Claude Code ran in
full screen (`CLAUDE_CODE_NO_FLICKER=1`) against a local stand-in for the
Messages API that streams a long list, so no account was used and the replies
were not a model's. Find was opened with Ctrl+F while the reply streamed, then
the transcript was scrolled with the mouse wheel. Screenshots of the display:

- With `main`'s code, after the reply: the three marks were on "plain hay"
  rows, and the rows with "needle" had none.
- With this change: while streaming, after it stopped, and after scrolling up
  and down, the marks were on the "needle" of each row shown that had one, the
  count was 3, and marks left and came with the rows.
- After Next or Previous with nothing printed since, the count moved on but
  the picture of the window still showed the current match of the step before,
  also 3 seconds later. `main`'s code does the same there, and the same steps
  in a browser, Chrome and WebKitGTK, draw the current match right. It was
  seen only under xvfb, and not tried on a real display.

## Speed

Headless Chrome over the mock engine. Time of the search run as a write is
parsed, on an alternate screen of 200 by 50 (median of 20 redraws that scroll,
and of 30 spinner writes):

| Query | Matches | Scrolling | Spinner |
| --- | --- | --- | --- |
| needle | 7 | 0.6 ms | 0.5 ms |
| the | 96 | 2.3 ms | 1.3 ms |
| e | 453 | 4.5 ms | 4.4 ms |
| a space | 728 | 0.4 ms (changed marks taken off only) | 4.9 ms |

The slowest single write was 20 ms. A search over 8 ms is not run at each
write.

With 10,000 lines of scrollback, from a letter typed in the bar to the next
frame, and one press of Next, this change and `main`'s code:

| Query | This change | `main` |
| --- | --- | --- |
| e | 82 ms, step 2 ms | 88 ms, step 3.3 ms |
| error | 72 ms, step 1.5 ms | 82 ms, step 2.5 ms |
| needle | 73 ms, step 1.2 ms | 62 ms, step 1.5 ms |
| not there | 63 ms | 61 ms |

## Not tried

- A real display, and a reply from a model.
- Codex or another program in full screen.
- macOS and Windows.
- The full test suite, which CI runs.

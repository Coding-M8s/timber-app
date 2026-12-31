# Spike: open another computer's Timber in the window (issue 1646)

The conclusions are in [decision 0006](../decisions/0006-open-another-computer.md).

## Linux

2026-12-30, Linux x64 (Arch, kernel 7.4.0) with WebKitGTK 2.54.6, Xvfb 26.1,
Bun 1.5.0, Git 2.98.0, Timber 0.5.10, Electrobun 2.0.8.

**How it was set up.** Two copies of one development build
(`bunx --no-install electrobun build --env=dev`) on one machine, each with its
own HOME, XDG folders, repository, and Xvfb display of 1280x800. The "other
computer" was a real Timber with phones allowed, listening over plain `http` on
an address that is not loopback: on 127.0.0.1 a page counts as secure and has a
clipboard that a real second computer's page does not. The viewer opened its
page with a throwaway script, `src/bun/spike-1646.ts`, which was removed before
the merge: it added an `<electrobun-webview sandbox partition="persist:spike-1646">`
to Timber's page, or made a `new BrowserWindow({ sandbox: true })`. Mouse and keys came from
`xdotool`, the clipboard from `xclip`. What the page held was read through
WebKit's inspector, and what was typed from the other Timber's session.

| Check | Web view inside | Second window |
| --- | --- | --- |
| Pairs from a link | yes | yes |
| `isSecureContext`, `navigator.clipboard` | false, none | false, not read |
| Click in the terminal gives it the keyboard | no | no |
| "Show keyboard", then type `echo ...-$((40+2)) "q"\|cat` | arrived whole | arrived whole |
| Ctrl+V | pastes | pastes |
| Ctrl+Shift+V, Shift+Insert | paste | not tried |
| Select, right click, Copy | copies | copies |
| Ctrl+Shift+C, Ctrl+C on a selection | copy nothing | not tried |
| Wheel over `seq 1 500` | scrolls | scrolls |
| Wheel over `less`, or a program with mouse reporting | nothing | not tried |
| Still paired after the viewer restarts | yes | yes |
| Live again by itself after the other computer restarts | yes | not tried |

More, for the web view inside:

- Keys that reached `cat -v`: arrows, Home, End, PgUp, Delete, Ctrl+A, Ctrl+C,
  Ctrl+L, Tab, Escape. Keys that did not: Shift+Tab (the focus moved to the next
  button), Alt+B, F5, Ctrl+Left, Ctrl+Right. Ctrl+Backspace arrived as a plain
  Backspace, seen in the second window with `stty -icanon`.
- The command palette opened behind the view and took "hello" unseen. With
  `addMaskSelector("dialog[open]")` nothing changed. With `toggleHidden(true)`
  the palette showed, and the page was still live after `toggleHidden(false)`.
- Ctrl+Shift+P opened the palette with the focus in Timber's page, and nothing
  with the focus in the other computer's.
- The view followed the window from 1280x800 to 1000x700 and back.
- `hostBridge` and `internalBridge` are not there in the sandboxed view, nor in
  the sandboxed second window. Timber's own page has both.

The iframe loaded and paired, and the palette showed over it. After a restart
its storage was empty and it asked to pair. The framed page could see the
window's `hostBridge` handler. Whether a message from there is acted on is not
known: the same message sent from Timber's own page had no effect either, so the
probe shows nothing.

Two addresses:

- A script with the real bridge and a self-signed certificate paired over `ws`,
  then connected with the same record over `wss`, then `ws` again: accepted each
  time, one paired device. A second bridge with another key refused it (4401).
- In the web view, a second address (a proxy to the same bridge, both `http`)
  showed Welcome. With the record put into its storage and `origin` changed, it
  showed Workspace, live. The other computer's paired devices stayed at 3.

Commands:

- With the removed script, the other computer: `TIMBER_PHONE_HOST=<its address> TIMBER_SPIKE_OFFER=1`, and
  the viewer: `TIMBER_SPIKE_OPEN=<link> TIMBER_SPIKE_WAY=inside|window|iframe`,
  each with `TIMBER_APP_TEST_CONTROL` and a sandbox like that of
  `tests/support/desktop-app.ts`, starting `build/dev-linux-x64/Timber-dev/bin/launcher`.
  A stand-in `tailscale` that fails was first on PATH, so no certificate was
  asked for.
- `bun run test tests/phone-bridge.test.ts -t https`: 5 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick` and
  `bunx --no-install fallow audit --base origin/main`: exit 0.

Not tried on Linux: Wayland, a real second computer or a slow network, a real
certificate from Tailscale, a window manager (Xvfb had none, so nothing is said
of focus and stacking between two windows), closing one of the two windows, an
agent in the terminal, files dropped on the page, and how any of it feels by
hand.

## Windows

2026-12-31, Windows 11 Home (10.0.26300) x64, WebView2 159.0.4402.78,
Bun 1.4.5 for scripts and 1.4.4 bundled, Git 2.50.1, Timber 0.5.10,
Electrobun 2.0.8.

**How it was set up.** The same throwaway script, in two copies of a development
build on one machine. Each had its own `APP_IDENTIFIER` (changed for the build
only) and `APPDATA`, so the installed Timber was not touched. The other computer
listened over plain `http` on this machine's Wi-Fi address. Keys, mouse, and
wheel were real Windows input (`SendInput`), sent only while a test window was in
front. Text was sent as Unicode input and key combinations as key presses. A
small program in the other Timber's PowerShell session wrote down every
byte that reached it. Pages were read through WebView2's debugging port, and
pictures taken of the window as Windows draws it (`PrintWindow` for the row that
hides the view, the screen for the others).

`TIMBER_APP_TEST_CONTROL` was set, which keeps the test copies out of the
person's keyring. The control itself refused to start on Windows. `USERPROFILE`
and `LOCALAPPDATA` were the person's own: with `USERPROFILE` moved, WebView2 did
not open its debugging port.

| Check | Web view inside | Second window |
| --- | --- | --- |
| Pairs from a link | yes | yes |
| `isSecureContext`, `navigator.clipboard` | false, none | not read |
| Click in the terminal, then type | nothing arrives | nothing arrives |
| "Show keyboard", then type | `echo "ok-$(40+2) q\|;"` arrived whole | the same |
| Shift+Tab | arrives (`ESC [Z`) | arrives |
| Ctrl+V, Ctrl+Shift+V, Shift+Insert | paste | paste |
| Select, right click, Copy | copies | copies |
| Ctrl+C, Ctrl+Shift+C on a selection | copy nothing | copy nothing |
| Wheel over `1..500` | scrolls | scrolls |
| Wheel over `less` | nothing | not tried |
| Wheel over a program with mouse reporting | nothing | nothing |
| Still paired after this Timber restarts | yes | yes |
| Live again by itself after the other Timber restarts | yes | not tried |
| Ctrl+Shift+P with the focus in the page | opens nothing | not tried |
| Ctrl+Shift+P after a click in the sidebar | the palette opens, hidden behind the page | not tried |
| Palette opened by a script, hiding the view while a dialog is open | the palette shows, and the page is back after | (none) |
| Close the second window | (none) | Timber's own window stays |

More:

- After a click in the terminal the focus was on the page's body inside, and on
  the terminal's own `Terminal input` in the second window. Typed text arrived
  in neither.
- Keys that arrived inside: Up, Home, End, PgUp, Delete, Tab, Escape, Ctrl+A,
  Ctrl+C, Ctrl+L. Ctrl+Backspace arrived as a plain Backspace. Ctrl+Left,
  Ctrl+Right, and Alt+B did not arrive.
- While the view was hidden its place was light gray, in a dark window.
- The sandboxed view has a function named `__electrobunInternalBridge`, which
  Linux did not show, but nothing behind it: asking for the native object gave
  "Element not found", for `hostBridge` and `bunBridge` too. Only `eventBridge`,
  which carries page events, is there.
- Once, WebView2's debugging port stopped answering while the second window was
  open. The page went on working, and its last checks were read from the byte
  log, the clipboard, and pictures instead.

Commands, with the throwaway script and `APP_IDENTIFIER` changed in each copy:

- `bun scripts/fetch-timber.ts`, `bunx --no-install electrobun prepare`,
  `bunx --no-install vite build`, `bun run build:phone`, `bun run build:host`,
  then `bunx --no-install electrobun build --env=dev` for each copy.
- `build/dev-win-x64/Timber-dev/bin/launcher.exe`, with
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=0`. The other
  computer: `TIMBER_PHONE_HOST=<its address> TIMBER_SPIKE_OFFER=1`. The viewer:
  `TIMBER_SPIKE_OPEN=<link> TIMBER_SPIKE_WAY=inside|window`, and
  `TIMBER_SPIKE_HIDE=1` for the row that hides the view.

Commands, with the throwaway script removed and the branch rebased on main:

- `bun run test tests/phone-bridge.test.ts -t https`: 5 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit 0.

Not tried on Windows: a real second computer or a slow network, `https` and two
addresses, the iframe, `addMaskSelector`, F5 on its own, letter keys as real key presses, an agent in the
terminal, files dropped on the page, several screens or a display scale other
than 100%, and how typing and scrolling feel to a person.

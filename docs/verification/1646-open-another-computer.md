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
page with the throwaway `src/bun/spike-1646.ts`. Mouse and keys came from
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

- The other computer: `TIMBER_PHONE_HOST=<its address> TIMBER_SPIKE_OFFER=1`, and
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

Not done yet. To do it:

1. On the other computer, open Timber, then Settings, Phone. Turn on "Let phones
   connect", open Connect a phone, and copy the link. Leave the dialog open.
2. On Windows, quit Timber, check out this branch, run `bun install`, and in
   PowerShell:

   ```powershell
   $env:TIMBER_SPIKE_WAY = "inside"   # then again with "window"
   $env:TIMBER_SPIKE_OPEN = "<the link>"
   bun run start
   ```

3. Press Pair. For the restart check, quit, set `TIMBER_SPIKE_OPEN` to the
   address without `#` and what follows, and start again.
4. Each way needs a new link, as a link works once and for 10 minutes.

Write what was seen, with the Windows version:

| Check | Web view inside | Second window |
| --- | --- | --- |
| Pairs from a link | | |
| Click in the terminal, then type | | |
| "Show keyboard", then type | | |
| Shift+Tab | | |
| Ctrl+V | | |
| Select, right click, Copy | | |
| Wheel over `seq 1 500`, then over `less` | | |
| Still paired after this Timber restarts | | |
| Live again after the other Timber restarts | | |
| Ctrl+Shift+P after a click in the sidebar: is the palette hidden behind the page? | | |
| Close one of the two windows: does the other stay? | (none) | |
| How typing and scrolling feel | | |

To see whether hiding the view fixes the palette, start with
`$env:TIMBER_SPIKE_HIDE = "1"`, which hides it while a dialog is open.

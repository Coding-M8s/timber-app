# Pixelated terminal text: repair xterm.js or switch (issue 1219)

A spike. No product code changed.

## Answer

**Recommendation: repair, keep xterm.js.** Two things soften terminal text on
Linux.

1. **In our window, at fractional scales (seen).** At 125%, 150%, 160%, and
   175%, xterm.js's WebGL canvas is at some pane sizes shown a fraction of a
   device pixel larger or smaller than it is, and the web view resamples it.
   Sizing the canvas to whole device pixels removed it in every case tried.
2. **Outside our window, on monitors at different scales (likely, from
   source and simulation).** COSMIC resizes the whole X11 window on every
   monitor but one scale's. This softens far more than the first, and nothing
   in the page can repair it.

A switch to `ghostty-web` would avoid the canvas blur at 125%, 150%, and 175%,
where its canvas is not resampled (its text was measured at 150% only). It has
faults of its own (at 160% its canvas is resampled too, and cell edges are
smoothed at every fractional scale), does nothing for the second cause, reads
output less than half as fast, and would mean rebuilding much of the terminal.
A small sizing repair removes the blur it would avoid.

**The report itself is not reproduced.** It was seen on a teammate's screen
during the yearly wrap-up. Their operating system, display scale, app zoom,
and whether it was seen over a screen share are not known.

## Setup

- Pop!_OS 24.04 x64, COSMIC (cosmic-comp 0.1~1798052684), Xwayland 24.1.13,
  Intel Arc (Meteor Lake), WebKitGTK 2.52.6.
- Bun 1.4.5, xterm.js 6.0.0 with addon-webgl 0.19.0, `ghostty-web` 0.4.0,
  kitty 0.32.2, Codex CLI 0.179.0, Claude Code 2.1.358.
- Development builds of a copy of this branch, in a sandbox home, with a
  temporary hook in the test control channel to measure the page and to draw
  `ghostty-web` over the session's xterm.js with the same bytes. The hook and
  the probe scripts were scratch files and are not committed.
- Codex and Claude Code ran for real against a local stand-in for their
  model servers, with no account.
- Unless said otherwise: app zoom 100%, Geist Mono 13 (the default), line
  height 1.2, WebGL drawing, DMA-BUF off (Auto on Intel), GPU compositing on.
- `ghostty-web` got the same font, size, colors, and columns. It has no line
  height, so its rows sit closer, and nothing matched xterm.js's
  `minimumContrastRatio` or `rescaleOverlappingGlyphs`, which touch dim text.
- Screens: Xvfb (software drawing), and a headless weston on the GPU with a
  rootful Xwayland, as for issue 1210. Both are captured as the X window's
  own pixels, before any compositor scaling.
- Scales were set with `GDK_DPI_SCALE` or with app zoom.

## Commands

The build, in the scratch copy:

```sh
bunx electrobun prepare && bunx vite build && bun run build:phone \
  && bun run build:host && bunx electrobun build --env=dev
```

Each probe started the built app through `tests/support/desktop-app.ts`,
read the page through the hook, and captured with
`import -window root`:

```sh
GDK_DPI_SCALE=<scale> xvfb-run -a -s "-screen 0 2560x1600x24" bun <probe>.ts
# On the GPU: these two inside each other, then the probe on DISPLAY=:7.
weston --backend=headless --renderer=gl --socket=rig --width=2560 --height=1600 --idle-time=0
Xwayland :7 -geometry 2560x1600
# The normal terminal, with the recorded bytes.
kitty --config NONE -o font_family='Geist Mono' -o font_size=9.75 \
  -o 'modify_font cell_height 120%' -o initial_window_width=116c \
  -o initial_window_height=27c sh -c 'cat <bytes>; sleep 30'
# The compositor's resize, simulated: shrunk, and enlarged.
convert <capture> -filter triangle -resize 66.6667% <out>
convert <capture> -filter triangle -resize 150% <out>
```

Speed was timed in the page on the GPU rig: 128 writes of 64 KiB of colored
lines, each waited for, then one frame, into a new terminal of each library,
five times in turn, with plain options,
not Timber's full setup. xterm.js (WebGL): 2502, 2231, 2042, 2060, 1748 ms.
`ghostty-web`: 4909, 4299, 4819, 4465, 5665 ms.

Under Xvfb a capture can show the frame before the last one drawn with WebGL,
so each screen was printed again before it was captured.

## What was seen

"Full-strength share" below: of the lit pixels in one line of text (grey level
over 40 of 255), the share over 190. Sharper text scores higher.

### At 100%, everything is sharp

A Codex session in Timber (WebGL and elements) matched `ghostty-web` glyph for
glyph, and kitty showing the same bytes at the same cell size nearly so (kitty
draws a little bolder). Full-strength share: Timber 0.39, `ghostty-web` 0.39,
kitty 0.48. Claude Code and a plain shell looked the same way. kitty was given
the recorded output, so its replies to Codex's questions show as text in
Codex's input line.

### At fractional scales, the WebGL canvas is resampled

A pattern of two flat background colors was drawn, and pixels of any other
grey were counted, per thousand. This WebKitGTK has no
`devicePixelContentBoxSize`, so xterm.js's own correction of the canvas size
never runs. It sets a height in whole CSS pixels instead: at 160%, a canvas of
297 device pixels is shown 297.59 high.

| Scale | Canvas sizes blurred (`GDK_DPI_SCALE`, Xvfb) | Blurred, per thousand | Sized to device pixels | Elements |
| --- | --- | --- | --- | --- |
| 125% | 2 of 5 | 19 | 0 | 0 |
| 150% | 2 of 5 | 18 | 0 | 0 |
| 160% | 2 of 4 | 16 | 0 | 0 |
| 175% | 2 of 5 | 12 to 16 | 0 | 0 |

- "Sized to device pixels" set the canvas's CSS width and height to its own
  size divided by the ratio, in the running page. It gave 0 at every size.
- Elements were measured at one size per scale.
- On the GPU, at 150% and 160% with DMA-BUF off, and at 160% with it on, the
  numbers were the same.
- App zoom does it too: blurred at 150% and 175%, not at 125% or 160% at the
  one size tried for each.
- On text the softening is mild. A test screen at 160%: full-strength share
  0.26 as it is, 0.31 sized to device pixels, 0.29 with elements (crop
  `300x70+575+558` of each capture, its flat background, grey 55 to 68, left
  out). A Codex session at 160% showed the same softness beside elements.
- At 100% and 150% full pane, the sizes matched and nothing was blurred.
- `ghostty-web` on the same pattern, per thousand: 24 at 125%, 14 at 150%,
  26 to 72 at 160%, 16 at 175%. At 125%, 150%, and 175% its canvas is its
  own size and only the edges of its cells are smoothed, as a cell is not a
  whole number of device pixels: a Codex line at 150% had a full-strength
  share of 0.45, the same as our canvas at a size that is not resampled
  (elements 0.47). At 160% through `GDK_DPI_SCALE` its canvas is resampled
  (703x191 shown at 703.98x191.98), with seams between cells. 200% was not
  checked with any of them.

The WebGL glyph atlas, which cuts out pixels close to the background, was a
second suspect. At 100% and 150% WebGL and elements looked alike, dim text on
a background included, so it is not one there.

Zoom changed from 100% to 150% with a terminal open: xterm.js resized its
canvas to the new scale, as after a fresh start.

### Outside the window, COSMIC resizes it

The window is an X11 window (see
[display server on Linux](../architecture.md#display-server-on-linux)), and
X11 has one scale for every monitor. From the source of cosmic-comp
(`update_xwayland_settings` in `src/xwayland.rs`): by default
(`descale_xwayland` is `Fractional`) that scale is the one of the Xwayland
primary monitor, and every other monitor shows X11 windows resized to fit.

On the machine used, the saved layout puts a 3440x1440 monitor at 100% beside
a 2560x1440 one at 150%, which is the Xwayland primary. A window on the first
is then drawn at 1.5 times its size and shrunk to two thirds. The window
measured for issue 1210 there was 5160 wide, which is 3440 times 1.5.

Those monitors were not connected for this run, so the resizing was
**simulated** by scaling the captured window with linear filtering. The same
line of Codex text ("Nothing else needs building.", crops `270x20+0+262` of
xterm.js at 100%, `270x20+0+22` shrunk, `270x15` of `ghostty-web`, at `+194`
and `+14`), full-strength share:

| What the screen shows | xterm.js | `ghostty-web` |
| --- | --- | --- |
| Drawn at 100%, shown as drawn | 0.39 | 0.39 |
| Drawn at 150%, shrunk to 100% | 0.03 | 0.03 |
| Drawn at 100%, enlarged to 150% | 0.08 | 0.11 |

A native Wayland terminal beside the window is not resized.

## The other terminal, compared

`ghostty-web` has sharp text at some scales where ours is soft, so here is
what a switch would mean. Only speed and sharpness were measured. The rest is
read from its type declarations and from our source.

| | xterm.js 6.0.0 (now) | `ghostty-web` 0.4.0 |
| --- | --- | --- |
| Speed: 8 MB of colored lines written to a 116x27 terminal in the window, GPU rig, median of 5 | 2.1 s | 4.8 s |
| Drawing | WebGL, elements past 12 panes | 2D canvas only |
| Sharpness at 100% | sharp | sharp |
| Sharpness at fractional scales | soft at some pane sizes, repairable | cell edges smoothed; resampled at 160% |
| Two monitor scales under COSMIC | softened | softened the same |
| Linux | in use | ran here |
| macOS, Windows | in use; not looked at here | not tried; WebAssembly and a 2D canvas should run |
| Maturity | used widely | version 0.4.0 |

What would have to be rebuilt, or checked, with 24 files under `src/` that
import xterm.js:

- **Find.** It has no search addon, and no markers or decorations for the
  highlights.
- **Links.** It has a link provider API and finds web and OSC 8 links itself;
  our paths across wrapped rows and our opening rules would move onto it.
- **Copy.** It has selection and paste. It also declares the selection
  positions our copy on select reads, to be checked. The program's own copy
  (OSC 52) and the shell's folder (OSC 7) need handlers for OSC sequences,
  which it does not offer.
- **The phone's view.** `src/phone/` is built on xterm.js: following, tapping,
  selecting, wrapping, scrolling, and emoji widths.
- **Saved history.** The history itself is the program's raw output, kept by
  the main process, and does not depend on the library. How it is drawn back,
  including not answering old questions, uses xterm.js's parser and would be
  rebuilt.
- **Widths and line height.** Our Unicode width addons and line height 1.2
  have no counterpart, nor do `minimumContrastRatio` and the scaling of
  glyphs into their cells.

## The repair

1. **The canvas, in our code.** Keep the WebGL canvas's CSS size equal to its
   device size divided by the scale, after xterm.js sets it: after every
   resize, scale change, and change between WebGL and elements. Tried only by
   hand in the running page. Selection, links, and the mouse, which use
   xterm.js's own sizes, were not checked against it.
2. **Two scales, outside our code.** Not tried:
   - Make the 100% monitor the Xwayland primary. It is then sharp, and the
     150% monitor shows an enlarged window instead.
   - A native Wayland window in Electrobun
     ([blackboardsh/electrobun#568](https://github.com/blackboardsh/electrobun/issues/568)).
     GTK 3, which WebKitGTK uses here, draws only at whole scales, so a 150%
     monitor would likely still show a shrunk window.

## Not tried

- The teammate's screen, or anything like a screen share or a projector. A
  call's video compression blurs small, dim text most.
- COSMIC itself resizing the window. To check: with monitors at two scales,
  put Timber beside a native Wayland terminal on each monitor.
- macOS and Windows. Whether their web views resample the canvas is not known.
- Panes past the twelfth, which draw with elements.
- The full test suite: no code changed.

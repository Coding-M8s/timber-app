# Decision: the window picks the panel a wheel scrolls

Status: accepted, 2026-12-14, for issue 889. Narrowed 2026-12-15 for issue
902: the engine scrolls wherever it would pick the same panel (see "Left to
the engine"). Widened 2026-12-21 for issue 1153: that holds in an open dialog
too. The change for 1153 is not yet checked in the desktop window on any
platform.

## The problem

Seen often in the installed app on Linux (Fedora, Wayland): with Settings
open, the mouse wheel scrolled only the sidebar's list of repositories,
dimmed behind the dialog, and neither of Settings' two scrolling areas. The
same was reported for the New worktree dialog and for sessions.

The constant failure was not reproduced in a test setup. One narrower case
was, in WebKitGTK 2.54 (the engine of the Linux window) on X11: a wheel
still turning over the sidebar when Settings opened went on scrolling the
sidebar behind the dialog, from 208 pixels to its end, while the page saw
those same wheel events aimed at the dialog. The engine had tied the wheel
to the panel it was scrolling (latching), and the app had no say: it had no
wheel listener at all. With touchpad or high resolution wheel events, or a
different window or display server, the engine may hold on for longer. That
is a guess, not a finding: the cause in the installed app is not known yet.

In headless Chrome, a wheel over the dimmed window around Settings scrolled
nothing, while the issue asks for the area of Settings in focus.

## The decision

One `wheel` listener on the window (`routeWheels` in
`src/mainview/wheel-routing.ts`, installed by `App`), not passive, picks the
panel for every wheel event. Unless the engine would scroll that same panel
(see "Left to the engine"), it cancels the engine's own scrolling and scrolls
the panel with `scrollBy`:

1. The panel under the pointer scrolls, if it can: the nearest element,
   from the one under the pointer outward, whose `overflow` in that
   direction is `auto` or `scroll` and that has more than one pixel more
   than it shows (at a zoom that is not whole, a box that fits can measure a
   pixel over).
2. If nothing under the pointer can scroll, the panel in focus scrolls, found
   the same way from the element with the keyboard. A terminal in focus is
   the exception: it scrolls only under the pointer, since xterm scrolls it,
   not the window.
3. While a modal dialog is open, only a panel in it can scroll. An element
   outside the dialog is never picked, whatever the engine names as the
   target. The dimmed window is the dialog's own backdrop, so the event names
   the dialog; the pointer's place outside the dialog's box tells them
   apart, and the focus decides. When the focus is on nothing that scrolls,
   the dialog's first panel that scrolls takes the wheel, so the dimmed
   window always scrolls the dialog.
4. A panel at its end keeps the wheel: the nearest panel that can scroll
   takes it even when it cannot move, so the wheel never passes on.

Each direction is picked on its own, so an up and down wheel over a code
block that scrolls sideways scrolls the panel around it. Shift turns an up
and down wheel sideways, a wheel that counts in lines moves 40 pixels a
line, as Chromium does, and one that counts in pages moves the panel's
height. Less than a pixel that moved nothing, as a slow touchpad stroke can
ask for in an engine that keeps whole pixels, is added to the next event.

A turn of the wheel keeps the panels it started on until it pauses for 200
milliseconds, the pointer moves elsewhere (not a move the engine reports
where the pointer stands, as content scrolls under it), or a dialog opens or
closes, so content
moving under a pointer that stands still does not hand the wheel to a list
inside it. That is what the engine's own latching is for; here, a dialog
opening always ends it.

Left to the engine:

- An event the engine scrolls as the window would (`engineScrolls`, issues
  902, 948, and 1153): it is not aimed at the dimmed window around a dialog
  or outside the open dialog, at least one direction moves a panel under the
  pointer, and in each direction the wheel asks for, either neither the
  window nor the engine has a scrolling panel (as with small sideways drift
  from a touchpad or Magic Mouse over a vertical-only panel) or the panel the
  window picks is the nearest one under the pointer that can scroll, with
  more to show that way. Scrolling every panel with
  `scrollBy` broke the sidebar and Review tab in the Linux window:
  WebKitGTK drew the list at its old place while the pointer acted on the
  new one, so hover, tooltips and clicks landed offset from where elements
  were drawn. With the router off in a test build, the rows lined up again.
  The engine's own scrolling keeps what is drawn and what the pointer hits
  in step. The window still scrolls for the dimmed window around a dialog,
  over something that cannot scroll (the panel in focus), for a turn another
  panel holds, and over a number field with the keyboard, whose number the
  engine would change. At a panel's end, it cancels the event so the wheel
  does not pass on, without calling `scrollBy` on an axis that cannot move.
- An event a part already cancelled. A terminal (xterm) scrolls its
  scrollback itself, or gives the wheel to the program that reads the
  mouse, and cancels the event when it did. One it left alone, at the end
  of the scrollback, stops at the terminal and moves nothing else.
- An event with Ctrl held: a pinch or a zoom.
- An event the engine says cannot be cancelled. It scrolls it itself; the
  app does not scroll on top of it. In a turn the window handles,
  cancelling every event from the first one keeps the engines sending each
  one as cancelable; a turn left to the engine need not stay so (see the
  costs below). If the desktop window still sends some that cannot be, a
  dialog does not stop them: that is the first thing to look at if the
  sidebar still moves behind one.

One wheel over a dialog is not left to the engine: one that was already
turning when the dialog opened (`crossedDialog`). The engine may still tie it
to a panel behind the dialog, as issue 889 found. The window keeps it until
it pauses for 600 milliseconds, longer than a turn, or the pointer moves. 889
saw the tie 450 milliseconds after a dialog opened and not after 600. A
touchpad that stops for longer and then goes on might still be tied; that is
not tried.

A new part that scrolls by itself without a scrolling element, as a
terminal does, must cancel the wheel events it uses, or the window scrolls
the panel around it as well.

## What it costs

- Every wheel event waits for the page's main thread, so a busy page (a
  terminal printing fast) scrolls a little later.
- Where the window scrolls (the dimmed window around a dialog, the panel in
  focus, a held turn, a wheel a dialog opened under, a number field with the
  keyboard), no smooth animation of a mouse wheel's steps, and no rubber band
  at a panel's end on macOS: the panel moves at once by the wheel's pixels.
  In WebKitGTK such a panel may also be drawn away from where the pointer
  acts, as in issue 902.
- A turn the engine started is the engine's: if it stops sending a turn's
  events as cancelable, a dialog that opens during that turn cannot stop the
  panel behind it. Headless Chrome kept them cancelable.

## What was not chosen

- **`overscroll-behavior: contain` on each panel.** It stops a wheel from
  passing on at a panel's end, but not the engine's latching, and each new
  panel must remember it.
- **Stepping in only while a dialog is open.** Latching would still decide
  for the sidebar and sessions, which the issue also reports.
- **The window scrolling everything in a dialog**, as it did until issue
  1153. Settings > Agents was reported to take clicks below where its toggles
  were drawn after scrolling. That was not reproduced; the cause suspected is
  the one of issues 902 and 948, `scrollBy` in WebKitGTK.
- **CSS only, such as making the sidebar's list stop scrolling while a
  dialog is open.** The engine cannot scroll a box that does not scroll, but
  it covers only the panels behind a dialog, and not the dialog's own areas
  or the dimmed window.

## How it is checked

`tests/wheel-routing.test.ts` checks the choice without a window.
`tests/wheel-routing-browser.test.ts` turns a real wheel in headless Chrome
over each area of Settings, the dimmed window around it, the New worktree
dialog, a session with scrollback, and the sidebar while a session has the
keyboard, with the sidebar scrolled just before and not, and checks that
only the right element moved and the window stayed still. It also checks
that the engine is left the wheel over a dialog's panels, and not over the
dimmed window or a number field with the keyboard. Without the router only
the Settings tests failed there when it came: Chrome did not show the
latching.
The same file runs in WebKitGTK's MiniBrowser through WebKitWebDriver too
([decision 0003](decisions/0003-webkit-browser-tests.md)), and passes. With
the router off, the same Settings tests failed there and no others: WebKit
under Xvfb, with WebDriver's wheel events, did not show the latching either.

Still to do by hand, in the desktop window: the cases of the issue's table
on Linux under Wayland and X11, with a mouse and a touchpad, and on macOS
and Windows where one is at hand. If Electrobun gives the page a wrong
pointer position, dialogs still scroll right (a target outside the dialog
falls back to the focus), but a session or the sidebar may not.

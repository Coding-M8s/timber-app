# Decision: the window never scrolls, only panels do

Status: accepted, 2026-12-07. Built with the fix for the Review tab, which
scrolled the whole app out of sight.

## The problem

Each panel that scrolls on its own, such as the Review tab, the issue
details panel, the Changes list, or a dialog's body, is a box with
`overflow-y: auto` inside a window laid out to fit exactly. The page itself
is never meant to be taller than the window.

It became taller again and again, each time a new scrolling panel came in:

1. A panel holds a box with `position: absolute`. The usual one is a
   `.visually-hidden` label for screen readers; another is a hidden
   `<input>` behind a drawn choice, as `.report-choice` has. In the Review
   tab both kinds were found placed against `<body>`.
2. An absolute box is placed against its nearest positioned ancestor. When
   the scrolling panel is not positioned, that ancestor is `<body>`, outside
   the panel, so the panel's scrolling does not hold the box in: the box
   sits where the panel's content would put it, far below the window when
   the content is long.
3. The page grows to fit that box, so the window can scroll. In the Review
   tab at 480 pixels tall, the page was 1575 pixels.
4. A wheel turned past the end of the panel then carries on into the window
   (scroll chaining), and the title bar, sidebar, and tabs scroll away.
   Focus moving to such a box, or `scrollIntoView`, can do the same with no
   wheel at all.

It was fixed once for the issue details panel by making that panel
positioned (commit d6de6e75). That fixed one panel, and the next panel
brought it back.

## The decision

The window never scrolls. Only panels inside it scroll. Two rules make that
so, one for the whole app and one for each panel.

**For the whole app**, in `src/mainview/styles.css`:

```css
html {
	overflow: hidden;
}

#root {
	position: relative;
	overflow: clip;
}
```

- `#root` is the positioned box of last resort, so an absolute box that
  escapes its panel is placed against it and clipped by it, and never makes
  the page taller than the window.
- `clip`, not `hidden`: an element with `overflow: hidden` can still be
  scrolled by a focus or by `scrollIntoView`, which would scroll the app out
  of sight in the same way. `clip` cannot be scrolled at all.
- `html { overflow: hidden }` keeps the page from taking a wheel for
  anything outside `#root`, such as a menu portaled to `<body>`.

This holds for every panel, including ones not written yet, with nothing to
remember.

**For each panel that scrolls**, make it the positioned box of what it
holds, with `position: relative` beside its `overflow`, as `.report-tab` and
`.issue-details` have. The app-wide rule keeps the window still without
this, but without it a hidden label or input is placed against `#root`, not
the panel: it does not move when the panel scrolls, and a focus on it
scrolls to the wrong place. Leave it out only where an absolute child must
be drawn outside the panel, such as a menu that should not be cut off by
the panel's edge, and say so in a comment.

Which panel a wheel scrolls is a decision of its own:
[docs/decision-wheel-routing.md](decision-wheel-routing.md).

## What was not chosen

- **`overscroll-behavior: contain` on each panel.** It stops a wheel from
  chaining, but the page is still taller than the window, so focus and
  `scrollIntoView` still scroll it, and each new panel must remember it.
- **Only `position: relative` on each panel**, as for the issue details
  panel. It is right for each panel, and stays the advice above, but it
  depends on every future panel remembering it, which is how this came back.
- **`overflow: hidden` on `#root` or `body`.** Still scrollable by focus
  and `scrollIntoView`, as above.
- **Making every scrolling panel positioned at once.** Roughly 40 rules in
  the desktop's stylesheets scroll without one; they have not been audited one by one,
  and making one positioned changes where its absolute children are drawn,
  which matters for anything meant to show past the panel's edge. Each is
  checked when it is next changed instead.

## How it is checked

`tests/review-tab-browser.test.ts` lays the app out at 1270 by 480 with the
Review tab open, checks the page is exactly as tall as the window while the
report is taller than its tab, turns a real mouse wheel well past the
report's end, and checks the window did not scroll, nor after
`scrollTo(0, 1e6)`, nor after a focus on the report's last hidden input
(which scrolls the report instead). With the app-wide rule alone it passes; without it, the
page is taller than the window and it fails.
`tests/issue-details-browser.test.ts` checks the same for the issue details
panel.

A new panel that scrolls should get a test like these in its own browser
test.

The tests run in headless Chrome, and those of the Review tab, the issue
details panel, and the other panels in `WEBKIT_TESTS`
(`tests/support/webkit-tests.ts`) run in WebKitGTK's MiniBrowser too
([decision 0003](decisions/0003-webkit-browser-tests.md)). The desktop
window is WebKitGTK on Linux, WKWebView on macOS, and WebView2 on Windows.
Current versions of all three support `overflow: clip`, but the fix has not
yet been checked in the desktop window on any platform.

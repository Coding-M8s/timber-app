# Pane Copy, Paste, and tab drag in the desktop app (issue 845)

Run on 2026-12-20 on Linux x64 (Pop!_OS, kernel 7.2) with Bun 1.4.5,
Git 2.43.0, WebKitGTK 2.52.6, Timber 0.5.0, and xvfb-run. Nothing was
broken, so no code of the interface changed.

The issue asks for the results in docs/verification.md. That file is closed
since issue 971 (see [README.md](README.md)), so they are here, and its line
under issue 131 points here.

## The installed app

A copy of the installed stable app (0.1.0-beta.1) was started in a sandbox on
a virtual display, with a script that is not committed. It moved the
display's mouse, and another program filled and read the clipboard:

- With nothing selected, the pane menu showed Copy off, with "Nothing is
  selected." under it.
- Paste typed a clipboard of five lines into the left pane's shell. The
  shell ran them, and the file they wrote held both of its lines, with the
  indent of the second.
- After a drag over several lines in the terminal, Copy was on and put those
  lines on the clipboard.
- An asleep tab dragged from the left pane to the middle of the right one
  moved there and stayed asleep: the saved `sessions.json` had it in the
  right pane, still `"asleep":true`.

## The new desktop test

`tests/desktop-panes.test.ts` checks the same in a development build, in
`bun run test:desktop` and CI's `desktop` job. It also checks that choosing
Copy while it is off leaves the clipboard as it was, that a paste reaches
only the pane it was asked in, byte for byte with blank and indented lines,
and that a tab drags from its icon and from its name.

## Commands

- `bun run test:desktop` before the change: 2 pass, 0 fail. "Desktop tests:
  build 6.0 s, tests 10.5 s."
- `bun run test:desktop` with the change: 2 pass, 0 fail in
  tests/desktop-restart.test.ts; 3 pass, 0 fail in
  tests/desktop-panes.test.ts. "Desktop tests: build 3.1 s, tests 22.9 s."
- tests/desktop-panes.test.ts twice more at the same time, before the last
  edits to it after the review: 3 pass, 0 fail each.
- `bun run test tests/test-control.test.ts tests/desktop-app-support.test.ts
  tests/release-workflow.test.ts`: 40 pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit 0.

## Not tried

- macOS and Windows.
- A display with a window manager, or the app on the person's own desktop.
  On a Wayland desktop (COSMIC) the installed app was seen to run as an X11
  window through Xwayland; the clipboard between it and Wayland programs was
  not tried.
- The full suite (CI runs it).

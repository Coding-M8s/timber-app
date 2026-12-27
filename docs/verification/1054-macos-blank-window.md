# Blank window after WebKit ends its graphics process (issue 1054)

Run on macOS 26.6.2 arm64 with Bun 1.4.4 and Git 2.56.0.

## What was seen

The built app was opened, then its WebKit graphics process was ended with
`kill -9`. One such end starts a new graphics process and the window keeps
drawing. A third end within 30 seconds makes WebKit end the page as well.
The log says:

```
GPU Process has crashed more than 2 times in the last 30 seconds, terminating all WebProcesses
WebPageProxy::processDidTerminate: ... reason=GPUProcessCrashedTooManyTimes
```

The app's main process stays up. Before this change the window stayed blank.
Electrobun 2.0.8's macOS wrapper has the selector
`webViewWebContentProcessDidTerminate:` in its binary, and no class in that
wrapper implements it, so nothing loads the page again.

Stopping the graphics process with `kill -STOP` for about a minute did not
make WebKit call it unresponsive. The last frame stayed on the window.

A single end of the web content process brought a new one up, and the window
drew again, without a reload from the app.

## Commands

- `bun run test tests/window-recovery.test.ts`: 4 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, 5 changed
  files vs `origin/main` (`a4d45850..HEAD`), no issues.
- `bun run build`: `build/stable-macos-arm64/Timber.app`.

The same test, typecheck, and quick Fallow commands were run again after the
commit, with the same results.

## On this Mac

The built app was opened with a scratch home and a sample repository. A
terminal was opened in that repository, and `echo session-still-here` was
typed. The shell was pid 71476.

The graphics process was ended three times within a few seconds. The window
went blank. The main process and the shell stayed up. About 12 seconds later
the log showed `loadURLInWebView`, a new web content process and a new
graphics process started, and the window drew the same terminal again, with
`session-still-here` still on its screen. The shell was still pid 71476.

Not tried: the original Intel Mac and macOS 15.8.3 from the issue, a
graphics process that WebKit itself finds unresponsive, Linux, Windows, and
the full suite.

The cause could not be written on issue 1054 from this environment: GitHub
refused the comment. A check of whether an Electrobun report could be filed
opened https://github.com/blackboardsh/electrobun/issues/688 with the title
"test". Editing and closing that issue were refused, so it is still open and
should be closed or rewritten by hand.

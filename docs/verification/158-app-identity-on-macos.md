# App identity on macOS (issue 158)

Run on 2026-12-19 on macOS 15.8.3 (24H241), Intel x64, with Bun 1.4.4,
Electrobun 2.0.6, and the bundled Timber 0.5.0, at commit `d8b5be6c`. Geist
was not installed: `system_profiler SPFontsDataType` listed no Geist font.

The bundle was checked in a build made in this issue's worktree. The window
was checked in screenshots of the app already running from the main checkout,
a stable build with that checkout at the same commit. The new build itself was
not opened.

- `bun install --frozen-lockfile`, then `bun run build`: exit 0 in 79 s. It
  made `Timber.app`, `macos-x64-Timber.dmg`, and the update files.
- Icon: the bundle holds `AppIcon.icns`, and `iconutil -c iconset` read all
  ten sizes back from it. The Timber logo was seen in the Dock and in the app
  switcher. For Finder, `NSWorkspace.icon(forFile:)` returned the Timber logo
  for the new build; a Finder window was not looked at.
- Name: the window title, the menu bar, and the app switcher read "Timber".
  `CFBundleName` is `Timber` and `CFBundleIdentifier` is
  `com.codingm8s.timber-app`.
- Fonts: interface text in a screenshot had the letter shapes and the width
  of the same text drawn from the bundled Geist file, and not the width of
  the system font. The worktree path looked like Geist Mono. Both were judged
  from screenshots, not read from the web view.
- Settings, About: "Timber app 0.1.0-beta.1" and "Timber 0.5.0", bundled with
  the app.
- Licenses: the packed app, unpacked from the bundle's `.tar.zst`, holds
  `Contents/Resources/app/licenses` with 10 files, the Geist license among
  them.

Problems seen:

- The icon fills its whole canvas, so it is about 23% wider than the icons
  beside it in the Dock and the app switcher (254 pixels against 206 for
  Notes, both drawn at 256). Issue 1055.
- Opened from the Dock, the app had the PATH `/usr/bin:/bin:/usr/sbin:/sbin`,
  so it did not find `claude` in `~/.local/bin` and Claude Code did not start.
  Issue 1053.
- The window went black once, during the build above. The system log shows
  WebKit ending the app's graphics process as unresponsive at 21:09:30, and
  its replacement at 21:09:33, with no third one started. A restart of the app
  brought the window back. That the build's load caused it is likely, not
  shown. Issue 1054.
- The menu bar shows only the app's name, with no Edit, Window, or other menu.
  Issue 1056.
- About's update check answered HTTP 404: the only release is a draft,
  which the updater does not see.

Not tried: opening the new build, installing from the disk image, a signed or
notarized build, Apple silicon, other macOS versions, and the test suite (only
documentation changed).

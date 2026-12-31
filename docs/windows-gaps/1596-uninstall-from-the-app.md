# Uninstalling from inside the app on Windows (issue 1596)

- **Try:** on an installed build, Settings, About, Uninstall, "Uninstall and
  quit". The app should close within a few seconds, and
  `%LOCALAPPDATA%\com.codingm8s.timber-app\<channel>`, both shortcuts, and
  the Installed apps entry should be gone about 35 seconds later, while
  `%APPDATA%\timber-app` stays. Then the same from Settings, Apps, Installed
  apps, with both "App" and "App and Data".
- **Start at:** `createUninstaller` and `runUninstaller` in
  `src/bun/uninstall.ts`, and "Removing it" in
  [Installing on Windows](../install-windows.md#removing-it).
- **Tests that skip Windows:** the stand-in uninstaller cases of
  `tests/uninstall.test.ts`, which need a POSIX shell. The Windows cases
  there run everywhere but never run a real uninstaller.

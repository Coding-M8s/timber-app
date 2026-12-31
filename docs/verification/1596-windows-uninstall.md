# Uninstalling from inside the app on Windows (issue 1596)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5 (the installed app's
own Bun is 1.4.4), Git 2.50.1.windows.1, and Timber 0.5.10.

## What Electrobun's Windows uninstaller does

Read in Electrobun 2.0.8's source (`package/src/extractor/main.zig`,
`uninstallWindows`, and its guide `docs/.../guides/uninstalling.mdx`), and
in the record and registry of the installed stable build (read only):

- `.electrobun-uninstall.json` holds `identifier`, `channel`,
  `install_root_name`, `desktop_shortcut`, and `start_menu_shortcut`; no
  `xdg_*` fields.
- The Installed apps key
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\com.codingm8s.timber-app.stable`
  has `UninstallString` `"...\stable\uninstall.exe" --uninstall` and
  `QuietUninstallString` `... --uninstall --quiet`.
- `uninstall.exe --quiet --delete-data` is accepted, as on Linux. After its
  checks it force-stops every process whose program is under `<root>\app\`,
  then deletes `app`, `self-extraction`, the shortcuts, and the registry
  entry, and leaves a copy of itself in `%TEMP%` to delete the uninstaller
  and, with `--delete-data`, the whole `<root>`.

## Whether a child outlives the app

A scratch script run with the installed `app\bin\bun.exe` (1.4.4) started
`ping.exe -n 15 127.0.0.1` with `Bun.spawn`, then the script's process was
stopped with `Stop-Process -Force`:

- not detached: the child was gone 2 seconds later.
- `detached: true`, output ignored: the child still ran.
- `detached: true`, output piped: the child still ran.

So the app starts the uninstaller detached on Windows.

## Tests

- `bun run test tests/uninstall.test.ts tests/uninstall-panel.test.tsx`:
  43 pass, 14 skip (the stand-in shell uninstaller cases), 0 fail. The new
  Windows cases ran: the plan with `uninstall.exe` and both shortcuts and
  `canForgetSettings: false`, the detached start, the refused forget, a
  failure before the stop, and `runUninstaller` with a real child, detached
  and not.
- `bun run test tests/app-identity.test.tsx tests/store.test.ts tests/uninstall-panel.test.tsx tests/uninstall.test.ts tests/settings-about-browser.test.ts tests/settings-buttons-browser.test.ts tests/engine-drift.test.ts`:
  296 pass, 42 skip, 0 fail. The browser tests skip here.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, nothing worse
  than the base.

## Acceptance criteria

- **Shows what will be removed and the command, then removes it:** covered
  by the tests above. Still to be run by the person on an installed (canary)
  build; see `docs/windows-gaps/1596-uninstall-from-the-app.md`.
- **Forgetting settings is optional:** on Linux only. On Windows the box is
  not offered, by the person's choice: the uninstaller stops the app before
  it could delete them, and deleting them first would lose them when the
  uninstaller then fails. A reinstall keeps them;
  [Installing on Windows](../install-windows.md#removing-it) says what to
  delete by hand.
- **Uninstalling through Windows Settings:** still to be run by the person,
  with both "App" and "App and Data".

## After rebasing on origin/main 0ce55db1

- `bun run test tests/uninstall.test.ts tests/uninstall-panel.test.tsx tests/store.test.ts tests/app-identity.test.tsx tests/engine-drift.test.ts`:
  296 pass, 14 skip, 0 fail.
- `bun run typecheck`: no errors.

## Not tried

macOS, Linux (CI runs the stand-in uninstaller cases), the full suite, and
any real uninstall.

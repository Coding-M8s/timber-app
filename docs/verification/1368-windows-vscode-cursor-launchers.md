# Windows: VS Code and Cursor start from their launchers (issue 1368)

Run on Windows 11 Home x64 (10.0.26300) with Bun 1.4.5, Git 2.50.1.windows.1,
VS Code 1.151.1 (user install), and Cursor 3.36.4 (user install). The POSIX
tests also ran in WSL Ubuntu with Bun 1.4.2.

The installs as found: `code` on the PATH is
`C:\Users\<user>\AppData\Local\Programs\Microsoft VS Code\bin\code.cmd`,
which runs `"%~dp0..\Code.exe" "%~dp0..\<hash>\resources\app\out\cli.js" %*`
with ELECTRON_RUN_AS_NODE=1 and VSCODE_DEV cleared. `cursor` is
`...\Programs\cursor\resources\app\bin\cursor.cmd`, which runs
`"%~dp0..\..\..\Cursor.exe" "%~dp0..\out\cli.js" %*` the same way, and
`Cursor.exe` is at `...\Programs\cursor\Cursor.exe`.

## Tests

- `bun run test tests/settings-editor-browser.test.ts tests/settings-editor-links-browser.test.ts tests/open-in-editor.test.tsx tests/windows-editor-launcher.test.ts tests/editor-launch.test.ts tests/windows-path-spelling.test.ts tests/editor.test.ts`
  on Windows: 70 pass, 42 skip, 0 fail. The skips are the POSIX stand-in
  editor tests of `tests/editor-launch.test.ts` and the browser tests, which
  do not run on this machine. The Windows-only tests of
  `tests/windows-editor-launcher.test.ts` ran: stand-in installs laid out as
  above, with a copy of whoami.exe as `Code.exe` and `Cursor.exe`, start the
  executable (it exits with 1 when given a folder, which the answer reports),
  the answer's command names it, the `.cmd` launchers never run, and a
  `code.cmd` outside that layout and an `edit.bat` are refused with the old
  message.
- In WSL Ubuntu, `bun test tests/editor-launch.test.ts tests/windows-editor-launcher.test.ts tests/open-in-editor.test.tsx`:
  68 pass, 5 skip (the Windows-only ones), 0 fail. These include the stand-in
  `Code.exe` and `Cursor.exe` shell scripts that record their folder,
  arguments, ELECTRON_RUN_AS_NODE, and VSCODE_DEV: the arguments are the
  setting's (`--new-window` and the worktree), both variables are unset
  though the app's environment set them, and a launcher with no editor beside
  it is refused.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 9 changed files.

## By hand, against the real installs

A script (kept outside the repository) called `createEditorLauncher` from
`src/bun/editor.ts` with the real environment plus `ELECTRON_RUN_AS_NODE=1`,
a throwaway folder `...\throwaway repo-worktrees\feat login` with a file
`hello 1368.txt`, and the editor command as given. Neither VS Code nor Cursor
was running before.

- `code`: answered `{"outcome":"opened","command":"'C:\\...\\Microsoft VS Code\\Code.exe' 'C:\\...\\throwaway repo-worktrees\\feat login'"}`.
  A VS Code window "Welcome - feat login - Visual Studio Code" opened.
- `code --new-window` with the file, VS Code now running: opened, the command
  shown with `--new-window` before the file's path. A second window came,
  titled "What's New in Project Manager - Visual Studio Code" (an
  extension's page), so the file was not seen in it.
- `code` with the file `hello 1368.txt`: opened, and the first window's title
  became "hello 1368.txt - feat login - Visual Studio Code".
- `cursor`, with Cursor not running, on a folder never opened before
  (`...\fresh cursor repo-worktrees\only launcher`): answered
  `{"outcome":"opened","command":"'C:\\...\\cursor\\Cursor.exe' 'C:\\...\\fresh cursor repo-worktrees\\only launcher'"}`.
  `Get-CimInstance Win32_Process` showed the main Cursor process as
  `C:\Users\<user>\AppData\Local\Programs\cursor\Cursor.exe "<folder>"`,
  and Cursor 3.36.4 showed its agents window. No `workspaceStorage` entry
  named the folder within 15 seconds.
- Control, after closing that window: Cursor's own `cursor.cmd` run by hand
  on another fresh folder (`...\fresh control repo-worktrees\only cmd`). Its
  `cli.js` started the main Cursor process with exactly the same command line,
  `Cursor.exe "<folder>"`, Cursor showed the same agents window, and again no
  `workspaceStorage` entry named the folder within 15 seconds. So the app
  starts Cursor as Cursor's own launcher does; what Cursor 3.36.4 then shows
  for a folder is its own.

The windows were closed afterwards by their process ids.

## Not tried

- An installed or dev build of the app: the launcher was called directly, and
  the Settings preview on Windows is checked by `tests/open-in-editor.test.tsx`
  (the window tells Windows by `navigator.platform`, as Show in Explorer does),
  not seen in a built window.
- VS Code system installs (`C:\Program Files\Microsoft VS Code`), VS Code
  Insiders (`code-insiders.cmd`, still refused), Scoop or other layouts.
- macOS and Linux behavior is unchanged and was only run in WSL's tests.
- The full suite.
- Whether the window draws the Windows preview: `EditorSection` passes
  `isWindows()` (from `navigator.platform`) to the view; that wiring was not
  seen, only the view and model given `windows`.
- The tooltip of Open in editor still shows the command as set (`code '<path>'`),
  as it does for `zeditor`; the answer after the press, and the toast or
  failure, show the `Code.exe` or `Cursor.exe` command that ran.

## After rebasing onto origin/main (a9c2e24a)

- The same `bun run test ...` seven files on Windows: 70 pass, 42 skip, 0 fail.
- WSL Ubuntu, the same three files: 68 pass, 5 skip, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no issues in 11 changed files.

# macOS menu bar (issue 1056)

Run on macOS 26.6.2 arm64 with Bun 1.4.4 and Git 2.56.0.

## What the shortcuts did before the menu

The previous stable build, `build/stable-macos-arm64/Timber.app`, was opened
with `HOME` set to `/tmp/timber-1056-home` and the repository
`/private/tmp/timber-1056-repo`. The menu bar showed the Apple menu and
"Timber" only.

In the Filter worktrees field, "hello" was typed.

- Cmd+A did nothing. Typing Z after it left "helloZ".
- Cmd+C left the clipboard as "before-copy".
- Cmd+V left the field empty.

In a terminal, the same keys already worked, because the terminal handles
them.

- Cmd+V pasted "from-clipboard".
- Cmd+A selected the terminal contents.
- Cmd+C copied the prompt line, including the pasted text.

Cmd+Q, Cmd+W, and Cmd+M did nothing. Cmd+Q while that terminal was running
showed no quit question, and the window stayed open.

## Commands

- `bun run test tests/app-menu.test.ts`: 2 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 6 changed files.
- `bun run build`: `build/stable-macos-arm64/Timber.app`.

## After the menu

The rebuilt app was opened with the same scratch home. The menu bar showed
the Apple menu, Timber, Edit, and Window.

Accessibility listed these items. macOS added the ones in parentheses.

- Timber: About Timber, Hide (Cmd+H), Hide Others (Cmd+Alt+H), Show All,
  Quit Timber (Cmd+Q). (Quit and Keep Windows, Cmd+Q.)
- Edit: Undo (Cmd+Z), Redo (Cmd+Shift+Z), Cut (Cmd+X), Copy (Cmd+C),
  Paste (Cmd+V), Select All (Cmd+A). (AutoFill, Start Dictation, Emoji and
  Symbols.)
- Window: Minimize (Cmd+M), Zoom, Close (Cmd+W). (Close All.)

In the Filter worktrees field, with "hello" typed:

- Cmd+A, then Z, replaced the text with "Z".
- Cmd+C copied "hello".
- Cmd+V pasted "paste-me".

In the terminal:

- Cmd+V pasted "menu-paste".
- Cmd+A selected the terminal contents.
- Cmd+C copied the prompt line.

Cmd+Shift+P opened the command palette. Cmd+M minimized the window
(`AXMinimized` was true).

While the terminal was still running, each of these showed the same
"Quit Timber?" question, with Keep running and Quit, and the app stayed up
after Keep running:

- Cmd+Q
- Cmd+W
- Quit Timber, chosen from the Timber menu
- the window's close button

The first CI run failed `typecheck:desktop`: a menu item whose `type` could
be `"divider"` was not assignable to Electrobun's menu item type. The item
type is now a union, a divider or a normal item. After that:

- `bun run typecheck:desktop`: no errors.
- `bun run typecheck`: no errors.
- `bun run test tests/app-menu.test.ts`: 2 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 6 changed files.

The same CI run failed `test (6/8)`: the phone terminal screen differed from
its kept image by 9 pixels. The same check passed on `main` at `e4015e96`.
This change does not touch the phone page. The screen was not updated.

Not tried: macOS 15.8.3, Linux, Windows, and the full suite. The unit test
checks that the menu is set on macOS and not on Linux or Windows. Those
platforms were not run.

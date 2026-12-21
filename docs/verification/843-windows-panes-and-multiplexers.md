# Panes, Zellij, and psmux on Windows (issue 843)

Run on 2026-12-20 on Windows 11 Home (10.0.26300) x64 at commit `1258f7ac`,
with Electrobun 2.0.8, WebView2 159, node-pty 1.1.0, the bundled Bun 1.4.4
(scripts on Bun 1.4.5), Git 2.50.1, Zellij 0.46.1, and psmux 3.4.0. Panes work, and both multiplexers start and reattach. One bug
was found, not in Windows' own part: issue 1115.

The issue asks for the results in docs/verification.md. That file is closed
since issue 971 (see [README.md](README.md)), so they are here, and its line
under issue 131 points here.

The app's Windows terminals were verified first, in the installed app: issues
140 and 149 in [the old record](../verification.md).

## How it was run

The app was a development build (`electrobun build --env=dev`), copied and
given another identifier, with a profile folder of its own and one repository,
`alpha`, so it shared no settings with an installed Timber. Scripts that are
not committed drove its window through WebView2's debugging port. The shell
was Windows PowerShell 5.1 on node-pty's ConPTY. After each step the shell
itself wrote its process id and window size to a file, so the size is the one
the program sees.

Zellij and psmux were the x64 `.zip` files of their GitHub releases, checked
against the SHA-256 GitHub lists, on the test app's PATH only.

## Panes

| Tried | Seen |
| --- | --- |
| Split right, then below | Three panes, each with its own shell: 131x25 became 63x25, then 63x11 |
| Divider dragged 150 px | The left shell went from 63 to 84 columns |
| Window to 1000x640 and back | 63x25, 43x16, 63x25 |
| Tab dragged to the middle of another pane | It joined that pane, and the pane it left closed |
| Tab dragged to the left edge of a pane | A new pane there, with the same shell |
| Pane expanded and restored | 63, 131, 63 columns |
| Pane closed while its shell ran `ping -t` | The pane closed; the shell, `ping`, and its `OpenConsole.exe` were gone |

No shell was restarted by a move, a swap, or a merge: the process ids stayed.

The drags were mouse events sent through the debugging port, not a real mouse.

## Pane keys

Each key was pressed twice: through the debugging port, and as real key
presses from Windows (`SendInput`), which pass through Windows and WebView2
first. These did what Settings, Shortcuts says:

- Ctrl+Shift+D, Alt+Shift+D, Ctrl+Shift+W, Ctrl+Shift+Enter
- Alt+Shift+Arrow in all four directions, Ctrl+Alt+Shift+Left
- Alt+Shift+=, Alt+Shift+-, Alt+Shift+0
- Alt+1, Alt+2, Alt+9, Ctrl+Tab, Ctrl+Shift+[ and Ctrl+Shift+]
- Ctrl+Shift+PageUp and Ctrl+Shift+PageDown

Two of the real presses show less. For Ctrl+Shift+PageUp the tab was already
first, so nothing could move: the window got the key, and only the press
through the debugging port moved a tab. Alt+9 was pressed with two tabs, so
it chose the same tab as Alt+2.

One keyboard layout (US) was installed. Windows can switch layouts with
Alt+Shift when there are several, which was not tried.

## Zellij and psmux

Zellij was the preset, `zellij attach --create {session}`. psmux was added in
Settings, Multiplexers, as `psmux new-session -A -s {session}`, and saved.

| Tried | Zellij | psmux |
| --- | --- | --- |
| Started from the "+" menu | Yes, session `alpha-main` | Yes, session `alpha-main` |
| Chip closed, then started again | Same server and shell, and a variable set before was still there | The same |
| Timber quit, then started again, and the multiplexer started from "+" | Same server and shell processes, by their ids; nothing was typed in it | Same server, and the same shell answered |
| Split inside it | Alt+N, the new pane 31 of 63 columns | Ctrl+B %, the new pane 65 of 131 columns |
| Window to 1000x640 and back | 31x21, 21x10, 31x21 | 65x24, 45x14, 65x24 |

- The servers lived on in both quits that were tried. In the first, each
  server was a child process of the client that the quit ended.
- The tmux preset also works with psmux installed, since psmux comes with a
  `tmux.exe`. It attached to the same session as psmux.
- **Bug, issue 1115:** after a restart the shells' tabs come back, but the
  multiplexers' tabs do not, though the quit dialog says they do. The session
  keeps running, and "+" attaches to it.
- Zellij shows a setup window on its first run. The text a script typed there
  accepted it, and Zellij added a folder to the PATH in the registry of the
  person whose machine it was. That is Zellij's doing, not Timber's. The entry
  was removed.
- Zellij's welcome and release notes windows take the keys, and a new pane
  opened floating over them. For the split and resize rows they were off, with
  `show_startup_tips false` and `show_release_notes false` in Zellij's
  configuration.

## Commands

- `bun run test tests/terminals-windows.test.ts
  tests/pseudo-terminal.test.ts`: 22 pass, 0 fail, on a real ConPTY.
- `bun run test tests/tiling-layout.test.ts tests/tiling-keys.test.ts
  tests/multiplexers.test.tsx`: 55 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: exit 0.

## Not tried

- A real mouse, the pane menu's Copy and Paste, and dragging an asleep tab.
- Several keyboard layouts, or a layout other than US.
- Agents inside a multiplexer, and Zellij's combined status, on Windows.
- Large output, many panes, and Zellij's session resurrection.
- The stable, installed build, Windows on arm64, and macOS.
- The full suite (CI runs it).

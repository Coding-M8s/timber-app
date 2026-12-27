# Pane keys, drags, and menus on macOS (issue 844)

Run on 2026-12-26 and again on 2026-12-27 on macOS 26.6.2 (25G83) arm64,
with Bun 1.4.4, Git 2.56.0, Electrobun 2.0.8, and Timber 0.5.7. The pane
keys, drags, and menus work. Two bugs were found: issues 1379 and 1380.

The issue asks for the results in docs/verification.md. That file is closed
since issue 971 (see [README.md](README.md)), so they are here, and its line
under issue 131 points here.

## How it was run

The first run was a development build at `12908444`. The second run, on
2026-12-27, rebuilt `59c00996` with `bun run start` and tried the two bugs
again. Both runs used a home folder of their own and one repository, so the
app shared no settings with an installed Timber. Keys, clicks, and drags
were real presses on this Mac, not events sent only inside the page.

This Mac had one Space. Mission Control's Switch to Desktop shortcuts were
not set.

## Pane keys

Each Mac key in `src/mainview/tiling/keys.ts` was pressed:

| Key | Seen |
| --- | --- |
| Cmd+D | A new pane to the right |
| Cmd+Shift+D | A new pane below |
| Option+Shift+Arrow | Focus moved left, right, up, and down |
| Ctrl+Option+Shift+Arrow | The focused pane swapped with its neighbour |
| Option+Shift+= and Option+Shift+- | The focused pane grew and shrank |
| Option+Shift+0 | The splits went back to equal |
| Ctrl+Shift+Enter | The pane filled the area, and again restored it |
| Ctrl+Shift+PageUp and Ctrl+Shift+PageDown | The active tab moved left and right in its strip |
| Ctrl+1 through Ctrl+9 | Each digit showed that tab. Ctrl+9 showed the last tab |
| Ctrl+Shift+[ and Ctrl+Shift+] | Previous and next tab |
| Ctrl+Tab | The tab used before |
| Ctrl+Shift+W | The pane's tabs joined the neighbour, and the sessions stayed open |

## Drags and menus

- A tab dropped on the middle of another pane joined that pane.
- A tab dropped on a pane edge opened a new split.
- Dragging a divider changed the pane widths.
- The tab menu showed Split right, Split down, Close others, Close pane,
  Rename, and Pin tab, with Sleep and Insert chop above them.
- The pane menu showed Copy, Paste, Find, Split right, Split down, Equalize
  pane sizes, and Expand pane.

## Clashes with macOS

- **Option+Shift+Left and Option+Shift+Right** clash with selecting by word.
  Timber takes the chord even when there is no pane that way. Issue 1379.
- **Ctrl+1 through Ctrl+9** are Mission Control's Switch to Desktop
  shortcuts when those are turned on. On this Mac they were not set, so the
  digits reached Timber and switched tabs.
- Cmd+D, Cmd+Shift+D, Ctrl+Shift+W, Ctrl+Tab, Ctrl+Shift+Enter,
  Ctrl+Shift+PageUp, Ctrl+Shift+PageDown, Ctrl+Shift+[ , Ctrl+Shift+],
  Option+Shift+=, Option+Shift+-, Option+Shift+0, and
  Ctrl+Option+Shift+Arrow did the pane action, with no clash seen here.

## Bugs

- **Issue 1379.** In the left pane, `electme` was typed and Option+Shift+Left
  was pressed, then `z`. The word stayed unselected, and the line became
  `electmez`. Seen again on 2026-12-27 at `59c00996`.
- **Issue 1380.** Right-clicking empty space on a tab strip opened Reload
  and Inspect Element. Right-clicking a tab or the pane body opened Timber's
  menu. Seen again on 2026-12-27 at `59c00996`.

## Commands

On the record's own change, at `59c00996` plus this file:

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

## Not tried

- A Mac with more than one Space, or with Mission Control's desktop
  shortcuts turned on.
- Several keyboard layouts, or a layout other than the one on this Mac.
- The installed stable build, Linux, and Windows.
- The full suite (CI runs it).

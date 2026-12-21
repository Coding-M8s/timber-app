# Terminal keys

What copy, paste, and new line do in a terminal today (issue 900), written
down on 2026-12-21. The setting for Ctrl+C and Ctrl+V (issue 901) starts from
this.

The first three parts are read from Timber's code and xterm.js 6.0.0. On
Linux, the copy, paste, and new line keys in the first table were also tried
in the desktop app. Nothing here was tried on macOS or Windows. The table of
agents is from their own docs and source.

## Keys the terminal does not pass on

| Key | Linux and Windows | macOS |
|---|---|---|
| Ctrl+C | Goes to the program, with or without a selection. Copies nothing | The same |
| Ctrl+V | Goes to the program. Timber pastes nothing | The same |
| Ctrl+Shift+C | Copies the selection. With none, does nothing | Not a copy key |
| Ctrl+Shift+V | Pastes text | Not a paste key |
| Cmd+C | | Copies the selection. With none, does nothing |
| Cmd+V | | Pastes text |
| Shift+Insert | Not handled by Timber. On Linux the web view pastes text. Not tried on Windows | Not tried |
| Ctrl+Insert | Not handled by Timber. On Linux the web view copies the selection. Not tried on Windows | Not tried |
| Shift+Enter | Sends what Alt+Enter does (`ESC CR`), which agents read as a new line | The same |
| Ctrl+Enter | Sends a plain Enter | The same |
| Shift+Page Up, Shift+Page Down | Scroll the terminal | The same |

The app also keeps its own shortcuts, the pane keys, the zoom keys, and the
keys that switch sessions. Settings, Shortcuts lists them.

## Copy

- Text selected with the mouse is copied as the button is released, while
  Copy on select is on (Settings, Layout; on at first).
- A program that takes the mouse gets the drag instead, and copies by itself
  or not at all. On Linux and Windows, Shift+drag selects in Timber. On macOS
  there is no such key.
- A row that wrapped is joined to the next, and spaces at the ends of rows
  are dropped. Lines that an agent broke itself stay broken.
- Right-click opens the pane's menu, with Copy and Paste. A program that
  takes the mouse hears that click too.
- A copy that a program asks of the terminal (OSC 52) is dropped (issue 1125).

## Paste

- **Text.** Line breaks are sent as Enter, and marked as pasted when the
  program asked for that (bracketed paste).
- **An image or a file on the clipboard.** Timber's paste keys read text
  only, so nothing is pasted, and nothing says so. Ctrl+V reaches the agent,
  which may read the image itself: see the table.
- **Files dropped on a terminal.** Their paths are pasted, quoted for a shell,
  with a space between them and no Enter. WebKitGTK gives only one path when
  several files are dragged from a file manager.
- **From a phone.** Text is typed in the phone's own field. Photos and files
  are copied to the desktop, and their paths are sent to the agent, each as a
  paste of its own.

## Each agent's own keys

From each agent's docs, and where they say nothing from its public source,
which may be newer than what is installed. Not tried in Timber. "?" means
that neither says.

New line: Shift+Enter adds one in every agent here, by its docs. In Timber
they get `ESC CR` for it, the same as for Alt+Enter, which Cursor, Amp, and
Pi do not list, or list only after a setup command.

| Agent | Ctrl+C | Esc | Image from the clipboard | Selecting with the mouse |
|---|---|---|---|---|
| Claude Code | Interrupts. Idle: clears, then quits | Interrupts. Twice: clears, or goes back | Ctrl+V. Linux needs `wl-clipboard` or `xclip` | Full screen: takes the mouse, copies on release |
| Codex | Clears, interrupts, or quits when empty | Interrupts. Twice when empty: edits the last message | Ctrl+V | In full screen it may copy on release |
| Cursor CLI | ? | ? | Ctrl+V | ? |
| Antigravity CLI | Interrupts. Twice: quits | Stops. Twice: clears, or goes back | Ctrl+V or Alt+V. Linux needs `wl-paste` or `xclip` | Copies on release in full screen |
| Grok Build | Clears, else interrupts | Never interrupts. Twice: clears, or goes back | Ctrl+V on Linux, Cmd+V on macOS, Alt+V on Windows | Takes the mouse |
| OpenCode | Clears, else quits. Copies a selection first | Interrupts | Ctrl+V | Copies on release, on Windows by hand |
| GitHub Copilot CLI | Cancels or clears. Twice: quits | Cancels. Twice: interrupts | Ctrl+V or Alt+V. Linux needs `wl-clipboard` or `xclip` | Takes the mouse. Copies on release only on macOS |
| Qwen Code | Cancels and clears. Twice: quits | Cancels when empty. Twice: clears, or goes back | Ctrl+V, Alt+V on Windows. Linux needs `wl-paste` or `xclip` | Takes the mouse, copies on release |
| Amp | Twice: quits | Twice: interrupts | Ctrl+V, on macOS too | Takes the mouse, copies on release |
| Pi | Clears, then quits. Copies a selection | Interrupts | Ctrl+V, Alt+V on Windows | Full screen: takes the mouse, copies on release |

So Ctrl+C and Ctrl+V already mean something in every agent whose docs name
them: Ctrl+C stops or clears, and Ctrl+V pastes an image. On macOS, Cmd+V in
Timber pastes text only, so Grok Build's image key does not reach it there.

Long pasted text is folded into a short label by all of them except Amp,
whose docs say nothing. The text is still sent whole.

A file: `@` finds one by name in every agent here. Dropping one on the
terminal pastes its path, and most attach an image from that.

Sources, read on 2026-12-21:

- Claude Code: https://code.claude.com/docs/en/interactive-mode and
  https://code.claude.com/docs/en/fullscreen
- Codex: https://learn.chatgpt.com/docs/developer-commands.md?surface=cli and
  https://github.com/openai/codex/tree/main/codex-rs/tui/src
- Cursor CLI: https://cursor.com/docs/cli/using as archived on 2026-09-30.
  Its page now leads to Grok Build's docs.
- Antigravity CLI: https://antigravity.google/docs/cli/reference
- Grok Build: https://docs.grok.com/build/keyboard-shortcuts
- OpenCode: https://opencode.ai/docs/keybinds and
  https://opencode.ai/docs/tui
- GitHub Copilot CLI:
  https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference
- Qwen Code:
  https://github.com/QwenLM/qwen-code/blob/main/docs/users/reference/keyboard-shortcuts.md
- Amp: https://ampcode.com/docs/cli/keybindings
- Pi:
  https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/keybindings.md

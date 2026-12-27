# Terminal keys

What copy, paste, and new line do in a terminal today (issue 900), written
down on 2026-12-21. The setting for Ctrl+C and Ctrl+V (issue 901) started from
this, and "Ctrl+C and Ctrl+V as copy and paste" says what it changes. It is off
at first, and everything else here is with it off.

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

## Ctrl+C and Ctrl+V as copy and paste

Settings, Terminal has "Copy and paste with Ctrl+C and Ctrl+V", on at first
(issue 1223), for Linux and Windows. Turned on or off, it works at the next key press, in
terminals already open too. macOS keeps Cmd+C and Cmd+V, and shows the setting
disabled.

| Key, with the setting on | What it does |
|---|---|
| Ctrl+C, text selected in the terminal | Copies it, and unselects it when the key is let go |
| Ctrl+C, nothing selected | Goes to the program, which it stops, as with the setting off |
| Ctrl+V, text on the clipboard | Pastes it, as Ctrl+Shift+V does |
| Ctrl+V, no text on the clipboard | Goes to the program, so an agent can read an image itself |
| Ctrl+Shift+C, Ctrl+Shift+V | Copy and paste, as with the setting off |

- Since a copy unselects, a second Ctrl+C stops the program. Held down, the key
  only copies.
- An agent that takes the mouse makes its own selection, which Timber does not
  see. Ctrl+C then goes to the agent, unless the text was selected with
  Shift+drag.
- A clipboard with both an image and text, as some programs copy, pastes the
  text. A file copied in a file manager may offer its path as text, and then
  the path is pasted.
- In vim and in a shell, Ctrl+V has a use of its own. With the setting on, they
  get it only when the clipboard holds no text.
- Timber reads the clipboard before it pastes, so a key typed in that moment
  can arrive first, as with Ctrl+Shift+V.
- On a keyboard layout whose C and V keys type other letters, such as a
  Cyrillic one, neither Ctrl+C nor Ctrl+Shift+C copies.

## Find

Settings, Terminal has "Find text in a terminal", on at first (issues 1126 and 1223).
On, Ctrl+F in a focused terminal, or Cmd+F on macOS, opens a find bar over the
terminal's top right corner, as does Find in the menu a right-click opens. The
key is set in Settings, Shortcuts.

- With it off, the program gets the key. With it on, a program loses what
  Ctrl+F does there: a page forward in vim and less, a character forward in a
  shell. On macOS Ctrl+F stays the program's.
- Enter goes to the next match, printed later, and Shift+Enter to the previous
  one, round at either end. Typing goes to the match printed last. Escape closes
  the bar and gives the keyboard back to the terminal.
- A program on the alternate screen, such as Claude Code in full screen, keeps
  its own history. Only the rows it shows are searched, and the bar says so.
- The match stepped to is selected while the bar is open. With "Copy and paste
  with Ctrl+C and Ctrl+V" on, the first Ctrl+C typed in the terminal then copies
  it. Closing the bar unselects it.
- Text selected with the mouse while the bar holds a search is unselected when
  the program prints more. Copy on select has copied it by then.

## Emoji

Not a key, but it decides where typed text lands. A program and the terminal
must agree on how many columns an emoji takes, or what follows it on the line
is drawn in the wrong place. Settings, Terminal has "Count emoji as agents do",
on at first (issues 1124 and 1223). Off, Timber counts as Unicode 11 does, each part of
a joined emoji by itself. On, a joined emoji takes two columns.

Measured on 2026-12-21 on Linux, by typing `say`, an emoji, and a word, then
typing again three letters back and at the start of the line, drawn by
xterm.js 6 with each table:

| Program | Off | On |
|---|---|---|
| Claude Code 2.1.353, Codex 0.179.0 | Wrong after an emoji with a skin tone, a joined one, one with the emoji variation selector, and one newer than Unicode 11 | Right |
| bash 5.2 | Right | Right |
| zsh 5.9 | Right | Wrong at the start of a line with a skin tone emoji: part of the prompt is drawn over |
| zsh 5.9 with `combining_chars` | Right | Wrong at the start of a line with an emoji that has a skin tone, is joined, or has the variation selector |
| tmux 3.4, two panes | The text and the line between panes are in place | The same |

- zsh counts each part of an emoji by itself, as Timber does with the setting
  off, so with it on zsh loses its place when it moves back over one: to the
  start of the line, or as it clears it. Only what is drawn is wrong, not the
  command. Lines that a command prints in zsh are whole either way. Without
  `combining_chars`, zsh shows the joiners as `<200d>` and `<fe0f>`.
- On, letters that are written joined, as in Hindi, also take the columns
  Claude Code counts, often fewer than before. Thai, Chinese, and Latin text is
  counted as before.
- tmux 3.4 takes a joined flag apart, whatever the setting says.
- What was printed before the setting changed keeps its columns. A full-screen
  program draws its screen again by itself.

Not tried: vim and Zellij, which were not installed, and other agents.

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
- A program can ask the terminal to copy for it (OSC 52), as Neovim, tmux, and
  agents over SSH do. Timber drops that unless a setting allows it: see "Copies
  that programs make".

## Copies that programs make

Settings, Terminal has "Let programs copy to the clipboard" (issue 1125), off
at first, since anything that prints to a terminal can then replace what is on
the clipboard: a program on a remote computer, or a file shown with `cat`. Once
saved, it works in terminals already open too.

- The text goes on the system clipboard. A copy meant only for the primary
  selection (`p`) or a cut buffer is dropped, and so is data that is not text.
- A program that asks to read the clipboard gets no answer, whatever the
  setting says.
- Only a terminal on screen copies. What a hidden session copied is dropped,
  also once it shows again, and so is a copy in text drawn again from history.
- A terminal's first text and its catch-up after a program printed faster than
  the window could draw come from history too, so a copy in them is dropped.
- Neovim uses OSC 52 by itself only where the terminal says it can, which
  Timber does not. `vim.g.clipboard = 'osc52'` turns it on, and then `"+y`
  copies. `"*y` asks for the primary selection, so it copies nothing. With that
  setting `"+p` asks to read the clipboard and waits about 10 seconds for an
  answer that never comes: paste with Timber's keys, or give Neovim another
  `paste` in `vim.g.clipboard`. From its docs and source, not tried in Timber.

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
which may be newer than what is installed. "?" means that neither says. Only
the image keys of the agents under "Tried in Timber" were tried.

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

### Tried in Timber

On 2026-12-21, in the desktop app on Linux, with a PNG and then a text on the
clipboard and Ctrl+V pressed for each, with nothing sent to a model:

| Agent | Setting on | Setting off |
|---|---|---|
| Claude Code 2.1.353 | Image attached, text pasted | The same: it reads the text itself |
| Codex 0.179.0 | Image attached, text pasted | The same: it reads the text itself |
| GitHub Copilot CLI 1.0.117 | Image attached, text pasted | The same: it reads the text itself |
| Grok Build 1.0.116 | Image attached, text pasted | Not seen: it stopped at its sign-in |

Not tried: Cursor CLI, which needs an account, and Antigravity CLI, OpenCode,
Qwen Code, Amp, and Pi, which were not installed. All of them get the same
`0x16` byte as with the setting off when the clipboard holds an image.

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

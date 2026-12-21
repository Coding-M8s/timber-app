# tmux and Zellij in Timber

Settings, Multiplexers lists the multiplexers the "+" menu offers. How one is
started is in [architecture](architecture.md), and why Timber has panes of its
own as well is in
[the decision on side-by-side sessions](decisions/0001-side-by-side-sessions.md).

## Large output is slow in tmux

A long build log or a large file prints several times slower inside tmux
than in a plain Timber terminal, and most of all with tmux panes side by side.
It is as slow in another terminal: the cause is tmux, not Timber, and no tmux
setting that was tried makes it faster. A build that prints a lot waits for
its output to be taken, so it takes longer too.

Seconds to print 20 MB in every pane at once, at 178 by 43, the middle of
three runs on Linux with tmux 3.8 and Zellij 0.46.0 (issue 846). Two panes
print twice as much as one, and four print four times as much.

| | In Timber | In foot |
|---|---|---|
| No multiplexer | 0.23 | 0.38 |
| tmux, 1 pane | 1.17 | 1.45 |
| tmux, 2 panes stacked | 1.94 | 2.26 |
| tmux, 2 panes side by side | 3.81 | 5.28 |
| tmux, 2 panes side by side, one zoomed | 1.90 | 1.99 |
| tmux, 2 windows | 2.00 | 2.05 |
| tmux, 4 panes in a grid | 4.85 | 5.69 |
| Zellij, 1 pane | 0.28 | 0.23 |
| Zellij, 2 panes side by side | 0.62 | 0.61 |
| Zellij, 4 panes in a grid | 1.14 | 1.56 |

The time ends when the program has printed everything, not when the last line
is drawn. The machine was busy, so only the large differences mean something.
Every run is in [the record](verification/846-tmux-output-speed.md).

### Why

- **One pane.** tmux reads and keeps all the text itself before it passes
  anything on. With no terminal attached to it at all, it takes nearly as
  long.
- **Panes side by side.** A terminal scrolls whole rows. To scroll one of two
  panes that share the same rows, tmux needs a terminal that can scroll part
  of the width (left and right margins). Timber's terminal, xterm.js, cannot,
  so tmux sends the pane's text again instead. Telling tmux that its terminal
  has margins took away most of the extra time in a test that drew nothing.
  Do not set that in Timber: xterm.js would scroll the neighbouring
  pane's rows too.

### What to do

- Use Timber's own panes instead of tmux's: drag a tab to the edge of a pane,
  or Split right in its menu, with a plain terminal in each. They do not go
  through tmux.
- Use Zellij, which was close to a plain terminal in these runs.
- In tmux, run what prints a lot in a pane of the full width: stacked
  (`Ctrl+B "`), in a window of its own (`Ctrl+B c`), or zoomed while it runs
  (`Ctrl+B z`). This takes away the extra time of panes side by side, not the
  rest.
- Send the output to a file and read that: `make > build.log 2>&1`, then
  `less build.log`.

To time it on your machine, run `bun scripts/measure-multiplexers.ts` in a
Timber terminal and in another one of the same size.

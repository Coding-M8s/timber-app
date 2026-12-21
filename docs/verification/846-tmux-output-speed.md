# Why tmux prints large output slowly (issue 846)

2026-12-21, Fedora 44, Linux 7.3.3 x64, 16 threads, Bun 1.4.5, tmux 3.8,
Zellij 0.46.0, foot 1.27.0, WebKitGTK 2.54.2, xterm.js 6.0.0. Other work ran
on the machine throughout, so the cases took turns and the load is given.

Cause and workarounds are in [multiplexers](../multiplexers.md). No app code
changed: the change is a script and documentation, so output outside tmux
goes through the same code as before.

## In Timber and in foot

`bun scripts/measure-multiplexers.ts --zellij <path>`, seconds, three runs in
order. Both terminals were 178 by 43, tmux and Zellij had empty settings.

- Timber: a development build of this branch (`electrobun dev`) with its own
  settings folder and an empty repository. For this run only,
  `src/mainview/main.tsx` was patched to open a terminal and type the command.
  The patch is not in the change.
- foot: `foot -W 178x43 bun scripts/measure-multiplexers.ts --zellij <path>`,
  right after.

| | Timber | foot |
|---|---|---|
| Load at the start of each run | 9.5, 12.5, 15.3 | 16.6, 17.0, 14.1 |
| No multiplexer | 0.24, 0.23, 0.22 | 2.09, 0.38, 0.28 |
| tmux, 1 pane | 1.17, 1.22, 0.86 | 3.27, 1.25, 1.45 |
| tmux, 2 stacked | 2.02, 1.86, 1.94 | 4.61, 2.13, 2.26 |
| tmux, 2 side by side | 3.81, 4.55, 3.54 | 5.28, 3.89, 6.08 |
| tmux, 2 side by side, one zoomed | 1.60, 2.95, 1.90 | 2.54, 1.99, 1.90 |
| tmux, 2 windows | 1.80, 3.05, 2.00 | 3.57, 1.76, 2.05 |
| tmux, 4 in a grid | 4.39, 8.68, 4.85 | 7.61, 5.69, 5.17 |
| Zellij, 1 pane | 0.43, 0.28, 0.24 | 0.30, 0.23, 0.22 |
| Zellij, 2 stacked | 0.90, 0.43, 0.34 | 0.88, 0.50, 0.39 |
| Zellij, 2 side by side | 1.27, 0.62, 0.40 | 1.02, 0.43, 0.61 |
| Zellij, 4 in a grid | 1.10, 1.14, 2.40 | 1.56, 1.64, 1.08 |

An earlier version of the script, without the zoomed, two-window, and grid
cases, gave the same order in both, in foot at 277 by 73 with a load of 4 to 5:
0.23 to 0.30 with no multiplexer, 0.80 to 1.14 for one tmux pane, 1.57 to
1.95 stacked, 3.56 to 4.32 side by side, and 0.20 to 0.46 for Zellij.

## tmux with nothing drawing

A Python script opened a pseudo terminal of 230 by 60 and threw away what it
read, so no terminal's speed is in these. 20 MB in each pane, private server,
empty settings, seconds.

| | Runs | Time |
|---|---|---|
| 1 pane, attached | 3 | 0.71 to 0.74 |
| 1 pane, no client (`new-session -d`) | 3 | 0.57 to 0.60 |
| 2 stacked, attached | 3 | 1.30 to 1.34 |
| 2 side by side, attached | 4 | 2.93 to 3.29 |
| 2 side by side, attached, `tmux -T margins` | 4 | 1.56 to 1.77 |
| 2 side by side, no client | 4 | 1.29 to 1.42 |
| 1 printing, an idle pane above | 3 | 0.65 to 0.67 |
| 1 printing, an idle pane beside | 3 | 1.38 to 1.60 |

- With no client, stacked and side by side would differ only in tmux's own
  text handling. The extra time of side by side comes with the client, and
  most of it goes when tmux is told that the terminal has left and right
  margins. xterm.js 6.0.0 has none: it reads `CSI s` as "save the cursor" only.
- `history-limit` 0 and 50000, `status off`, `automatic-rename off` (one pane),
  and `-T sync` (two side by side) gave no clear gain.

## Not explained, not tried

- The trial for issue 131 had 23.7 to 24.3 seconds for four tmux panes. Here
  they took 4.4 to 8.7. The trial's window was larger. Whether that made the
  difference was not looked into.
- tmux's source was not read. The cause rests on the timings.
- What `-T margins` does to the picture in Timber was not tried. That it would
  be wrong follows from xterm.js having no margins.
- Not tried: macOS, Windows (psmux), a person's own `tmux.conf`, tmux versions
  other than 3.8.

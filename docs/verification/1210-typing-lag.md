# Typing lags while the window redraws on Linux (issue 1210)

## Result

The turning "working" ring asked for the frames. It is now a spinner of six
dots that steps six times a second, with every mark on the same beat. On
this rig, with DMA-BUF on and three agents working in a quiet terminal, the
key-to-echo median went from 145 ms to 90 ms and Xwayland from 15% of a core
to 5%.

That gain is with DMA-BUF on only. Auto turns DMA-BUF off on Intel-only
machines, and that rule was kept (see [the Auto rule](#the-auto-rule)). With
it off, far fewer frames are drawn, but no improvement in key echo was
measured in a quiet terminal, and with a program printing there is no earlier
number to compare. With a program printing, the
window's main thread stayed about 70% busy and keys echoed in 164 ms
(median), because each printed line redraws and copies the whole terminal.

## The machine and the rig

- Pop!_OS 24.04, Linux 7.3.9, x64, 18 cores, Intel Arc (Meteor Lake)
  graphics only. Bun 1.4.5, WebKitGTK 2.52.6, Timber 0.5.7.
- Not the desktop. A headless weston 13.0.0 (unpacked from the distribution's
  package into a scratch folder) with its GL renderer on the Intel GPU, and a
  rootful Xwayland 24.1.13 inside it with no window manager:
  `weston --backend=headless --renderer=gl --width=5160 --height=1950
  --shell=kiosk-shell.so --socket=wl-measure --idle-time=0`, then
  `Xwayland :7 -geometry 5160x1950 -nolisten tcp`. Weston's own Xwayland
  could not be used: with no seat it takes the keyboard focus back, so the
  marks stood still as for a window in the background. Weston also crashed
  now and then after an app quit, so each case had a fresh one.
- The development build (`bunx --no-install vite build`, then
  `bunx --no-install electrobun build --env=dev`), started in the sandbox of
  `tests/support/desktop-app.ts`, its window made 5160x1950.
- "Before" is the build of commit 4673630f, with the turning ring. "After" is
  this change on d34400b4.
- Three terminals, opened one by one, each reporting `state=working` (OSC 7501) a second apart, then running `cat`. "Printing" also rewrote one
  line ten times a second in each. No real agent ran.
- Each case: 30 seconds with nobody typing, 30 seconds with a key every
  150 ms, then 100 keys timed from the XTEST press to the change of the
  typed character's cell, read with XGetImage.
- Frames and their area are XDamage rectangles on the window, grouped when
  less than 6 ms apart. CPU is from `/proc/<pid>/task/*/schedstat`, as a
  share of one core; "main thread" is the first thread of
  WebKitWebProcess. A busy stretch is 10 ms samples more than half busy, one
  after another.
- The scripts were scratch files and are not committed.
- The machine was doing other work (load average 7 to 15), and each case ran
  once, except where two runs are named.

## Before and after

### Quiet terminals

| | DMA-BUF on, before | on, after | off, before | off, after |
| --- | --- | --- | --- | --- |
| Frames a second, nobody typing | 27.4 | 7.4 | 45.6 | 8.1 |
| Area of a frame, mean share of the window | 100% | 100% | 3% | 17% |
| Xwayland CPU, nobody typing | 15.3% | 4.9% | 5.1% | 2.7% |
| Main thread CPU, nobody typing | 1.9% | 2.6% | 29.0% | 17.5% |
| Frames a second, typing | 26.4 | 12.0 | 20.7 | 9.1 |
| Area of a frame while typing | 100% | 100% | 28% | 61% |
| Xwayland CPU, typing | 15.5% | 6.8% | 6.4% | 7.5% |
| Main thread CPU, typing | 6.4% | 6.3% | 52.9% | 57.3% |
| Main thread busy stretches of 25 ms or more, typing | 0 | 0 | 220 | 230 |
| Longest of them | under 25 ms | under 25 ms | 80 ms | 123 ms |
| Key to echo, median | 145 ms | 90 ms | 29 ms | 51 ms |
| Key to echo, 90th percentile | 166 ms | 107 ms | 137 ms | 132 ms |

With DMA-BUF off the median moved between runs of one build (36 and 49 ms
with the turning ring, 32 and 40 ms with a still one, one terminal), so 29 and
51 ms are not told apart here.
Typing costs more there than the marks did: each echo redraws the terminal.

### Terminals printing

| | DMA-BUF on, before | on, after | off, before | off, after |
| --- | --- | --- | --- | --- |
| Frames a second, nobody typing | 28.5 | 15.9 | 12.9, 7.7 | 9.1 |
| Xwayland CPU, nobody typing | 14.2% | 8.6% | 7.5%, 8.7% | 10.5% |
| Main thread CPU, nobody typing | 6.3% | 6.6% | 64.1%, 60.7% | 72.4% |
| Xwayland CPU, typing | 15.4% | 8.4% | 11.1%, 9.5% | 10.7% |
| Main thread CPU, typing | 10.7% | 8.1% | 71.8%, 69.9% | 71.9% |
| Key to echo, median | 139 ms | 94 ms | not measured | 164 ms |
| Key to echo, 90th percentile | 180 ms | 120 ms | not measured | 260 ms |

"Off, before" ran twice. In both, the typed character did not show in its
cell within half a second of the first press, so no echo was timed.

## The source of the frames

A build with the turning stopped by one CSS rule, one terminal reporting
`working`, two runs each:

| DMA-BUF on | Ring turning | Ring still |
| --- | --- | --- |
| Frames a second, nobody typing | 32.0, 29.6 | 1.7, 1.7 |
| Xwayland CPU, nobody typing | 14.5%, 15.5% | 0.9%, 0.9% |
| Key to echo, median | 151, 151 ms | 83, 88 ms |

The 1.7 frames that stay are the terminal's cursor blinking. With DMA-BUF off
the turning ring gave 47 frames a second, and about one in thirty of them was
a box of 4896x1744: the marks in the sidebar and at the far end of the
terminal's tab strip merged into one rectangle, which is the shape the issue
reported. With DMA-BUF on, every frame damaged the whole window, however
small the change, so only fewer frames helps.

Why the spinner is what it is, all with DMA-BUF on:

- A ring stepping four times in two seconds cost least of the moving ones
  (Xwayland 2%), but looked like ticking.
- Marks on beats of their own multiply the frames. A copy of the built app
  without the line that puts them on one beat, three terminals: 19.3 frames a
  second against 7.4, Xwayland 11.4% against 4.9%, echo 131 ms against 90 ms.
- With a compositing layer of its own for the mark (`will-change:
  transform`), the spinner stopped moving on screen: 30 grabs of the window
  held two pictures, as with a still mark. That output was not kept.

Still asking for frames, each only while something runs: the cursor, what
programs print, the progress bar (also while an agent writes a commit
message or pull request text), and the fetch arrow.

## The Auto rule

Kept: Intel-only machines get DMA-BUF off. The person asked for this chose to
keep it. The numbers are mixed. In a quiet terminal Off echoed sooner at the
median, but its slowest tenth was later. While programs printed, On echoed
sooner, with a main thread under a tenth busy against about 70%. They were
taken on the rig above, not under the desktop's own compositor, and the
machine the rule's "lagged" came from was not measured again.

## Session start

The development build with a timing line added to `terminals.open` in the
built bundle, three starts, one repository with one worktree:

- Shell: 6 to 12 ms from the request to the program started.
- Claude Code: 2 to 6 ms from the request to the program started.
- Claude Code 2.1.358 itself, started in a bare pseudo terminal with the
  person's own settings and no prompt: first screen after 0.49 to 0.52 s.

So the app's share of a start is small, and no issue was split off. Not
measured: the time from the click to text on screen, a repository with many
worktrees, and a start that has to bring up the session host.

## Tests

- `bun run test tests/endless-animations.test.ts tests/changes-tab.test.tsx
  tests/agent-status.test.tsx tests/agent-worktree-rows.test.tsx
  tests/child-tasks.test.tsx tests/seen-status.test.tsx
  tests/row-activity-marks.test.tsx tests/phone-arena-screens.test.tsx
  tests/webkit-rendering.test.ts tests/window-state.test.ts
  tests/working-agents-browser.test.ts tests/row-activity-marks-browser.test.ts`:
  204 pass, 0 fail.
- `bun run test:webkit tests/working-agents-browser.test.ts`: 13 pass, 0 fail
  on WebKitGTK.
- With the line that sets `startTime` taken out, the new test in
  `tests/working-agents-browser.test.ts` fails.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed
  files. It lists styling advice inherited from main.

## Not tried

The desktop itself (cosmic-comp), another graphics card, macOS, Windows, a
phone, real agents working, and the full suite.

## After the rebase on bc76ac45

- `bun run fetch:chrome`, then `bun run test:screens:update`: 32 pass, 0 fail.
  One kept image changed, `tests/screens/phone-workspace.png`, and only in the
  10 by 10 pixel working mark.

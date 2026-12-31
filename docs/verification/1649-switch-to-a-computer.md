# Switch to a computer and prompt it (issue 1649)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, the
pinned Google Chrome for Testing 159 for the browser tests, and WebKitGTK for
the WebKit run.

## Two real apps

A development build, twice, each in a sandbox of its own with a display of its
own under Xvfb, driven by a real mouse and keyboard (XTEST). The other computer
had its own repository, **Let phones connect** on, and a stand-in agent named
`claude` that writes down each line it is given. It was added on this computer
with the app's own rules, from its Connect a computer link, which was an
`https` one. So that two bridges could run beside an app already open, this
build had another phone port and a few lines that wrote the link to a file.
Neither is in the change.

- With the computer listed the title bar had the switcher. Switching to it
  showed its own page, live, in the workspace's place under a tinted title bar
  that said which computer it was.
- A session with the agent was started there, its terminal clicked with the
  mouse, and a line typed: the agent on the other computer wrote down that line.
- Switching back showed this computer's work, and switching there again showed
  the same session, still running.
- The command palette opened with the page hidden behind it.
- With the other app's processes stopped (`SIGSTOP`), the strip said the
  connection was lost. After `SIGCONT` it went by itself, and a second line
  typed reached the agent.
- At an interface zoom of 150% the page filled the space under the title bar,
  and the note "Zoom 150%" took a row of its own above it.
- Removing the computer took the switcher away, and the page's `localStorage`
  was deleted. Before that only `localStorage` held anything of the page: its
  place and its connection log, no key and no token.

What the trial found, now fixed and tested: Electrobun's own style kept the view
at 800 by 300; its clearing of a session left `localStorage` behind; and its
native side keeps partitions under `~/.local/share` whatever `XDG_DATA_HOME`
says. Before the build, a spike found that the element's place is sent without
the interface zoom.

Not tried: two separate machines, a real network drop, a computer that revokes
this one while its page shows (the watcher's tests cover it), and an older
Timber on the other side (the script's test covers its page).

## After the review

The check is now told the address the page is at and answers with it while it
answers; the view is placed again when the zoom arrives; a computer whose stored
page data cannot be cleared is still removed. In a third build of the two apps,
three quick zoom steps with the other computer's page showing left it under the
title bar, both with the note "Zoom 150%" and after it left. Two addresses of
one computer were tried in tests only.

## Tests and checks

- `bun run test` of 184 test files near the change (the computers, palette,
  title bar, phone terminal, stylesheet, and theme tests, both engine contracts,
  and `tests/engine-drift.test.ts` among them): 4142 pass, 0 fail.
- `bun run test:webkit tests/computer-switch-browser.test.ts`: 6 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`, again after the rebase:
  exit 0, with warnings for CSS selectors and for complexity and two clone
  groups it already flagged. No suppression was added.
- `bun run check:build`: exit 0, no size warning.

## Flaky browser tests met on CI

CI's `test (1/8)` and `test (3/8)` failed on tests this change does not touch.
All pass alone.

- The Branches heading count (issue 1730) also failed 2 of 3 times on a plain
  copy of `main`, run with its shard's files on 4 cores
  (`taskset -c 0-3 bun run test <files>`). The test now waits for the Changes
  view's first read to end.
- Take over on a review card failed the same way on 4 cores. A log of the
  failure showed the click reaching the button, which the card ignores when its
  buttons moved a moment before.
- The two presses on the plan limit card failed on CI only; one of them also
  failed on CI's run of `main`. They press the same kind of card once after the
  same wait.

All three presses now go through `pressSettled` (`tests/support/card-press.ts`),
which presses again while the button is still waiting. After the repairs shard
1's files passed 6 of 6 times on 4 cores, and shard 3's passed 3 of 3 times.

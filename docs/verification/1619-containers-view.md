# The Containers view (issue 1619)

Run on Linux x86_64 with Bun 1.5.0 and Docker 29.10.2. Browser tests ran over
the mock engine, the kept screens on Chrome for Testing 159.0.8154.112.

## Commands

- `bun run test` on `tests/{containers,ports,ports-parse,store,palette,side-panel-order,side-panel-format,shortcuts,engine-drift,phone-places}.test.ts`,
  `tests/{containers-view,ports-view,changes-panel,chops-panel,files-panel,workflows-panel,bots-panel,review-notes,shortcuts-section,side-panel-order-field}.test.tsx`,
  and `tests/engine-contract/mock.test.ts`: 742 pass, 1 skip, 0 fail.
- `bun run test tests/engine-contract/{bun,phone}.test.ts`: 196 pass, 0 fail.
- `bun run test tests/{containers,side-panel-rail,side-panel-rows,settings-layout,shortcut-keys,menu-tooltips}-browser.test.ts`:
  49 pass, 0 fail.
- `bun run test tests/{files-panel,chops-panel,workflows,bots,changes-sections}-browser.test.ts`:
  81 pass, 0 fail.
- `bun run test:change --quick`: 565 pass, 1 skip, 0 fail. It left out 887
  files, which CI runs.
- `bun run test tests/screens-{desktop,settings,phone}-browser.test.ts`: 30
  pass, 1 fail. The Rebase screen differs by 31 pixels in its check mark, as it
  does on this machine without the change (see the record of issue 1526).
- `bunx tsc --noEmit`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, with advisory
  notes on the new stylesheet.

After the list took the keyboard and the browser test joined the WebKit list:

- `bun run test tests/containers-browser.test.ts tests/webkit-tests.test.ts tests/containers-view.test.tsx tests/wheel-routing*.test.ts`:
  64 pass, 0 fail.
- `bun run test:webkit tests/containers-browser.test.ts`: 5 pass, 0 fail.
- `bunx tsc --noEmit`: no errors. `bun run check:fallow:quick`: no issues.

The first full pre-push run had 8916 pass and 2 fail, both in
`tests/port-addresses-ui.test.tsx`, whose helper did not look inside the
buttons now shared with the Ports item. With the helper changed and its checks
as they were, `bun run test tests/port-addresses-ui.test.tsx tests/ports-view.test.tsx`
passes.

## Kept screens

30 images were made again. In 28 of them the only change is the rail's new
button, 156 pixels. `settings-layout.png` also has the new row in Side panel
order and the new words. In `rebase.png` the pixels outside the rail are the
ones it had before, so this machine's check mark is not kept.

## What the tests check

- `tests/containers.test.ts`, over real temporary repositories and a stand-in
  `docker`: a container goes to the deepest worktree, another repository's is
  no stray, a folder outside every worktree and a container Compose did not
  start are strays, a linked folder is followed, an unlistable repository is
  named, a hidden window and the 5 second gap ask nothing, and every file and
  ref stays as it was.
- `tests/containers-view.test.tsx`: the words, the groups and their order, the
  strays, Docker's problem as one line, the rail's count, and the palette.
- `tests/containers-browser.test.ts`: the button and Ctrl+Shift+H, only the
  list scrolling while the page keeps the window's height, the arrow keys
  scrolling it when the key showed it, the port buttons,
  and the repeated read ending with the view.
- `tests/engine-contract/suites/containers.ts`: both engines give the same
  answer for the same containers.
- `tests/ports-view.test.tsx`: a clash with a stray says "stray".

## A real read

`createContainers` against this machine's Docker, with 41 containers and 19
repositories, run from a script outside the app: 34 containers were placed in
worktrees and 7 were strays, 6 of them in folders that are gone and 1 not
started by Compose. 20 reads took 54 ms each at the median and 61 ms at most.

## Not tested

- The built desktop app.
- Windows: issue 1641. macOS: [gaps](../macos-gaps.md).

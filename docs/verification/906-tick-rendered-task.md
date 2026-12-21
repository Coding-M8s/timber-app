# Clicking a task in a rendered Markdown file (issue 906)

Run on Linux x64 (kernel 7.2, WebKitGTK, under xvfb) with Bun 1.4.5.

## The cause

A dead box that was not disabled could not be reproduced. The desktop app was
built as a development build and driven with real X pointer events (XTest) in a
sandboxed home over a real repository, reading the file from disk after each
click. A diagnostic patch to the copied build output, not in the repository,
read the page. The commands, with `$OUT` a temporary folder:

```sh
bun scripts/fetch-timber.ts
bunx --no-install electrobun prepare
bunx --no-install vite build
bun run build:phone
bun run build:host
bunx --no-install electrobun build --env=dev
cp -r build/dev-linux-x64/Timber-dev $OUT/app
xvfb-run --auto-servernum --server-args="-screen 0 1400x900x24" bun $OUT/drive.ts
```

`drive.ts` was a throwaway script, not kept. It started the copy with
`createSandbox`, `createRepository`, and `launchApp` from
tests/support/desktop-app.ts, clicked a file in the Files panel and then the
middle of its first task's box, and compared the file on disk before and after.

| Case | `main` at 2db4e01e | a78ec7c7, `main` when the issue was filed |
| --- | --- | --- |
| Preview tab, linked worktree | ticks, then unticks | ticks, then unticks |
| Preview and kept tab, primary checkout | ticks, then unticks | not tried |
| Preview and kept tab, in a pane without the focus | ticks | not tried |
| CR LF file | ticks, line endings kept | not tried |
| After Edit with nothing typed | ticks | ticks |
| Unsaved edits | nothing, box disabled, no tooltip | nothing, box disabled, no tooltip |
| Mixed CR LF and LF | nothing, box disabled, no tooltip | not tried |

`document.elementFromPoint` at the middle of each box was the box, so its
negative margin puts it under nothing. The click does nothing only when the
box is disabled, and then nothing by the box said why. The reporter's own dead
click was not reproduced, so that this was its cause is by elimination. With unsaved edits, only
"Unsaved" in the title line hinted at it.

## After the change

- The same drive on a build of this branch: a click ticks and another unticks
  in a linked worktree; it ticks after Edit with nothing typed, after another
  program rewrote the file, and in a tab restored after a restart. With
  unsaved edits the box stays disabled, and hovering it draws the tooltip
  "Done. This file has unsaved edits. Save or discard them to tick a task."
- `bun run test tests/markdown-tasks-browser.test.ts` (Chrome): 5 pass, 0 fail.
- `bun run test:webkit tests/markdown-tasks-browser.test.ts`: 5 pass, 0 fail.
- `bun run test tests/markdown-reader.test.tsx tests/markdown-format.test.ts
  tests/file-view-format.test.ts tests/file-viewer.test.tsx
  tests/file-viewer-module.test.ts tests/file-viewer-parts.test.ts
  tests/text-editor.test.tsx tests/webkit-tests.test.ts
  tests/markdown-tables-browser.test.ts tests/issue-details-browser.test.ts
  tests/issue-details-panel.test.ts tests/issue-details-parse.test.ts
  tests/issue-details-view.test.tsx tests/issue-details.test.ts`:
  176 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: Windows, macOS, the full suite, the file the reporter clicked in.

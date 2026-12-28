# Copy path in a file tab's title (issue 1418)

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/copy-file-path-browser.test.ts tests/file-view-format.test.ts tests/terminal-store.test.tsx tests/file-viewer.test.tsx tests/file-viewer-parts.test.ts tests/file-viewer-image.test.tsx tests/outside-file-browser.test.ts tests/webkit-tests.test.ts tests/tiling-parts.test.ts tests/line-blame-browser.test.ts tests/text-editor-browser.test.ts tests/file-image-browser.test.ts tests/new-file-browser.test.ts tests/markdown-tasks-browser.test.ts tests/markdown-tables-browser.test.ts tests/text-editor-keyboard-browser.test.ts`: 152 pass, 0 fail.
- `bun run test:webkit tests/copy-file-path-browser.test.ts`: 4 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- The browser test runs over the mock engine, with the clipboard write
  replaced in the page: the real system clipboard was not read.
- Not tried: the built desktop app, Windows, macOS, the full suite.

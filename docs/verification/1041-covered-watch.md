# One covered-watch module for the watched worktree and shown files (issue 1041)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/covered-watch.test.ts tests/refresh-policy.test.ts tests/shown-files.test.ts tests/worktree-edits.test.ts tests/file-viewer-module.test.ts tests/open-file-disk.test.tsx tests/open-file-disk-format.test.ts tests/listing-pace.test.ts tests/engine-drift.test.ts tests/store.test.ts`: 355 pass, 0 fail (1104 expect() calls, 11.29s).
- `bun run typecheck`: no errors (exit 0).
- `bun run check:fallow:quick`: no dead-code issues found (exit 0).
- `bunx --no-install fallow audit --base origin/main`: exit 0 (dead code 0, 0 errors, 48 inherited/warn complexity findings, 0 worsened findings).
- Em-dash check (`U+2014`) across `git diff` added lines and new files: none found.
- Not tried: macOS, Windows, the full test suite, `bun run coverage` + `bun run check:fallow`, or a desktop build.

## CI fix (browser tests driving mock disk edits)

- `bun run test tests/file-image-browser.test.ts tests/text-editor-browser.test.ts`: 12 pass, 0 fail (44 expect() calls, 9.62s) after emitting `tellShownFile` when overwriting an already-open file over the mock engine.

## CI fix (fallow measured-coverage complexity in tests)

- Split two test helpers (`tests/covered-watch.test.ts` `buildStartResult`, `tests/open-file-disk-format.test.ts` `tellWatched`) that hit cyclomatic 10 under CI's full `check:fallow --coverage`.
- `bun run test tests/covered-watch.test.ts tests/open-file-disk-format.test.ts`: 27 pass, 0 fail (123 expect() calls, 171 ms).
- `bunx --no-install fallow audit --base origin/main --format json --quiet`: 0 findings in either test file.

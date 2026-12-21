# A file opens in a tab of its own, or replaces the preview tab (issue 910)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1, Google Chrome 157.0.8103.78 for the browser tests. Every command went through `one-check.sh`, with one worker (`--parallel=1`).

- `bun run typecheck`: printed `tsc --noEmit` and no errors.
- `bun run test tests/doc-tabs.test.tsx tests/commit-graph-store.test.ts tests/preferences.test.ts tests/editor.test.ts tests/settings-search-format.test.ts --parallel=1`: 119 pass, 1 fail. The failure was `every preference in the table is read, compared, and written`: its changed value for `fileOpensIn` was the default. After setting it to `"tab"`, `tests/preferences.test.ts` alone: 39 pass, 0 fail.
- `bun run test tests/shell.test.ts tests/open-in-editor.test.tsx tests/settings-editor-browser.test.ts --parallel=1`: 76 pass, 0 fail.
- `bash ~/.claude-personal/skills/timber-implement-to-green/scripts/gates.sh`: no SPLIT line. Three LIKELY lines: `openCommitFile` (commit-graph.ts:83), `openFile` (store.ts:3136), `diffTabShowing` (store.ts:3928). Their branches run in `tests/commit-graph-store.test.ts` and `tests/doc-tabs.test.tsx` (the "Opening a file (issue 910)" tests).
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: two inherited complexity findings worse than base (`openCommitFile`, `diffTabShowing`), warn only; the audit gate printed no failure.
- `bun run test tests/screens-settings-browser.test.ts --parallel=1`: 18 pass, 1 fail (Settings, editor: 23419 pixels changed, the new "Opening a file" group). After `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 19 pass, 0 fail. Only `tests/screens/settings-editor.png` changed; the new image shows the group between Editor and File tabs.
- `git grep` of the changes for U+2014: no match.

Not tried: other platforms, the full suite, the desktop build, a hand run in the app.

After reading the diff again, the step tests were made to prove a step stays in its tab, and quick open got a browser test of both choices. Then:

- `bun run typecheck`: no errors.
- `bun run test tests/doc-tabs.test.tsx tests/commit-graph-store.test.ts tests/quick-open-browser.test.ts --parallel=1`: 38 pass, 0 fail.

After the review: a preview diff left from before the setting changed stays one when its tab is shown again or shows because another closed, its tooltip no longer says the next file replaces it, and the docs name a commit's files. Then:

- `bun run typecheck`: no errors.
- `bun run test tests/doc-tabs.test.tsx tests/commit-graph-store.test.ts tests/settings-search-browser.test.ts --parallel=1`: 42 pass, 0 fail.

After a rebase onto issue 837's commit, whose only conflict was the image of Settings, Editor:

- `bun run typecheck`: no errors.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 19 pass, 0 fail; only `tests/screens/settings-editor.png` changed, and it was looked at.
- `bun run test tests/settings-editor-browser.test.ts tests/doc-tabs.test.tsx --parallel=1`: 28 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: exit 0, the same two worsened findings, warn only. `gates.sh`: no SPLIT line.

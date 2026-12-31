# Inside a stash (issue 1609)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, and Google Chrome, against
real temporary repositories (Git) and the mock engine in the test browser
(the window).

## Commands

- `bun run test tests/commit-history.test.ts tests/commit-graph-store.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-format.test.ts tests/commit-graph-browser.test.ts tests/stash-actions.test.ts tests/stash-actions-view.test.tsx tests/stash-actions-browser.test.ts tests/stash-files.test.ts tests/stash-files-view.test.tsx tests/stash-files-browser.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/changes-sections-browser.test.ts tests/branch-menu-browser.test.ts tests/remotes-section-browser.test.ts tests/theme.test.ts tests/phone-appearance.test.ts tests/webkit-tests.test.ts tests/store.test.ts tests/engine-drift.test.ts tests/changes-panel.test.tsx tests/changes-tab.test.tsx tests/doc-tabs.test.tsx tests/doc-restore.test.ts`:
  830 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: verdict warn, no
  error. It reports three CRAP estimates (no coverage file was given, so they
  are static guesses) and advisory styling notes.
- `bun run check:build`: built, with no warning.

The desktop build was not run by hand, and the feature was not tried with a
stash in the built app. The reads run real Git in
`tests/commit-history.test.ts` and `tests/engine-contract/bun.test.ts`, and
the window was looked at in the browser build.

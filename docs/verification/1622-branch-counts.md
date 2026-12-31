# Repository section removed, branch counts in Branches and Remotes (issue 1622)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, and the pinned
Chrome for Testing 159.0.8154.112 for the screenshot tests:

- `bun run test tests/changes-sections.test.tsx tests/changes-sections-browser.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-store.test.ts tests/commit-graph-format.test.ts tests/commit-history.test.ts tests/remotes-section.test.tsx tests/remotes-section-browser.test.ts tests/remote-branches.test.ts tests/branch-menu.test.tsx tests/branch-menu-browser.test.ts tests/commit-graph-browser.test.ts tests/stash-actions-view.test.tsx tests/preferences.test.ts tests/shown-first.test.ts tests/review-panel-browser.test.ts tests/store.test.ts tests/saved-layout.test.ts tests/engine-drift.test.ts tests/theme.test.ts tests/phone-appearance*.test.ts* tests/desktop-stylesheets*.test.ts tests/screens-desktop-browser.test.ts tests/screens-settings-browser.test.ts tests/screens-phone-browser.test.ts tests/engine-contract/*.test.ts`:
  986 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- `bun run check:build`: built.
- `tests/screens/changes.png` and `tests/screens/diff.png` were rewritten with
  `TIMBER_UPDATE_SCREENS=1`: the Repository heading is gone.
- Seen in a screenshot of the browser build: "Branches 1" in the heading, and
  "origin 8" beside the remote.
- Not tried: the desktop build, Windows, macOS, a screen reader, the full
  suite.

After the review's fixes (a dropped number stays dropped, and the remote row's
spoken name is checked in the browser):

- `bun run test tests/changes-sections-browser.test.ts tests/remotes-section-browser.test.ts tests/branch-menu-browser.test.ts tests/changes-sections.test.tsx tests/stash-actions-view.test.tsx`:
  63 pass, 0 fail.
- `bun run typecheck` and `bunx --no-install fallow audit --base origin/main`: clean.

# Conflict buttons line up with the file name and the group heading (issue 1456)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Chrome.

- `bun run test tests/changes-conflicts-browser.test.ts tests/stage-files-browser.test.ts tests/theme.test.ts tests/phone-appearance.test.ts tests/discard-files-browser.test.ts tests/commit-box-browser.test.ts tests/changes-quiet-browser.test.ts tests/changes-tab.test.tsx tests/stage-files.test.tsx`: 152 pass, 0 fail.
- The narrowest-panel test in `tests/changes-conflicts-browser.test.ts`, with `flex-wrap: wrap` taken out of the stylesheet: fails, as it should (8 pass, 1 fail).
- `bun run fetch:chrome`, then `bun run test:screens:update` on the pinned Chrome 159.0.8154.112: 31 pass, 0 fail. `changes.png` and `diff.png` changed (the heading buttons moved 2px).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in the changed files (styling advisories inherited from main).
- Looked at before and after screenshots of the Changes view with two conflicted files, taken against the mock engine.
- Not tried: the built desktop app, Windows, macOS, the full suite.

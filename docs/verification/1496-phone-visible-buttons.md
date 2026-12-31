# Phone: every action has a button you can see (issue 1496)

Linux x86_64, Bun 1.4.5. Browser tests in headless Chrome, the screenshot tests
on the pinned Chrome 159.0.8154.112.

## Commands and results

- `bun run test tests/phone-*.test.ts tests/phone-*.test.tsx tests/theme.test.ts tests/worktree-colors.test.ts tests/clean-up-merged-group-browser.test.ts tests/webkit-tests.test.ts`:
  3397 pass, 0 fail, across 244 files.
- After the review's fixes, `bun run test tests/phone-row-layout-browser.test.ts
  tests/phone-actions-browser.test.ts tests/phone-move-browser.test.ts
  tests/phone-appearance.test.ts`: the new layout test failed on a missing mock
  option, then `tests/phone-row-layout-browser.test.ts` alone passed (4 pass) with
  it added; the other three files passed in the first run (46 tests).
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-phone-browser.test.ts`: wrote
  `phone-workspace.png` and `phone-terminal.png`, both looked at.
- `bun run typecheck`, `bun run check:fallow:quick`,
  `bunx --no-install fallow audit --base origin/main`, `bun run check:build`: pass,
  also on the final code.

Not tried on an iPhone or an Android phone.

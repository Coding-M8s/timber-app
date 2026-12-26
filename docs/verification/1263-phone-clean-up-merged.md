# Phone: Clean up merged for a repository (issue 1263)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7, and Google Chrome 151:

- `bun run test tests/phone-clean-up.test.tsx tests/phone-color-sheet.test.tsx
  tests/phone-repository-screens.test.tsx tests/phone-move-rows.test.tsx
  tests/phone-commit-screens.test.tsx tests/phone-action-screens.test.tsx
  tests/phone-done-discard.test.tsx tests/phone-removal.test.ts
  tests/clean-up-merged.test.tsx tests/clean-up-merged-group.test.tsx
  tests/clean-up-reviews.test.tsx tests/phone-clean-up-browser.test.ts
  tests/webkit-tests.test.ts`: 219 pass, 0 fail.
- `bun run test tests/phone-repositories-browser.test.ts
  tests/phone-colors-browser.test.ts tests/phone-move-browser.test.ts
  tests/phone-actions-browser.test.ts tests/phone-sideways-browser.test.ts
  tests/phone-field-size-browser.test.ts tests/screens-phone-browser.test.ts
  tests/clean-up-merged-browser.test.ts
  tests/clean-up-merged-group-browser.test.ts`: 109 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

What the new tests use:

- `tests/phone-removal.test.ts` removes on a real temporary repository with the
  installed Timber: two ticked merged worktrees go with their branches and the
  sessions of one close; an unticked one, one with an untracked file, and one
  whose pull request is open keep folder and branch. The pull requests are
  given by the test, not read from a host.
- `tests/phone-clean-up-browser.test.ts` draws the sheet over the mock engine at
  320 by 568 upright and 568 by 320 sideways, and presses back while removals
  run.

Screenshots of the sheet at 390 by 844 in headless Chrome were looked at.

Not tried: a real phone (the issue's live check is left for a person), Safari,
Windows, macOS, the full suite.

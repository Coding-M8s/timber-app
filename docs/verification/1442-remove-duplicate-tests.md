# Remove duplicate tests, and test shared rules once (issue 1442)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.9:

- `bun run test tests/timber-record.test.ts tests/arenas.test.ts tests/backups.test.ts tests/bots.test.ts tests/check-return.test.ts tests/issue-create-parse.test.ts tests/issue-details.test.ts tests/issue-lists.test.ts tests/issue-moves.test.ts tests/issue-search.test.ts tests/issue-statuses.test.ts tests/issues.test.ts tests/pull-request-comments.test.ts tests/pull-request-history.test.ts tests/pull-requests.test.ts tests/review-artifacts.test.ts tests/reviewers.test.ts tests/timber-reviews.test.ts tests/workflows.test.ts tests/changes.test.ts tests/phone-terminal-keys.test.ts tests/repository-reader.test.ts tests/phone-pairing.test.ts tests/phone-section.test.tsx tests/preferences.test.ts tests/editor.test.ts tests/shell.test.ts tests/open-in-editor.test.tsx`: 683 pass, 1 skip, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts tests/phone-live-browser.test.ts`: 11 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no dead code,
  complexity, or duplication; it warns that 14 test files hold fewer test
  cases, which is the point of the change.
- Each of the 39 rewritten preference objects was compared with the object it
  replaced by `toStrictEqual`, in a temporary test file: 39 pass.
- Not tried: Windows, macOS, the full suite.

# Keep review notes while a repository's folder is unavailable (issue 1580)

Run on Linux x64 with Bun 1.4.5, against the mock engine.

- The notes were dropped by a reload of everything only: a reload of one
  repository answers nothing for a missing folder, so the list stays as it
  was and an error shows. The
  new test, and the two older ones for an unavailable folder in
  `tests/commit-box.test.tsx` and `tests/generate-store.test.tsx`, use
  `refresh` for that reason. The older two had reloaded one repository, so
  their unavailable steps had left the list as it was.
- Before the change, the new test failed and the rest of
  `tests/review-notes.test.tsx`, `tests/commit-box.test.tsx`, and
  `tests/generate-store.test.tsx` passed: 84 pass, 1 fail.
- After it, `bun run test tests/changes-panel.test.tsx tests/changes-view.test.ts tests/commit-box.test.tsx tests/dispatched-workers.test.ts tests/generate-store.test.tsx tests/phone-clean-up.test.tsx tests/removals.test.ts tests/review-comments.test.tsx tests/review-helpers.test.tsx tests/review-loop-runner.test.ts tests/review-notes.test.tsx tests/reviews-group.test.tsx tests/store.test.ts tests/timber-reviews.test.ts`:
  423 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: the desktop build, a real folder made unavailable, Windows,
  macOS, the full suite.

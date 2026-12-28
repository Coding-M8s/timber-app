# The mock refuses review comments and a bot's pull request as the app does (issue 1428)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/mock-listed-worktree.test.ts tests/store.test.ts tests/bot-lifecycle.test.ts tests/bots.test.ts tests/bot-runner.test.ts tests/bot-work.test.ts tests/slack-items.test.ts tests/pull-request-comments.test.ts tests/review-comments.test.tsx tests/pull-request-tab.test.tsx tests/mock.test.ts tests/engine-contract/mock.test.ts tests/engine-drift.test.ts`: 682 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns that
  `openBotPullRequest` went from cognitive complexity 8 to 9, the one guard
  added as the app has it, and lists clone groups.
- Not tried: Windows, macOS, the desktop build, the full suite.

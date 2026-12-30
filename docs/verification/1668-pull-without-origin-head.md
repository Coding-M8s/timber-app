# Pull in Rebase's place with no origin/HEAD (issue 1668)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, and Timber 0.5.10:

- `bun run test tests/fallback-base-read.test.ts tests/fallback-base.test.ts tests/force-push.test.ts tests/force-push-ui.test.tsx tests/mock-landing.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/fetcher.test.ts tests/repository-reader.test.ts tests/sync-action-ui.test.tsx tests/workspace-actions.test.ts tests/worktree-menu.test.tsx tests/stacked-start.test.ts`: 617 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: the built desktop app, Windows, macOS, the full suite.

After a rebase onto issue 1618 (one conflict, in `docs/windows-gaps.md`): `bun run typecheck`, no errors. Tests were left to CI.

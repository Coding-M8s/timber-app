# Forget the commit message of a worktree that left the list (issue 1569)

Run on Linux x64 with Bun 1.4.5, against the mock engine.

- Before the change, the five new tests that describe it failed and the rest
  of `tests/commit-box.test.tsx` and `tests/generate-store.test.tsx` passed:
  32 pass, 5 fail.
- After it, `bun run test tests/changes-view.test.ts tests/commit-box-parts.test.ts tests/desktop-requests.test.ts tests/engine-drift.test.ts tests/mock-listed-worktree.test.ts tests/phone-bridge.test.ts tests/phone-commit-plan.test.ts tests/phone-handlers.test.ts tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts tests/phone-write-params.test.ts tests/phone-writes.test.ts tests/store.test.ts tests/commit-box.test.tsx tests/generate-store.test.tsx tests/pull-request-create.test.tsx tests/pull-request-tab.test.tsx tests/reviewer-suggestions.test.tsx tests/stage-files.test.tsx tests/start-work.test.tsx`:
  863 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warnings only, one of
  them a function that was already complex and got one branch more
  (`generateInto`).
- Not tried: the desktop build, a real worktree removed and made again,
  Windows, macOS, the full suite.

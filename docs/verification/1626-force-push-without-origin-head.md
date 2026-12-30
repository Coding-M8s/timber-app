# Force push with no `origin/HEAD` (issue 1626)

Linux x86-64, Bun 1.4.5, Git 2.56.1.

```sh
bun run typecheck
bun run typecheck:desktop
bun run test tests/force-push.test.ts tests/fetcher.test.ts tests/fallback-base.test.ts tests/force-push-ui.test.tsx tests/phone-demo-engine.test.ts tests/align.test.ts tests/base-refs.test.ts tests/phone-writes.test.ts
bun run test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-drift.test.ts
bun run test:change --quick
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

- Both typechecks passed.
- The first eight files: 180 passed. The engine contract and drift files: 378
  passed, 0 failed.
- `test:change --quick`: 7701 passed, 0 failed, over 470 files. It left out 368
  files, which CI runs.
- `check:fallow:quick` found nothing. The audit passed with warnings, among
  them higher complexity of `fetchAll` and of the mock's `runSyncAction`.

The built desktop app was not tried.

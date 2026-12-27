# The window's Orchestration reads move out of the store (issue 1333)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/orchestration-reads.test.ts $(grep -lE "createAppStore|store/store" tests/*.ts* | grep -v browser) tests/phone-orchestration.test.tsx tests/mock-dispatch.test.ts tests/follow-up-runner.test.ts tests/latest-read.test.ts`:
  3934 pass, 0 fail, 186 files. No existing test file was edited.
- `bun run test tests/orchestration-*browser.test.ts tests/dispatch-dialog-browser.test.ts`: 46 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: the desktop app, Windows, macOS, WebKit, the full suite.

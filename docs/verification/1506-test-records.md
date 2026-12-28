# Recording what each test file uses (issue 1506)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.10, Google Chrome 151,
the pinned Chrome for Testing 159, and strace 6.8:

- `bun run test tests/record-parts.test.ts tests/record.test.ts`: 29 pass, 0
  fail. The second records a test on real Git, a test that reads source as
  text, and a browser test with the app's page and the built phone page, under
  strace.
- `bun run test tests/done-dialog-browser.test.ts tests/browser-cleanup-browser.test.ts tests/phone-shared-chrome-browser.test.ts tests/test-run.test.ts tests/build-cache.test.ts tests/test-pages.test.ts tests/release-workflow.test.ts`:
  80 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit`: exit 0, with 15 inherited findings left out.
- Not tried here: Windows, macOS, the full suite, a recording of every file.

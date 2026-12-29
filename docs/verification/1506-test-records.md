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

## On CI

Recordings of commit `fe68d6bc`, as merged in pull request 1515, two attempts
of one run of the Record test dependencies workflow:

- **Time recording adds.** The eight record shards took 252 to 407 seconds a
  job, the eight test shards of the same commit 116 to 258. The files' own
  times add up to 7,700 and 9,100 seconds in the two recordings, where
  `tests/timings.json` adds up to 4,800.
- **A normal run.** The test shards took as long as in the last three runs of
  main (108 to 260 seconds).
- **Map.** 1,153 test files, 24.0 MB, 4.1 MB gzipped. A test's record names a
  median of 135 files and about 170 functions.
- **Unknown.** 7 files: a browser was gone before it told all it ran (2, tests
  that kill Chrome), a page opened a window (3), Git data read (2, one of them
  also through io_uring), a name lookup by Chrome (1), and the recorder's own
  test (1). A file can have more than one reason.
- **`rulesPartial`.** 48 files. In 47 the phone page reloads itself once after
  it opens, because the test bridge reports another build, which a normal run
  does too. In 1, Chrome did not say which rules were used.
- **Two recordings compared** (`bun scripts/record/cli.ts compare`): 928
  function numbers differ in 71 files, of 1.4 million, and no file differs in
  whose load-time code ran: these are functions that work left to timers and
  the background. 52 CSS rules differ in 29 files: states such as hover and
  focus that last a moment. In the second recording
  `tests/phone-screens-browser.test.ts` did not pass: one of its tests asked
  for an element's style before the element was there.

## Naming the downloaded Timber

Those maps named `timber` in no record's `programs`, since CI downloads it into
`vendor/`, inside the project.

- `bun run test tests/record-parts.test.ts tests/record.test.ts`: 32 pass, 0
  fail.
- `bun run typecheck`: no errors.

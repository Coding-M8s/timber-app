# A file written all the time is read at most every 2 seconds (issue 1015)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the file viewer
module with a fake engine and clock, and the store over a real temporary
repository.

## Commands

- `bun run test tests/copy-on-select.test.ts tests/desktop-requests.test.ts tests/file-image-browser.test.ts tests/file-viewer-module.test.ts tests/file-viewer-parts.test.ts tests/file-viewer.test.tsx tests/focus-rings.test.ts tests/line-blame-browser.test.ts tests/markdown-tables-browser.test.ts tests/new-file-browser.test.ts tests/open-file-disk-format.test.ts tests/open-file-disk.test.tsx tests/outside-file-browser.test.ts tests/phone-edit-session.test.ts tests/phone-files-handlers.test.ts tests/phone-files-params.test.ts tests/phone-protocol.test.ts tests/store.test.ts tests/text-editor-browser.test.ts tests/text-editor-keyboard-browser.test.ts tests/file-changes.test.ts tests/refresh-policy.test.ts`
  (every test file that names `readFileStamp`, `FILE_CHECK_MILLISECONDS`,
  `watchShownFiles`, or the file viewer, plus two that use the disk check
  through the store): 361 pass, 0 fail, across 22 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the 4 changed files. One inherited complexity warning (`read`
  in `src/mainview/store/file-viewer.ts`) was there before.
- The new tests in `tests/file-viewer-module.test.ts` were run against the
  file viewer as it was before the change: the 100 ms writer, the change
  heard within 2 seconds, one file not holding back another, and the read's
  time in the back-off fail there, and pass with the change. With the waits
  after a read not called off (as a file leaves view, and on `stop`), the
  two tests of that fail.

## What the tests check

`tests/file-viewer-module.test.ts`, "a file written all the time (issue 1015)":

- A covered file written, with news, every 100 ms for 10 seconds is read
  at least five times, never two reads under 2 seconds apart, and its last
  change is read once its 2 seconds are up.
- A change heard 300 ms after a read is read exactly 2 seconds after that
  read, not at the 30 second check, and asks for no new watch.
- The first change after a quiet spell is read at once.
- A save here reads the file back at once, however soon after a check read it.
- A file that comes into view again reads at once; the wait of its earlier
  read is called off, so a change soon after is not read before the new
  read's own 2 seconds.
- `stop` calls off the wait after a read.
- An uncovered file written every 100 ms is read at most every 2 seconds.
- A file that waits does not hold back a change to another shown file.
- A read that takes 100 ms makes the news after the check wait 1 second.

The existing test of a change no watch told of now moves the clock 2
seconds before its second change, since a check read the file just before.

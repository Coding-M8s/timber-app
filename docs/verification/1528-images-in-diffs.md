# Images in diffs, before and after (issue 1528)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.10, Google Chrome
151, and WebKitGTK under `xvfb-run`.

## Commands

- `bun run test tests/diff-images.test.ts tests/diff-images-render.test.tsx tests/phone-diff-screens.test.tsx tests/phone-commit-screens.test.tsx tests/phone-diff-browser.test.ts tests/phone-commit-browser.test.ts tests/phone-history-browser.test.ts tests/phone-arena-browser.test.ts tests/phone-review-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-live-changes-browser.test.ts tests/phone-conflicts-browser.test.ts tests/changes-tab.test.tsx tests/diff-images-browser.test.ts tests/diff-edit-browser.test.ts tests/diff-split-browser.test.ts tests/diff-search-browser.test.ts tests/file-image-browser.test.ts`:
  187 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-contract/phone.test.ts tests/engine-drift.test.ts`
  and the Changes, mock, store, file, phone handler, theme, and stylesheet
  test files: 0 fail.
- `bun scripts/test-webkit.ts tests/diff-images-browser.test.ts`: 6 pass,
  0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:build`,
  `bun run check:fallow:quick`: no errors.
- `bun run check:audit`: no introduced issues.

## What the tests check

- `tests/diff-images.test.ts`, on a real temporary repository: each side of
  an unstaged, staged, staged-and-edited-again, base, untracked, added,
  deleted, and renamed picture; a staged picture before the first commit; a
  commit's pictures against its first parent, for the first commit and a
  merge; a picture over 20 MB; a link in place of a picture; an SVG and
  another binary; refusals for a file not on the list or not in the commit; a
  new version after a picture is written over; and the files, index, and refs
  the same before and after reading. Also the phone's 5 MB limit and the
  shapes a phone may send.
- `tests/diff-images-browser.test.ts`, on the mock engine: clicking a
  picture, Unified and Split, deleted, damaged, SVG, another binary, a
  picture written over, and a commit's diff tab.
- `tests/phone-diff-browser.test.ts`, over the real bridge: Before over
  After, a failed side read again, a picture written over, one over the
  phone's limit, and a commit's picture.

## Not covered

Merge conflicts, a rename with no change (it has no diff), a landing's
review diffs, and pictures kept in Git LFS (their diff is the pointer's
text) show as before. Not tried on macOS (see
[macOS gaps](../macos-gaps.md)), on Windows (issue 1610), or on a real phone.

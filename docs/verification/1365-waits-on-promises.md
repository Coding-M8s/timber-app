# `page.until` waits for a promise before testing it (issue 1365)

Run on Linux x64 (Pop!_OS 24.04) with Bun 1.4.5, Git 2.43.0, Google Chrome
151.0.7922.137, and WebKitGTK through webkit2gtk-driver 2.52.6:

- `bun run test tests/browser-wait-browser.test.ts` with the helper as it was:
  0 pass, 3 fail, on Chrome, and the same with `bun run test:webkit` on
  WebKit. A wait on `Promise.resolve(false)` passed, a wait on a promise that
  became true later did not wait, and a wait on a rejected promise passed.
- With the fix, `bun run test tests/browser-wait-browser.test.ts
  tests/copy-on-select-browser.test.ts tests/chops-panel-browser.test.ts
  tests/diff-split-browser.test.ts tests/webkit-tests.test.ts
  tests/webkit-driver.test.ts`: 76 pass, 0 fail.
- `bun run test:webkit tests/browser-wait-browser.test.ts
  tests/copy-on-select-browser.test.ts tests/chops-panel-browser.test.ts
  tests/diff-split-browser.test.ts`: 63 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no issues.

Those three waits passed here, but CI's first run failed one: copy on
select's "a drag over a diff's line copies it", with `"retries = 5" was
copied` never happening. The diff shows its lines before its language has
loaded, and coloring them replaces their text nodes, so coloring that landed
during the drag dropped the selection and nothing was copied. With the color
held back 1.5 s in a temporary edit of `DiffText.tsx`, and the button released
after it came, the same error showed. The test now waits for a colored line
before it drags; with the color held back it passes, and with the app as it is
`tests/copy-on-select-browser.test.ts` gave 28 pass, 0 fail, three times on
Chrome and once on WebKit. The other two waits hid no fault. The app dropping the selection is issue 1377.

The same CI run failed once in `tests/engine-contract/bun.test.ts`, which this
change does not touch: Git's `.git/objects/maintenance.lock` came and went
during a check that a read changes nothing. The file gave 142 pass, 0 fail
here.

Other waits on a promise were looked for with a throwaway script over the
tests' syntax trees: every `until` and `untilTrue` call, and each helper that
passes its first argument on to one (3753 calls), with the constants and
helpers put into each expression, matched against promise syntax and the names
of asynchronous methods in `src/` and `tests/support/`. Reading the 31 matches
left only the three the issue names. The search reads text, so it can miss
one; CI runs every browser test on Chrome with the fixed wait.

Not tried: Windows, macOS, and the full suite locally.

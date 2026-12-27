# Words dictated with the iPhone keyboard are typed once (issue 1359)

No real iPhone or Android phone was tried. The order of changes an iPhone's
dictation makes, as the tests replay it, is taken from documentation and from
WebKit's source, not recorded on a phone:
[WebKit 261764](https://bugs.webkit.org/show_bug.cgi?id=261764) (input events,
no composition), WebKit's `WebPageIOS.mm` (`replaceDictatedText`), and
[lem-app/lem pull request 630](https://github.com/lem-app/lem/pull/630).

Run on Linux x86_64 with Bun 1.4.5 and Chrome:

- `bun run test tests/phone-direct-typing-browser.test.ts tests/phone-direct-typing.test.ts tests/phone-direct-input.test.ts tests/phone-report-log.test.ts tests/phone-direct-screens.test.tsx tests/phone-report-browser.test.ts tests/phone-field-size-browser.test.ts tests/webkit-tests.test.ts tests/phone-appearance.test.ts tests/phone-terminal-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-terminal-input-browser.test.ts`:
  202 pass, 0 fail. After the review's last changes, with one test added:
  the same files, 203 pass, 0 fail.
- With `useFieldRules` put back to collapse every selection, the browser test
  "dictation that selects its words and inserts over them" failed: the terminal
  got "does this work?" a second time after "es this work?". With the change
  back it passed.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

The replay ran in Chrome only. CI does not run this browser file on WebKit
either: it is in the list of files not run there yet
(`tests/support/webkit-tests.ts`).

Not tried: a real phone, Safari, WebKit, Android keyboards, macOS, Windows, the
desktop build, and the full suite.

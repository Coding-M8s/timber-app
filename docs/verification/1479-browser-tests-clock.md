# Browser tests move the page's clock instead of sleeping (issue 1479)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.9, and Google Chrome 151.0.7922.137:

- `bun run test tests/{dialog-footer,phone-terminal-dictation,phone-terminal,phone-terminal-size,phone-terminal-input,phone-desktop-size,phone-actions,phone-arena,phone-chops,phone-clean-up,phone-conflicts,phone-field-size,phone-issue-writes,phone-issues,phone-workflows,phone-repositories}-browser.test.ts`: 159 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick` and `bunx --no-install fallow audit --base origin/main`: no issues.

Each file run alone, before and after, all tests passing both times:

| File | Before | After |
| --- | --- | --- |
| `dialog-footer` (12 tests) | 21.4 s | 3.9 s |
| `phone-terminal-dictation` (20 tests) | 66.4 s | 36.4 s |
| `phone-actions` (14 tests) | 32.4 s | 24.1 s |

That the changed checks of dictation still fail when the unwanted thing happens: each bug below was put into
`src/phone/` for one run of `tests/phone-terminal-dictation-browser.test.ts`, then taken out again.

| Bug put in | What failed |
| --- | --- |
| Dictated words typed a second time, 9 s later, by a timeout set from the effect | 7 tests, the first test among them, where the quiet time's own timeout sets the second one |
| A start that waits for the last end is not called off | 1 test: "a start still waiting never happens once the page is put away, or the screen is left" |
| An end that arrives after the abort starts listening again | 10 tests, "an end that arrives late, after the abort, does not start listening again" among them |
| A result that arrives after the abort is kept | 2 tests, "Enter while listening sends the words once, and a result that arrives after it is dropped" among them |
| Listening starts again 2 s after the quiet time ends it | 2 tests: the first test, and "works ten times in a row" |

Not tried: macOS, Windows, a real phone, WebKit (none of these files runs on it), the full suite.

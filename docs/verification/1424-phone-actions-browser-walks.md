# The phone actions browser tests check only what needs a browser (issue 1424)

Run on Linux x64 (kernel 7.3.9) with Bun 1.4.5, Git 2.43.0, Timber 0.5.9, and
Google Chrome 151.0.7922.137.

## Time

`bun run test tests/phone-actions-browser.test.ts`, one run each, on the laptop
with other work going on:

- Before, at 50419878: 34 pass, 0 fail, 57.06 s.
- After: 14 pass, 0 fail, 24.95 s. After the review's four added checks:
  14 pass, 0 fail, 27.07 s. Half the earlier time is 28.53 s.

## Commands

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no dead code,
  complexity, or duplication. It warns that test cases went from 35, by its own
  count, to 14, which is this change.

Not tried: Windows, macOS, the full suite.

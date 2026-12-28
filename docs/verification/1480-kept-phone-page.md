# Phone browser tests share one page per file (issue 1480)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Google Chrome 151.0.7922.137:

- `bun run test tests/phone-shared-chrome-browser.test.ts tests/phone-actions-browser.test.ts tests/phone-plan-limits-browser.test.ts tests/phone-settings-gear-browser.test.ts`: 63 pass, 0 fail.
- Each of the 46 tests of `phone-actions`, `phone-plan-limits`, and `phone-settings-gear` run alone with `-t`: each 1 pass.
- The three files together with `--randomize --seed=1`, `--seed=2`, and `--seed=1480`: 46 pass each.
- With each of these taken out of the put-back in turn, `phone-shared-chrome` failed: clearing the origin's storage, clearing cookies, resetting the history, clearing session storage and `window.name`, and dropping a tab that was on two origins.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn, one static CRAP estimate on `openSharedTab` in `tests/support/browser.ts`, which the audit does not gate.

Time to open, load, and close one phone page, mean milliseconds of one run of each file:

| File | A new tab each test | The kept tab |
| --- | --- | --- |
| `phone-actions` | 250 | 215 |
| `phone-plan-limits` | 253 | 186 |
| `phone-settings-gear` | 254 | 215 |

The kept tab attaches and is set up sooner, but is put back in 34 to 46 ms where dropping a context takes 9 to 14 ms. Whole-file times on this machine, which had other work on it, varied more between runs than the saving: the best of four runs was 14.8 s before and 13.8 s after for `phone-actions`, 15.3 s and 13.7 s for `phone-plan-limits`, and 16.7 s and 16.8 s for `phone-settings-gear`. The gain is small, so the helper is not spread to other files.

After review, open, `resize`, and `turn` came to name the screen orientation the same way, so every phone page is affected. Run again after that:

- `bun run test tests/phone-shared-chrome-browser.test.ts tests/phone-actions-browser.test.ts tests/phone-plan-limits-browser.test.ts tests/phone-settings-gear-browser.test.ts tests/phone-report-browser.test.ts tests/phone-sideways-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-row-layout-browser.test.ts tests/phone-terminal-size-browser.test.ts`: 110 pass, 0 fail.

Not tried: Windows, macOS, the full suite.

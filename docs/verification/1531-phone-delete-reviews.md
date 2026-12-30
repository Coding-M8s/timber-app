# Phone: Clean up merged and Done can delete your own reviews (issue 1531)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, and Timber 0.5.10:

- `bun run test tests/phone-clean-up.test.tsx tests/phone-done-discard.test.tsx tests/phone-done-discard-taps.test.ts tests/phone-done-params.test.ts tests/phone-removal.test.ts tests/removals.test.ts tests/window-removals.test.ts tests/phone-bridge.test.ts tests/phone-action-screens.test.tsx tests/clean-up-reviews.test.tsx tests/done-review.test.tsx tests/done-dialog-parts.test.ts tests/done.test.ts tests/phone-clean-up-browser.test.ts tests/phone-actions-browser.test.ts tests/phone-protocol.test.ts tests/phone-field-size-browser.test.ts tests/clean-up-merged.test.tsx tests/clean-up-merged-group.test.tsx tests/clean-up-merged-browser.test.ts tests/done-dialog.test.tsx tests/done-background.test.tsx tests/done-dialog-browser.test.ts tests/engine-drift.test.ts tests/engine-contract/phone.test.ts`:
  775 pass, 0 fail. The browser tests ran in headless Chrome.
- `bun run test:change --quick`: 2074 pass, 0 fail in 135 files; 500 files left
  out. It ran before the last tests and comment edits.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:build`: built, no warning.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues. Two
  inherited complexity findings in `src/bun/done.ts` (`preview`, `apply`).

Seen in headless Chrome at 320px wide: the switch in the Clean up merged sheet
and in the Done sheet is at least 44px high, the page does not scroll sideways,
and turning it off asks for the previews again with `--keep-review`.

Not tried: the deletion of a real review on a review remote (the tests check the
flags the app asks Timber for, with the mock engine and stand-in results), a real
phone, macOS, Windows, and the full test suite.

# Issue 1339: the Plan limits sheet is easy to close, and the button says the 5-hour limit

Linux x86_64, Bun 1.4.5, Git 2.43.0, Timber 0.5.8, Google Chrome 151 (headless).

```
bun run test tests/phone-plan-limits-browser.test.ts tests/phone-plan-limits.test.ts tests/phone-settings-gear-browser.test.ts tests/phone-settings-gear.test.ts tests/phone-appearance.test.ts tests/theme.test.ts tests/webkit-tests.test.ts tests/settings-search-format.test.ts
bun run typecheck
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

128 tests passed. The typecheck, the quick check, and the audit passed.

In headless Chrome, at 320 by 568 and at 568 by 320, with six accounts: the X is
44 by 44px, whole on screen and on top, when the sheet opens, after a finger
scroll, and at the end of the list. A tap and a scroll inside leave the sheet
open. The X and a tap above the sheet close it. Closing over Settings and over
the Terminal leaves each as it was, and back still closes what is under.

The header's button says the fullest 5-hour window of the accounts, also with a
weekly window fuller (`tests/phone-plan-limits.test.ts`).

## Not checked

No iPhone was used. In Safari and in the home-screen app, a person still has to
check that the X stays in view while the sheet scrolls, upright and sideways,
that a tap outside and the back swipe close it, and that a tap or a scroll
inside does not, and that the header's number is the 5-hour one. Issue 1339
stays open until then.

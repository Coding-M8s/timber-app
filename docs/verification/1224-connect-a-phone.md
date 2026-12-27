# Connect a phone, on iPhone and Android (issue 1224)

**No real iPhone or Android phone was tried.** The phone page was run only in
headless Chrome, and the steps and drawings for iOS and Android were not
compared with their screens.

Run on Linux x64 with Bun 1.4.5, Git 2.43, and Google Chrome for Testing
159.0.8154.112:

- `bunx tsc --noEmit -p tsconfig.json` and `-p tsconfig.desktop.json`: no
  errors.
- `bun run check:audit`: exit 0; its related test files, 8406 pass, 0 fail.
  Fallow warns that `otherDialog` in `Dialogs.tsx`, already over its limit, has
  one more case.
- `bun run check:fallow:quick`: no dead code.
- `bun run test:screens:update tests/screens-settings-browser.test.ts`: only
  `tests/screens/settings-phone.png` changed, for the new "Connect a phone"
  group.
- `bun run test:webkit tests/connect-phone-browser.test.ts`: 1 pass.

After the review's fixes (an ask brought into view, Cancel while the computer
is read, a test with a device in the middle):

- `bun run test tests/connect-phone-browser.test.ts
  tests/connect-phone-dialog.test.tsx tests/phone-bridge.test.ts
  tests/phone-current-desktop.test.ts tests/phone-home-screen-browser.test.ts
  tests/phone-page-browser.test.ts tests/phone-screens-browser.test.ts
  tests/desktop-stylesheets.test.ts tests/theme.test.ts
  tests/phone-appearance.test.ts`: 324 pass, 0 fail.
- Both `tsc` runs: no errors. `bunx --no-install fallow audit --base
  origin/main`: warn, with nothing introduced but two advisory style findings
  (repeated CSS blocks).

After the first CI run (Welcome did not fit a 568 by 320 screen, a Settings
test still looked for the removed code, and `otherDialog` had one case too
many):

- `bun run test` on the 95 `tests/*browser*.test.ts*` files with phone,
  settings, palette, dialog, sidebar, or window in their names: 752 pass, 2
  fail, both in `tests/settings-phone-browser.test.ts`, which then passed, 2
  pass, once its last stale line was removed.

What the tests show about pairing, over the bridge on a real socket
(`tests/phone-bridge.test.ts`, `tests/phone-asks.test.ts`):

- Both sides compute the same six digits, and nothing is saved before Allow.
- With Connect a phone closed no phone can ask. An ask that was refused, timed
  out, or belongs to a closed dialog pairs nothing and cannot be answered
  again.
- A device in the middle, with its own key towards each side, gives the two
  screens different digits.
- A replayed hello lists nothing. Another key cannot take a waiting or paired
  phone's id. A removed phone is refused.
- One opening lets 10 phones ask and 3 wait, and a paired or scanning phone is
  not kept out.
- A paired phone cannot call the desktop's Allow.

And on the phone (`tests/phone-ask-engine.test.ts`): the page takes no `ready`,
and no welcome without a check, before its digits are on screen.

Seen by hand in screenshots from headless Chrome: the dialog with an ask, its
steps, "Not working?" and the away-from-home checks over the mock engine, and
the phone's Welcome and check screens against the real bridge.

Not tried: a real phone, Tailscale with a real tailnet from this dialog,
Windows, macOS, a packaged desktop build, and whether someone new to Timber can
set up both phones without help.

# The app's keys in the system keyring (issue 1154)

Run on Linux x64 (kernel 7.2.15) with Bun 1.4.5 for the tests and the Bun
1.4.4 that Electrobun 2.0.8 bundles for the built app. All keys were made up,
and no run touched the person's keyring or settings.

## What `Bun.secrets` does

Probed with Bun 1.4.4 and 1.4.5 on a private D-Bus session with a
`gnome-keyring` of its own in a throwaway home:

- With no D-Bus, every call throws `ERR_SECRETS_PLATFORM_ERROR`.
- Unlocked, a get of a missing entry answers null and a delete of one false.
- Locked, with the unlock prompt failing, a get answers null and a delete
  false, without an error, and a set throws "Cannot create an item in a locked
  collection".
- Inside the built dev app's main process, set, get, and delete worked.

## Tests

On the final tree:

- `bun run test tests/secret-store.test.ts tests/phone-pairing.test.ts tests/agent-keys.test.ts tests/slack-tokens.test.ts tests/slack-setup.test.ts tests/slack-socket.test.ts tests/phone-push.test.ts tests/phone-bridge.test.ts tests/uninstall.test.ts tests/uninstall-panel.test.tsx tests/app-identity.test.tsx tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/engine-drift.test.ts tests/agent-usage-key.test.ts tests/store.test.ts tests/settings-search-format.test.ts tests/changes-sections.test.tsx tests/settings-search-view.test.tsx tests/workflows-panel.test.tsx tests/screens-settings-browser.test.ts tests/settings-about-browser.test.ts tests/settings-search-browser.test.ts`:
  890 pass, 1 skip, 0 fail.
- `bun run test:desktop`: exit 0; its two files gave 2 and 3 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

Earlier, before the review's fixes, the 16 browser test files that open
Settings, About or the phone page were run: 193 pass, 2 fail, both from the new
group (its title list, and the kept image of Settings, About). The test and the
image were updated, and both files are in the run above.

## The built Linux app

The dev build, launched under `xvfb-run` with an empty home, its own D-Bus
session and keyring, and `TIMBER_PHONE_HOST=127.0.0.1`. The settings folder
was seeded with the three files as earlier versions write them: phone access
on with one paired phone, one agent key, one Slack workspace, and one
connected bot (7 secrets). A script then said hello as the paired phone.

| Run | Files afterwards | Keyring | The paired phone |
| --- | --- | --- | --- |
| First start, unlocked | 0 secrets in them, 7 entries listed | gives 7 of 7 | answered with a welcome |
| Restart | unchanged | gives 7 of 7 | answered with a welcome |
| Restart, keyring locked | unchanged | gives none | bridge off, with the reason in the log |
| Restart, unlocked | unchanged | gives 7 of 7 | answered with a welcome |
| No Secret Service (other folder, same seed) | unchanged from the seed | none | answered with a welcome |
| First start, keyring locked (other folder, same seed) | unchanged from the seed | gives none | answered with a welcome |

## Not tried

- macOS and Windows: not verified at all. On macOS, whether the Keychain asks
  again after an update of an unsigned build is not known. On Windows, the
  Credential Manager's size limit for a value and `persist: "local"` are not
  tried.
- Settings, About in the built app: its group was checked in the browser tests
  over the mock engine, and the request behind it in the contract tests.
- The unlock prompt on a real desktop, KWallet, and a real phone, agent key, or
  Slack workspace.
- The full test suite.

## After the first CI run

Two jobs failed, and both were run again after the fix:

- `test (4/5)`: the Saved keys group asked where the keys are only once it was
  scrolled into view, so in a window where it was below the fold it stayed at
  "Reading where the keys are." and the Settings button tests never saw About
  finish. It now asks when the section shows. The `settings-buttons-*` browser
  tests had not been run before the first push. `bun run test
  tests/settings-buttons*browser.test.ts`: 25 pass, 8 fail with the old panel,
  33 pass, 0 fail with the new one.
- `test-windows`: two of the new tests expected `/` in paths. Not run on
  Windows here: CI runs it.

Then every browser test file that opens Settings or uses a helper that does
(56 files), with `tests/secret-store.test.ts` and
`tests/app-identity.test.tsx`: 566 pass, 0 fail.

## After the Timber review, round 1

Rebased onto main, keeping both sides of `tests/engine-contract/engines.ts`.
Then, with Bun 1.4.5 on Linux x64:

- `bun run test tests/secret-store.test.ts`: 30 pass, 0 fail. With the store
  as it was before the review, 4 fail: a second copy's save during a move, one
  refused key, a failed rewrite, and the count of writes to a locked keyring.
- `bun run test` with `tests/secret-store.test.ts`, the phone pairing, push and
  bridge, agent key, Slack, uninstall, app identity, engine contract, engine
  drift, and store tests, and the Settings browser tests
  (`tests/screens-settings-browser.test.ts`,
  `tests/settings-about-browser.test.ts`,
  `tests/settings-buttons*browser.test.ts`): 876 pass, 1 skip, 0 fail. The test
  of a second copy's save was made stricter after this run, and its file was
  run again as above.
- `bun run test:desktop`: 2 and 3 pass, 0 fail. It has no keyring, so the
  window opening while a keyring is slow or asks to be unlocked was not tried
  in the built app.
- `bun run typecheck` and `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.

## Unlock keys

Asked for in the review of round 1: a locked keyring no longer needs a restart.
On Linux x64 with Bun 1.4.5:

- `bun run test` with the store, phone, agent key, Slack, uninstall, app
  identity, engine contract, drift and core, app store, bots panel, and
  Settings search tests: 971 pass, 1 skip, 0 fail.
- `bun run test tests/settings-*browser.test.ts tests/screens-settings-browser.test.ts tests/bots-browser.test.ts`:
  138 pass, 0 fail. `tests/settings-unlock-keys-browser.test.ts` is new.
- `bun run test:desktop`: 2 and 3 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- A real `gnome-keyring` on a private D-Bus session in a throwaway home, with
  made-up keys and a script over the app's own stores. With the collection
  locked, both files were not readable, and the ask made the keyring start the
  system's prompter, which could not open without a display. After the
  collection was unlocked, the next ask gave the keys back in the same process.

Not tried: answering the prompt on a real desktop, the button in the built app,
and macOS and Windows.

CI then failed `tests/webkit-tests.test.ts`: the new browser test was in
neither WebKit list. It is now in `NOT_ON_WEBKIT_YET`, since it lays the page
out 360 pixels wide. `bun run test tests/webkit-tests.test.ts tests/settings-unlock-keys-browser.test.ts`:
6 pass, 0 fail.

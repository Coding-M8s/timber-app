# Speech to text on the desktop (issue 922)

Run on a Fedora 44 laptop (Linux x86_64, AMD Ryzen 7 7840U) with Bun 1.4.5 and Git 2.56.1, Google Chrome 157 for the browser tests. Every command went through `one-check.sh`, with one worker (`--parallel=1`).

## A real clip in the built app

The development build (`bunx --no-install electrobun build --env=dev`, after the steps of `bun run build`) ran on a private X display (Xvnc) with every folder of its own in a temporary place. Its built interface was driven through the test control, which for this run had one more action, not committed, that runs a script in the page. The buttons pressed were the ones in Settings, Speech. The clip is the 3.85 second English test clip that comes with the model's repository, as 16 kHz mono samples.

- At first `speechStatus()` answered `off` with no model, no `speech` folder was there, and a clip failed with "Speech to text is off. Turn it on in Settings, Speech."
- After the switch, Download the model wrote `encoder.int8.onnx` only as a `.partial` file. Cancel the download left no partial file and the three files that were whole. Download again took 28 seconds, and the SHA-256 of all four files on disk matched the known ones.
- The clip gave "Ask not what your country can do for you, ask what you can do for your country." in 2.9 seconds with the model still to load, and in 0.22 seconds after that.
- A 60 second clip (the same words again and again, 2,560,000 characters of base64 from the window to the main process) gave 1,241 characters in 4.6 and 6.3 seconds in two runs. While it ran, `echo` was typed in a terminal of the app 171 times: the slowest answer took 49 ms.
- A 60 second clip cancelled after 0.7 seconds answered `cancelled`.
- `grep` for the words in every file of the app's folders found none, and neither did the app's own output.
- Remove the model deleted the whole `speech` folder.
- The app quit. The test's check for leftover processes named `dbus-launch` and `dbus-daemon`, which GTK started because the private folder has no session bus, and no speech engine.

`createSpeechEngine` with the built app's own Bun and its bundled `speech-worker.js`, in the usual session: the same words, the process in a systemd scope of its own (not the starting program's), core file size limit 0, and no process left after `stop()`.

An engine process ended by a crash (a clip of one millisecond, sent past the app's own check) left no core dump file with the `ulimit` wrapper: `coredumpctl` said `none`.

## Checks

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test tests/speech.test.ts tests/speech-service.test.ts tests/speech-model.test.ts tests/speech-engine.test.ts tests/engine-contract/mock.test.ts --parallel=1`: 96 pass, 1 skip, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/speech-section.test.tsx tests/store.test.ts tests/preferences.test.ts tests/engine-drift.test.ts --parallel=1`: 318 pass, 1 fail. The failure was `every preference in the table is read, compared, and written`: its changed value for `speechToText` was the default. After setting it to `true`, and a rebase onto issue 838, `tests/preferences.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/shell.test.ts`: 133 pass, 0 fail.
- `bun run test tests/engine-core.test.ts tests/shutdown.test.ts tests/app-identity.test.tsx tests/shell.test.ts tests/desktop-requests.test.ts --parallel=1`: 88 pass, 0 fail.
- `bun run test tests/settings-search-format.test.ts tests/settings-nav.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/desktop-stylesheets.test.ts --parallel=1`: 95 pass, 0 fail.
- `bun run test tests/phone-protocol.test.ts tests/phone-files-params.test.ts tests/uninstall.test.ts tests/kept-sessions.test.ts tests/no-agent-credentials.test.ts --parallel=1`: 71 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 20 pass, 0 fail. `settings-speech.png` is new; the other sections changed by the new entry in the list. The images of Speech and About were looked at.
- `bun run test tests/settings-search-browser.test.ts tests/button-look.test.ts tests/endless-animations.test.ts tests/dialog-dismiss.test.ts tests/multiplexers.test.ts --parallel=1`: 45 pass, 1 fail. The Settings search did not list the model's name, which the section shows. After adding it, `tests/settings-search-browser.test.ts tests/settings-search-format.test.ts tests/engine-contract/mock.test.ts tests/speech-section.test.tsx`: 93 pass, 1 skip, 0 fail.
- `bun run test tests/settings-buttons-browser.test.ts tests/settings-nav.test.ts tests/uninstall-panel.test.tsx tests/app-shell.test.tsx tests/speech-section.test.tsx --parallel=1`: 89 pass, 0 fail.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: warnings only.

## After the first CI run and the review

CI failed four tests. One was a real fault: the progress bar used a color that no theme defines (`tests/theme.test.ts`). The other three list the Settings sections or count the license cards (`tests/shortcuts-section.test.tsx`, `tests/phone-section.test.tsx`, `tests/settings-about-browser.test.ts`) and now include the new ones. From the review: a part left by a killed app is deleted at the next start, stopping the engine waits for a process already being ended, and a file that cannot be read is not deleted as wrong. The run in the built app above was before these changes.

- `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors.
- `bun run test tests/theme.test.ts tests/speech-model.test.ts tests/speech-service.test.ts tests/speech-engine.test.ts tests/shortcuts-section.test.tsx --parallel=1`: 95 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/desktop-stylesheets.test.ts tests/settings-nav.test.ts --parallel=1`: 147 pass, 0 fail.
- `bun run test tests/settings-about-browser.test.ts tests/phone-section.test.tsx tests/shortcuts-section.test.tsx tests/app-identity.test.tsx --parallel=1`: 67 pass, 1 fail, the count of cards; after correcting it, `tests/settings-about-browser.test.ts` alone passed.
- `bun run test tests/settings-phone-browser.test.ts tests/multiplexers.test.tsx tests/dialogs-parts.test.tsx tests/timber-executable.test.tsx --parallel=1`: 37 pass, 0 fail.

After a rebase onto issue 1110, whose conflicts were the lists of preferences in four test files and the image of Settings, Layout:

- `bun run typecheck`: no errors.
- `bun run test tests/editor.test.ts tests/open-in-editor.test.tsx tests/preferences.test.ts tests/shell.test.ts tests/speech-section.test.tsx --parallel=1`: 139 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 20 pass, 0 fail; only `tests/screens/settings-layout.png` changed.

CI then passed every test and failed Fallow on one test helper, `tests/support/pretend-speech-worker.ts`, which is now a table instead of branches. `bun run typecheck`: no errors. `bun run test tests/speech-engine.test.ts --parallel=1`: 0 fail.

After a rebase onto issue 1092, whose conflicts were lines added at the same places in `src/bun/engine-core.ts`, `src/bun/index.ts`, `tests/engine-contract/engines.ts`, and `tests/store.test.ts` (both sides kept):

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/store.test.ts tests/engine-core.test.ts tests/engine-drift.test.ts --parallel=1`: 0 fail.
- The comparison of the switch before and after a save became one function, `followSpeechSwitch`, to keep `afterPreferencesSaved` under the CRAP limit. Then `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors; `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/speech-section.test.tsx --parallel=1`: 0 fail.

## Not tried yet

- Windows and macOS: loading the engine, removing the model, and signing. Linux on arm64.
- A slow computer against the 90 second limit, and one that runs out of memory during a clip.
- A real voice through a microphone, and any language but English. Nothing in the app records yet.
- The full test suite, which CI runs.

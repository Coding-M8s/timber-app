# Dictation through the desktop (issue 829)

Run on Fedora 44, Linux x64, with Bun 1.4.5, Git 2.56.1, and Google Chrome 157.0.8103.78 :

- `bun run typecheck`: no errors.
- `bun run test tests/phone-clips.test.ts tests/phone-recording.test.ts tests/phone-desktop-dictation.test.ts tests/phone-dictation-rows.test.tsx tests/phone-dictation.test.ts --parallel=1`: 101 pass, 0 fail.
- `bun run test tests/phone-terminal-browser.test.ts -t "dictation" --parallel=1`: 23 pass, 0 fail: the browser's own dictation as before with the switch off, and dictation through the desktop with a pretend microphone and a pretend speech service on the real bridge.
- By hand, once: the built phone page on the real bridge in headless Chrome with `--use-fake-device-for-media-stream`, which plays beeps as the microphone. Three seconds of recording came to the bridge as a clip of 3.07 seconds with the beeps in it, and the pretend words landed in the field. So the real `AudioWorklet` recording runs in Chrome.
- After a rebase onto issue 1093: `bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:fallow:quick`: no errors. `bunx --no-install fallow audit --base origin/main`: its one finding of this change, a duplicate export, was renamed; the two others were there before.
- `bun run test tests/phone-protocol.test.ts tests/phone-bridge.test.ts tests/phone-socket-engine.test.ts tests/engine-drift.test.ts tests/phone-demo-engine.test.ts --parallel=1`: 315 pass, 1 fail, a list in `phone-socket-engine` that did not leave out the clip's calls. Fixed, and passed in the next line but one.
- `bun run test tests/engine-contract/bun.test.ts tests/speech-section.test.tsx tests/phone-appearance.test.ts tests/phone-rows.test.tsx tests/phone-dictation-rows.test.tsx --parallel=1`: 149 pass, 0 fail.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-clips.test.ts tests/phone-terminal-browser.test.ts tests/settings-search-format.test.ts tests/phone-files-params.test.ts --parallel=1`: 154 pass, 0 fail.
- `bun run test tests/phone-field-size-browser.test.ts --parallel=1`: 14 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 20 pass. Only `settings-speech.png` changed, for the switch's new hint, and was looked at.

Not tried yet: a real iPhone or Android phone, the Tailscale HTTPS address, a
real voice and a real room, Firefox, Safari, the real speech model with a clip
recorded on a phone, a built desktop app, Windows, macOS, and the full suite.

After CI's first run and the review:

- CI failed one test, `tests/phone-samples.test.ts`, whose list of methods read as bytes had no `clipPart`. Added.
- A microphone muted by a call now ends recording, and words that take over 20 seconds after a pause are kept and not sent. `src/phone/recorder.ts` got its own test with stand-ins for the browser's parts.
- `bun run typecheck`: no errors. `bun run test tests/phone-recorder.test.ts tests/phone-desktop-dictation.test.ts tests/phone-samples.test.ts --parallel=1`: 23 pass, 0 fail. `bun run test tests/phone-terminal-browser.test.ts -t "dictation" --parallel=1`: 24 pass, 0 fail. `bun run test tests/phone-samples.test.ts tests/phone-handlers.test.ts tests/engine-contract/mock.test.ts --parallel=1`: 82 pass, 1 skip, 0 fail.

# 0004: Can the app record the microphone, and which engine turns speech into text?

Status: decided (issue 835). In a small test app, not yet in Timber, the web
view recorded sound on Linux and Windows. On macOS the microphone opened,
but no sound was shown to come through. The engine is sherpa-onnx with the Parakeet TDT 0.6b v3 model, in a child
process. A spike on 2026-12-16; what was run, and the machines, are in
[the record](../verification/835-microphone-and-speech-to-text.md). No
product code came of it. The probes stay on the branch
`spike/835-speech-to-text`, which is never merged and is kept so this note
can point at it.

## The question

Timber has no voice input of its own. Two things were unknown: whether the
desktop window can record the microphone, and which speech engine runs on
the computer itself under Bun. The speech-to-text service (issue 922) and
phone dictation through it (issue 829) wait on the second.

## Why it is built in

The phone needs a service on the desktop: it sends a clip through the paired
bridge and gets the words back. An outside dictation tool types into the
focused window of the computer it runs on. It has no way to take a clip from
Timber's phone page or to answer it, and Timber could not say on the phone
why it is not working. So the service is part of the app, and the audio stays
between the person's own phone and computer.

## Recording in the window

A small Electrobun 2.0.6 app, the version Timber uses, loaded a page from
`views://mainview` in the system's web view and recorded a virtual
microphone, so no real microphone was recorded.

| | Linux, WebKitGTK 2.54.2 | Windows Server 2025, WebView2 158 | macOS 15.8, WKWebView |
| --- | --- | --- | --- |
| Where | a Fedora 44 laptop, hidden X display | a hosted runner | a hosted runner, arm64 |
| `getUserMedia` | works | works | opens; the runner's device was silent |
| 16 kHz mono samples from an `AudioWorklet` | yes, and the words were right | yes, with sound | yes, but only silence |
| Who asks | Electrobun's box | Electrobun's box, then Windows' own setting | macOS itself; Electrobun does not ask |

**The prompts.** On Linux and Windows Electrobun asks, not the web view:

- **Linux.** A box titled "Camera & Microphone Access" says "This page wants
  to access your camera and/or microphone", with Allow and Block, even when
  only the microphone is asked for. Timber cannot change its words.
  In Electrobun's source, closing it counts as Block.
- **Windows.** A box with the same title says "This page wants to access your
  microphone", with Yes and No. `build.win.autoGrantPermissions:
  ["microphone"]` in `electrobun.config.ts` skips it, which was seen to work.
  Windows then has microphone privacy settings of its own. As the runner
  came, the page got "NotAllowedError: Permission denied by system" even
  after Yes, until they were set to Allow. How they stand on a person's
  computer was not checked.
- **macOS.** Electrobun allows its own pages at once, and macOS asks. That
  question needs a reason in the app's `Info.plist`: giving
  `com.apple.security.device.microphone` and
  `com.apple.security.device.audio-input` a sentence, not `true`, in
  `build.mac.entitlements` wrote `NSMicrophoneUsageDescription`, once for
  each, so one of the two is likely enough. The question
  itself was not seen, because it did not appear on the runner. Timber
  has no macOS build today.

**The answer is kept in memory** for 24 hours, or until the app quits. So on
Linux, and on Windows without the setting in the config, the box comes back
at the first ask after every start. After a Block every ask fails at once
until the 24 hours pass or Timber is restarted. On Linux, where the box
cannot be skipped, a microphone button has to say that.

**Record samples, not a container.** On the Linux laptop
`MediaRecorder.isTypeSupported("audio/mp4")` said yes, `audio/mp4` was the
default, and the recording held 0 bytes. WebM with Opus worked, but then the
desktop needs a decoder. An `AudioContext` at 16 kHz with an `AudioWorklet`
gave samples the engine takes as they are, on all three.

**The fallback** where the window cannot record, such as a Linux without
the right GStreamer plugins: no microphone button on the desktop. Nothing
planned needs one. Issue 829 records on the phone, and issue 922 leaves a
desktop button out.

## The engine

**sherpa-onnx 2.0.4 with Parakeet TDT 0.6b v3, int8.**

| | |
| --- | --- |
| Engine | `sherpa-onnx-node`, a Node addon with prebuilt files: 36 MB unpacked on Linux x64, 25 MB on Windows x64, 37 MB on macOS arm64. Apache-2.0, with ONNX Runtime inside, MIT. Use 2.0 or newer: before it, the prebuilt files held espeak-ng, which is GPL. |
| Model | [sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8) at commit `47ae16ffe8296c615b38407145d645adf5f9e8c0`: 671,607,391 bytes in four files. |
| Model license | CC-BY-4.0, NVIDIA. It may be used and shipped, and needs credit. |
| Languages | 25 European ones, found by the model itself. |

The four files, for issue 922's checksum:

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `encoder.int8.onnx` | 653,312,901 | `269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8` |
| `decoder.int8.onnx` | 11,845,274 | `0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5` |
| `joiner.int8.onnx` | 6,355,277 | `cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98` |
| `tokens.txt` | 93,939 | `d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d` |

Fetch them from that commit, not from sherpa-onnx's `asr-models` release,
whose files are replaced in place, and which would need an unpacker.

### Measured

From the end of a 10-second clip to its text, on a GitHub hosted runner
(ubuntu-24.04, an Intel Xeon 6973P-C, 2 cores with 4 threads), 4 threads,
the median of 5. Cold runs the engine's own command-line program once, which
loads the model, with the files already in memory. Warm asks a child process
on Bun 1.4.4 that kept the model in the addon. That child took 1.7 s to load
v3 and 1.5 s for its first clip, so its cold time is about the program's.
Errors and silence are from the programs.

| Engine and model | On disk | Cold | Warm | Memory (MiB), warm | Errors, read speech | Errors, developer speech | Ten seconds of silence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Parakeet 0.6b v3** | 672 MB | 3.3 s | 1.7 s | 1031 | 3 of 166 | 5 of 101 | nothing |
| Parakeet 0.6b v2, English | 661 MB | 3.5 s | 1.6 s | 1020 | 3 | 9 | nothing |
| Parakeet 110m, English | 136 MB | 1.6 s | 0.7 s | 347 | 3 | 11 | nothing |
| Moonshine base, English | 141 MB | 1.5 s | 0.7 s | 361 | 2 | 12 | nothing |
| whisper.cpp, base | 148 MB | 1.2 s | not measured | 284, cold | 5 | 11 | "you" |
| whisper.cpp, base.en q5 | 60 MB | 1.9 s | not measured | 199, cold | 6 | 13 | "you" |
| whisper.cpp, small q5 | 190 MB | 6.5 s | not measured | 466, cold | 2 | 9 | "you" |

Errors are words wrong, added, or missing. The read speech is six clips from
LibriSpeech, one speaker each. The developer speech is five sentences in one
synthetic voice, so it compares the models and does not say how well any of
them hears a person. These are small samples: a gap of two or three words
means little. "Work tree" for "worktree" and "one line" for "oneline" count
two errors each, so the only word v3 truly lost is "regex". The silence is
pure zeros, not a quiet room.

### Why this one

- **Silence.** whisper.cpp wrote "you" for silence with every model tried.
  Phone dictation sends its words to an agent by itself after a pause, so an
  invented word is worse here than a slow one. whisper.cpp has a speech
  detector that may prevent it; that was not tried.
- **Developer words.** v3 made the fewest mistakes, and kept "TypeScript",
  "WebSocket", "SQLite", and "pull request". All of them heard "regex" as
  something else.
- **Languages.** Phone dictation uses the phone's language today. An English
  model would take that away from people who speak another one.
- **It can be shipped.** The addon loaded and transcribed under Bun 1.4.4 on
  Linux x64, Windows x64, and macOS arm64. whisper.cpp's newest numbered
  release, 1.9.6, has no files; its programs come from nightly tags, with
  no program for macOS.

The price is size: 672 MB to download and about 1 GB of memory while loaded.
If that is too much, Parakeet 110m is the one to take: same engine, same
code, a fifth of the size, more than twice as fast, English only.

## What it means for the service (issue 922)

- **A child process, not the main one or a Worker.** The addon's decode is
  one native call, so only ending its process cancels it or holds it to a
  time limit. A crash then costs one clip and no terminal session: the
  addon's text-to-speech side, which Timber does not need, did crash Bun
  during the spike. It runs on the app's own Bun
  (`process.execPath`) with a script beside the bundle, as the session host
  does. Unlike the session host, which outlives the app, it belongs to the
  app: killed to cancel, and ended when Timber quits.
- **Keep it for a while, then let it go.** Warm saves about half the time,
  and holds 1 GB. Start it at the first clip and end it after some minutes
  without one. How many is issue 922's choice.
- **The clip is 16 kHz, mono, 16-bit samples**, 320 KB for 10 seconds.
  No decoder is needed.
- **The addon goes in the app, the model does not.** The addon can be copied
  beside the bundle as node-pty is, but on every platform, not only Windows. It makes every update bigger, since an update is
  the whole bundle. The model is downloaded when the service is turned on.
- **Notices**: sherpa-onnx, ONNX Runtime, and NVIDIA's credit for the model
  go in `licenses/`, with those of the smaller libraries built into the addon,
  which were not listed here.

## What it means for phone voice (issues 461 and 829)

- **It does not need the desktop to record.** The phone's browser records, over
  the HTTPS address, as the button of issue 461 does now.
- **The phone makes the samples.** Phones disagree about containers as the
  desktops do, so the phone page uses an `AudioWorklet` and sends samples.
  This was not tried on a phone.
- **A clip crosses in parts.** A message holds at most 64 KB, so 10 seconds
  is 10 parts of 32 KB, as attached files go (`src/shared/phone/uploads.ts`).
  That time comes on top of the numbers above and was not measured.
- **No words while speaking.** This engine takes a whole clip, so the field
  fills once, after the person stops. Issue 461's button shows words as they
  are heard, and its quiet time starts when words stop coming. With this
  service the phone has to hear the pause itself, from the loudness of the
  samples, then send the clip, then the words.
- **An empty answer is normal.** The phone then sends nothing.

## Not known

- The addon inside a built Electrobun app was not tried here. Issue 922 tried
  it on Linux: see
  [its record](../verification/922-speech-to-text.md).
- A real microphone, a real person saying developer words, background noise,
  and any language but English.
- Timber's own window: the test app has the same Electrobun, page address,
  and web view, but not Timber's code.
- A Windows or Mac computer a person uses, and macOS' own question.
- The time to read the model from a cold disk at the first start.

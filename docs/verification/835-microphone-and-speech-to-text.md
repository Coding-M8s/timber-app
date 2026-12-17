# Microphone capture and speech-to-text spike (issue 835)

On the evening of 2026-12-16, US time; the hosted runs are stamped 2026-12-17
UTC. What it means is in
[decision 0004](../decisions/0004-microphone-and-speech-to-text.md). The
probes are on the branch `spike/835-speech-to-text` at `07368873`, under
`spike/835/`. The Windows and macOS runs are from earlier commits of that
branch, named in each run. The change itself is documentation, so no test file covers it.

## Recording in the window

The probe (`spike/835/mic`) is an Electrobun 2.0.6 app on Bun 1.4.4 that
loads `views://mainview/index.html`. It is not Timber.

**Linux x64**, Fedora 44, kernel 7.3.3, WebKitGTK 2.54.2, GStreamer 1.28.9,
PipeWire 1.6.11, on Xvnc with its own D-Bus and PipeWire and one virtual
microphone that played a LibriSpeech clip
(`run.sh allow <app> <clip.wav> <out> <harness>`, then `block`, in
`spike/835/harness`):

- The page is a secure context and has `navigator.mediaDevices`.
- Allow: the first ask answered with "Spike microphone" once the button was
  pressed; a second ask answered in 42 ms with no box.
- Block: "NotAllowedError: The request is not allowed by the user agent or
  the platform in the current context, possibly because the user denied
  permission." A second ask failed the same way in 2 ms, with no box.
- The 16 kHz samples, given to whisper.cpp's base model, came back as the
  clip's words, all of them.
- `MediaRecorder` alone for 4 seconds: 0 bytes with no type asked and with
  `audio/mp4`, 98,173 bytes of WebM with Opus.

**Windows x64**, GitHub's `windows-2025` runner, WebView2 158, with the
VB-Audio virtual cable as the sound device
([run](https://github.com/Coding-M8s/timber-app/actions/runs/49943225987)):

- With `autoGrantPermissions: ["microphone"]` no box came and the page
  recorded. Without it the box came, Yes was pressed, and the page recorded.
  The samples' peak was 0.20 both times, so there was sound.
- With no sound device: "NotFoundError: Requested device not found"
  ([run](https://github.com/Coding-M8s/timber-app/actions/runs/49942115351)).
- Before the runner's microphone privacy setting was set to Allow:
  "NotAllowedError: Permission denied by system", granted or asked
  ([run](https://github.com/Coding-M8s/timber-app/actions/runs/49942931401)).

**macOS arm64**, GitHub's `macos-15` runner, 15.8.3
([the first run above](https://github.com/Coding-M8s/timber-app/actions/runs/49942115351)):

- The built app's `Info.plist` had `NSMicrophoneUsageDescription`. The page
  got the runner's virtual device in 364 ms with no question seen, and 10.9
  seconds of samples whose peak was 0. Nothing was played into it, so this
  does not tell a silent device from macOS holding the sound back.

## The engine

- `sherpa-onnx-node` 2.0.4 with Parakeet v3 under Bun 1.4.4, in a child
  process (`spike/835/engine/hosted.ts`), gave the right words for the
  model's own English test clip on `windows-2025` (AMD EPYC 9V74) and
  `macos-15` (Apple M1, virtual)
  ([run](https://github.com/Coding-M8s/timber-app/actions/runs/49942115351)). On Linux x64 it also loaded in a Worker;
  transcribing was tried only in a child process.
- The speeds, memory, and errors in the decision are from
  `spike/835/engine/bench.ts` on `ubuntu-24.04`, an Intel Xeon 6973P-C
  with 2 cores and 4 threads
  ([run](https://github.com/Coding-M8s/timber-app/actions/runs/49943710226)).
  The five cold runs of Parakeet v3 took 3246 to 3335 ms, the five warm ones
  1420 to 1854 ms. The machine's load was the benchmark's own.
- The addon's text-to-speech crashed Bun 1.4.4 and 1.4.5 with a segmentation
  fault, for a voice model it found no phonemes for. Node 22 printed an error
  for the same call instead. Speech recognition did not crash.
- The benchmark used the `asr-models` archive. Its four model files have the
  same SHA-256 as those at the Hugging Face commit: the `.onnx` sums are the
  ones listed there, and `tokens.txt` was downloaded and summed.
- sherpa-onnx's changelog for 2.0 has "Remove espeak-ng and piper-phonemize
  from sherpa-onnx (#4055)", and the 2.0.4 Linux addon holds no espeak-ng
  names.

## Not tried

- The addon inside a built Electrobun app.
- A real microphone, a person's voice on developer words, and noise.
- Timber's own window, a Windows or Mac computer a person uses, and macOS'
  own question.
- A phone, and the time a clip takes to cross the bridge.
- Languages other than English, and whisper.cpp's speech detector.

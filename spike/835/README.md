# Spike code for issue 835

Throwaway. This branch is never merged; the result is the note
`docs/decisions/0004-microphone-and-speech-to-text.md` on main, which links
here. Nothing here holds models, engines, or recordings.

- `mic/`: a small Electrobun app whose page records the microphone.
- `harness/`: runs it on a hidden X display with its own PipeWire and one
  virtual microphone, and presses Allow or Block.
- `engine/`: `fetch.sh` gets the models and clips, `bench.ts` times them, and
  `resident.ts` is the child process that keeps a model loaded.
- `hosted-microphone.yml`: the microphone probe on hosted Windows and macOS.
- `.github/workflows/spike-835.yml`: the benchmark on a hosted Linux runner.

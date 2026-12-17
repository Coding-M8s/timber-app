#!/bin/bash
# Throwaway: models, engines, and clips into $1/dl, as bench.ts looks for them. Needs ffmpeg and uv.
set -eu
here=$(cd "$(dirname "$0")" && pwd); mkdir -p "$1/dl"/{models,whisper,clips,sherpa,tts}; cd "$1/dl"
S=https://github.com/k2-fsa/sherpa-onnx/releases/download
for m in nemo-parakeet-tdt-0.6b-v3-int8 nemo-parakeet-tdt-0.6b-v2-int8 nemo-parakeet_tdt_transducer_110m-en-36000-int8 moonshine-base-en-quantized-2026-02-27; do
  curl -sSfL "$S/asr-models/sherpa-onnx-$m.tar.bz2" | tar xj -C models
done
for m in ggml-base.bin ggml-small-q5_1.bin ggml-base.en-q5_1.bin; do curl -sSfL -o "models/$m" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$m"; done
curl -sSfL https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-x64.tar.gz | tar xz -C whisper
curl -sSfL "$S/v2.0.4/sherpa-onnx-v2.0.4-linux-x64-shared-no-tts.tar.bz2" | tar xj -C sherpa
curl -sSfL "$S/tts-models/vits-piper-en_US-lessac-medium.tar.bz2" | tar xj -C tts
python3 -I "$here/fetch-clips.py" "$PWD/clips"
ffmpeg -v error -y -f lavfi -i anullsrc=r=16000:cl=mono -t 10 -c:a pcm_s16le -bitexact clips/silence.wav
cp "$here/dev.json" clips/
python3 -I -c 'import json; [open(f"clips/{c["id"]}.txt","w").write(c["text"]+"\n") for c in json.load(open("clips/dev.json"))]'
for i in 0 1 2 3 4; do
  uvx --from piper-tts piper -m tts/vits-piper-en_US-lessac-medium/en_US-lessac-medium.onnx -f raw.wav < "clips/dev-$i.txt"
  ffmpeg -v error -y -i raw.wav -ar 16000 -ac 1 -bitexact "clips/dev-$i.wav"
done

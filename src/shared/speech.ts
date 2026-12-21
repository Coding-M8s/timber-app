/**
 * Turning a recorded clip into words on this computer (issue 922): the
 * model, what a clip may be, and where the service stands. Pure, so the main
 * process, the window, the mock engine, and later the phone say the same.
 * The engine and the model were picked in
 * docs/decisions/0004-microphone-and-speech-to-text.md.
 */

/** One file of the model, as it must be before it is used. */
export interface SpeechModelFile {
	name: string;
	bytes: number;
	sha256: string;
}

export interface SpeechModel {
	/** The folder it is kept in: the model and its commit, so another model or a newer one never mixes with it. */
	id: string;
	name: string;
	maker: string;
	license: string;
	languages: string;
	/** Where its files are, at one commit, whose files never change. */
	url: string;
	files: readonly SpeechModelFile[];
}

/** Parakeet TDT 0.6b v3 in int8, 671,607,391 bytes. Its credit is in licenses/parakeet.txt. */
export const SPEECH_MODEL: SpeechModel = {
	id: "parakeet-tdt-0.6b-v3-int8-47ae16ff",
	name: "Parakeet TDT 0.6b v3",
	maker: "NVIDIA",
	license: "CC-BY-4.0",
	languages: "25 European languages",
	url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/47ae16ffe8296c615b38407145d645adf5f9e8c0",
	files: [
		{ name: "tokens.txt", bytes: 93_939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
		{ name: "joiner.int8.onnx", bytes: 6_355_277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
		{ name: "decoder.int8.onnx", bytes: 11_845_274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
		{ name: "encoder.int8.onnx", bytes: 653_312_901, sha256: "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8" },
	],
};

/** What a whole model weighs, in bytes. */
export const modelBytes = (model: SpeechModel): number => model.files.reduce((total, file) => total + file.bytes, 0);

/** A clip is mono, 16-bit little endian samples at this rate, with no header. */
export const SPEECH_SAMPLE_RATE = 16_000;
const BYTES_PER_SECOND = SPEECH_SAMPLE_RATE * 2;
/** The longest clip. Memory grows with a clip's length: a minute takes about 1.9 GB while it is read, two take 2.7 GB. */
export const MAX_CLIP_SECONDS = 60;
export const MAX_CLIP_BYTES = MAX_CLIP_SECONDS * BYTES_PER_SECOND;
/** Shorter than a tenth of a second holds no word, and a few samples alone stop the engine's process. */
export const MIN_CLIP_BYTES = BYTES_PER_SECOND / 10;

/**
 * Where turning speech into text stands. `model` says whether the model is on
 * disk, so it can be removed while the service is off.
 * - `engine-missing`: this build has no engine for the machine.
 * - `download`: the last download failed; nothing of the failed file was kept.
 * - `engine`: the model did not load for the last clip. The next clip tries again. A clip the loaded engine could not read fails alone.
 */
export type SpeechStatus =
	| { kind: "off"; model: boolean }
	| { kind: "model-missing" }
	| { kind: "downloading"; received: number; total: number }
	| { kind: "ready" }
	| { kind: "failed"; stage: "engine-missing" | "download" | "engine"; message: string; model: boolean };

/** How much of a download came, in whole percent. */
export function downloadPercent(received: number, total: number): number {
	return total <= 0 ? 0 : Math.min(100, Math.floor((received / total) * 100));
}

/** Why no clip can be turned into words now, for a person to read, or null when one can. */
export function whyNoSpeech(status: SpeechStatus): string | null {
	switch (status.kind) {
		case "off": return "Speech to text is off. Turn it on in Settings, Speech.";
		case "model-missing": return "The speech model is not downloaded. Download it in Settings, Speech.";
		case "downloading": return `The speech model is still downloading (${downloadPercent(status.received, status.total)}%).`;
		case "ready": return null;
		case "failed": return status.message;
	}
}

/** One clip to turn into words. `id` is the asker's own, to cancel it by. */
export interface TranscribeRequest {
	id: string;
	/** The clip's samples (see `SPEECH_SAMPLE_RATE`), in base64. */
	audio: string;
}

/** What came of a clip. No words at all is a normal answer: nobody spoke. */
export type TranscribeResult =
	| { outcome: "words"; text: string }
	| { outcome: "cancelled" }
	| { outcome: "failed"; message: string };

/** How many bytes a base64 text stands for. */
export function clipBytes(audio: string): number {
	const padding = audio.endsWith("==") ? 2 : audio.endsWith("=") ? 1 : 0;
	return Math.floor(audio.length / 4) * 3 - padding;
}

/** Why a clip is refused before the engine sees it, or null. The length is checked first, so a huge text is never read. */
export function clipProblem(audio: unknown): string | null {
	if (typeof audio !== "string") return "The clip could not be read.";
	if (audio.length > Math.ceil(MAX_CLIP_BYTES / 3) * 4 || clipBytes(audio) > MAX_CLIP_BYTES) return `The clip is longer than ${MAX_CLIP_SECONDS} seconds. Record a shorter one.`;
	const readable = audio.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(audio) && clipBytes(audio) % 2 === 0;
	return readable ? null : "The clip could not be read.";
}

/**
 * The speech engine as a program (issue 922): `bun speech-worker.js <model folder> <threads>`
 * loads the model once and turns clips into words until its input ends. The
 * app starts and ends it (see ./speech-engine.ts); nothing here loads
 * Electrobun, so the installed app's own Bun runs it.
 *
 * A clip comes on standard input as four bytes of length, little endian, and
 * then its samples. Each answer is one line of JSON on standard output. The
 * audio and the words go nowhere else: nothing is written to disk or logged.
 */
import { constants, setPriority } from "node:os";
import { join } from "node:path";
import { SPEECH_SAMPLE_RATE } from "../shared/speech";

/** One line of the worker's output. */
export type SpeechAnswer = { ready: true } | { text: string } | { failed: true };

/** Turns the samples of one clip into words. */
export type Recognize = (samples: Float32Array) => string;

/** The clips in a stream of bytes, however the pipe cut it up. A clip whose end never came is dropped. */
export async function* clipsIn(input: AsyncIterable<Uint8Array>): AsyncGenerator<Buffer> {
	let held: Buffer = Buffer.alloc(0);
	for await (const part of input) {
		held = Buffer.concat([held, part]);
		while (held.length >= 4) {
			const end = 4 + held.readUInt32LE(0);
			if (held.length < end) break;
			yield held.subarray(4, end);
			held = held.subarray(end);
		}
	}
}

/** 16-bit little endian samples as the engine takes them, from -1 to 1. */
export function samplesOf(clip: Buffer): Float32Array {
	const samples = new Float32Array(Math.floor(clip.length / 2));
	for (let at = 0; at < samples.length; at += 1) samples[at] = clip.readInt16LE(at * 2) / 32768;
	return samples;
}

function answerTo(clip: Buffer, recognize: Recognize): SpeechAnswer {
	try {
		return { text: recognize(samplesOf(clip)) };
	} catch {
		// Not the error's own words, which nobody checked for what they hold.
		return { failed: true };
	}
}

/** Load the engine, say so, and answer each clip in turn until the input ends. An engine that does not load throws, so the program ends having said nothing. */
export async function serveClips(load: () => Recognize, input: AsyncIterable<Uint8Array>, say: (answer: SpeechAnswer) => void): Promise<void> {
	const recognize = load();
	say({ ready: true });
	for await (const clip of clipsIn(input)) say(answerTo(clip, recognize));
}

/** The part of sherpa-onnx the worker uses. The package has no types of its own. */
interface SpeechAddon {
	OfflineRecognizer: new (config: object) => {
		createStream(): { acceptWaveform(wave: { sampleRate: number; samples: Float32Array }): void };
		decode(stream: object): void;
		getResult(stream: object): { text: string };
	};
}

/** Load the model with sherpa-onnx, which stays outside the bundle, beside it (see electrobun.config.ts). */
function loadEngine(model: string, threads: number): Recognize {
	const { OfflineRecognizer } = require("sherpa-onnx-node") as SpeechAddon;
	const recognizer = new OfflineRecognizer({
		featConfig: { sampleRate: SPEECH_SAMPLE_RATE, featureDim: 80 },
		modelConfig: {
			transducer: { encoder: join(model, "encoder.int8.onnx"), decoder: join(model, "decoder.int8.onnx"), joiner: join(model, "joiner.int8.onnx") },
			tokens: join(model, "tokens.txt"),
			modelType: "nemo_transducer",
			numThreads: threads,
			provider: "cpu",
			debug: 0,
		},
	});
	return samples => {
		const stream = recognizer.createStream();
		stream.acceptWaveform({ sampleRate: SPEECH_SAMPLE_RATE, samples });
		recognizer.decode(stream);
		return recognizer.getResult(stream).text;
	};
}

/** Run the worker over this process's own input and output. */
async function main([model = "", threads = "1"]: readonly string[]): Promise<void> {
	try {
		// Behind the window and the terminals when the processor is busy.
		setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
	} catch {
		// It runs as it is.
	}
	await serveClips(() => loadEngine(model, Number(threads)), Bun.stdin.stream() as unknown as AsyncIterable<Uint8Array>, answer => void process.stdout.write(`${JSON.stringify(answer)}\n`));
}

if (import.meta.main) await main(process.argv.slice(2));

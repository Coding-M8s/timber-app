import { MAX_CLIP_BYTES, SPEECH_SAMPLE_RATE } from "../shared/speech";

/**
 * A recording as the clip the desktop's speech engine takes (issue 829):
 * mono, 16-bit little endian samples at 16 kHz. A phone records at its
 * microphone's own rate, and not every browser changes that, so it is done
 * here, for the whole recording at once.
 */

/** How many crossings of the filter's sinc are used on each side. More is sharper and slower. */
const CROSSINGS = 8;
/** The filter is worked out once at this many places between two crossings. */
const STEPS = 256;

/** A low-pass filter's right half, a sinc under a Hann window, so sound too high for the new rate does not come back as another. */
const FILTER = Float64Array.from({ length: CROSSINGS * STEPS + 1 }, (_, index) => {
	const x = index / STEPS;
	const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
	return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / CROSSINGS));
});

function joined(blocks: readonly Float32Array[]): Float32Array {
	const all = new Float32Array(blocks.reduce((total, block) => total + block.length, 0));
	let at = 0;
	for (const block of blocks) {
		all.set(block, at);
		at += block.length;
	}
	return all;
}

/** The sound at `center`, a place between samples, with what is above the filter's `width` left out. */
function soundAt(samples: Float32Array, center: number, width: number): number {
	const reach = CROSSINGS * width;
	const last = Math.min(samples.length - 1, Math.floor(center + reach));
	let sum = 0;
	let weights = 0;
	for (let index = Math.max(0, Math.ceil(center - reach)); index <= last; index += 1) {
		const weight = FILTER[Math.round((Math.abs(index - center) / width) * STEPS)]!;
		sum += samples[index]! * weight;
		weights += weight;
	}
	return weights === 0 ? 0 : sum / weights;
}

/** The recording as a clip, cut to the longest there may be. */
export function toClip(blocks: readonly Float32Array[], rate: number): Uint8Array {
	const samples = joined(blocks);
	const step = rate / SPEECH_SAMPLE_RATE;
	const length = Math.min(MAX_CLIP_BYTES / 2, Math.floor(samples.length / step));
	const clip = new DataView(new ArrayBuffer(length * 2));
	for (let index = 0; index < length; index += 1) {
		const sound = Math.max(-1, Math.min(1, soundAt(samples, index * step, Math.max(1, step))));
		clip.setInt16(index * 2, Math.round(sound * 32767), true);
	}
	return new Uint8Array(clip.buffer);
}

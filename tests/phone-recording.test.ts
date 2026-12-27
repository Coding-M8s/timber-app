import { describe, expect, test } from "bun:test";
import { MAX_CLIP_BYTES } from "../src/shared/speech";
import { toClip } from "../src/phone/clip";
import { createPauseListener } from "../src/phone/quiet";
import { recordingProblem } from "../src/phone/recorder";

/** A tone of `level` loudness for `seconds`. */
function tone(rate: number, seconds: number, level: number, pitch = 200): Float32Array {
	return Float32Array.from({ length: Math.round(rate * seconds) }, (_, index) => level * Math.SQRT2 * Math.sin((2 * Math.PI * pitch * index) / rate));
}

const join = (...blocks: Float32Array[]) => Float32Array.from(blocks.flatMap(block => [...block]));

/** Feeds the sound in blocks of 2048 and answers why and when, in seconds, listening ended. */
function heard(sound: Float32Array, rate = 48_000, times = { quiet: 2, first: 8, limit: 60 }) {
	const listener = createPauseListener(rate, times);
	for (let at = 0; at < sound.length; at += 2048) {
		const end = listener(sound.subarray(at, at + 2048));
		if (end !== null) return { end, at: Math.round(((at + 2048) / rate) * 10) / 10 };
	}
	return null;
}

const ROOM = 0.001;
const VOICE = 0.05;

describe("hearing the pause (issue 829)", () => {
	test("ends the quiet time after the voice does, at any rate", () => {
		for (const rate of [16_000, 44_100, 48_000]) {
			const { end, at } = heard(join(tone(rate, 1, ROOM), tone(rate, 2, VOICE), tone(rate, 5, ROOM)), rate)!;
			expect(end).toBe("quiet");
			expect(Math.abs(at - 5)).toBeLessThan(0.3);
		}
	});

	test("goes on over pauses shorter than the quiet time", () => {
		const talk = Array.from({ length: 4 }, () => [tone(48_000, 1, VOICE), tone(48_000, 1.5, ROOM)]).flat();
		expect(heard(join(tone(48_000, 0.5, ROOM), ...talk))).toBeNull();
	});

	test("with no voice it ends after the first wait, and a click is no voice", () => {
		expect(heard(tone(48_000, 9, ROOM))).toEqual({ end: "nothing", at: 8 });
		expect(heard(join(tone(48_000, 1, ROOM), tone(48_000, 0.02, 0.5), tone(48_000, 8, ROOM)))!.end).toBe("nothing");
		expect(heard(new Float32Array(48_000 * 9))!.end).toBe("nothing");
	});

	test("a voice is heard over a loud room, and the room itself is none", () => {
		const loud = 0.02;
		expect(heard(tone(48_000, 9, loud))!.end).toBe("nothing");
		expect(heard(join(tone(48_000, 1, loud), tone(48_000, 2, 0.2), tone(48_000, 3, loud)))!.end).toBe("quiet");
	});

	test("ends at the longest recording, however much is said", () => {
		const talk = Array.from({ length: 5 }, () => [tone(16_000, 1, VOICE), tone(16_000, 0.5, ROOM)]).flat();
		expect(heard(join(tone(16_000, 0.5, ROOM), ...talk), 16_000, { quiet: 2, first: 8, limit: 6 })).toEqual({ end: "limit", at: 6 });
	});
});

describe("the clip made of a recording (issue 829)", () => {
	const samplesOf = (clip: Uint8Array) => new Int16Array(clip.buffer);
	const loudness = (samples: Int16Array) => Math.sqrt(samples.reduce((sum, sample) => sum + (sample / 32767) ** 2, 0) / samples.length);

	test("is 16 kHz whatever the microphone's rate, with the sound as loud as it was", () => {
		for (const rate of [8000, 16_000, 44_100, 48_000]) {
			const samples = samplesOf(toClip([tone(rate, 0.5, 0.2), tone(rate, 0.5, 0.2)], rate));
			expect(Math.abs(samples.length - 16_000)).toBeLessThanOrEqual(1);
			expect(loudness(samples)).toBeCloseTo(0.2, 2);
		}
	});

	test("keeps a voice's pitch, and leaves out sound too high for it", () => {
		const kept = samplesOf(toClip([tone(48_000, 1, 0.2, 1000)], 48_000));
		const crossings = kept.reduce((count, sample, index) => count + (index > 0 && sample >= 0 !== kept[index - 1]! >= 0 ? 1 : 0), 0);
		expect(Math.abs(crossings - 2000)).toBeLessThanOrEqual(2);
		expect(loudness(samplesOf(toClip([tone(48_000, 1, 0.2, 12_000)], 48_000)))).toBeLessThan(0.005);
	});

	test("is cut to the longest clip, never past what a sample holds, and is empty for nothing", () => {
		expect(toClip([new Float32Array(16_000 * 61)], 16_000)).toHaveLength(MAX_CLIP_BYTES);
		expect([...samplesOf(toClip([Float32Array.of(2, 2, 2, 2)], 16_000))]).toEqual([32767, 32767, 32767, 32767]);
		expect(toClip([], 48_000)).toHaveLength(0);
	});
});

test("what the browser says of a microphone that did not open is read as the recognizer's codes", () => {
	const named = (name: string) => recordingProblem(Object.assign(new Error("x"), { name }));
	expect(["NotAllowedError", "SecurityError", "NotFoundError", "NotReadableError", "AbortError"].map(named)).toEqual(["not-allowed", "not-allowed", "audio-capture", "audio-capture", "AbortError"]);
	expect(recordingProblem(null)).toBe("");
});

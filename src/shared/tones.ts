import type { BundledSound } from "./sound-setting";

/**
 * The sounds that come with the app, made as small WAV files: 16-bit mono
 * PCM at TONE_SAMPLE_RATE. Pure. Each note fades in and out so there is no
 * click, and the loudest sample is TONE_PEAK of full scale, so they stay quiet.
 */
export const TONE_SAMPLE_RATE = 22050;
/** The loudest sample, as a share of full scale. */
export const TONE_PEAK = 0.3;

interface Note {
	/** When it starts, in seconds. */
	at: number;
	/** How long it lasts, in seconds, fade out included. */
	length: number;
	/** Pitch in hertz at the start. */
	frequency: number;
	/** Pitch in hertz at the end; the same as `frequency` when left out. */
	endFrequency?: number;
	/** Pitch in hertz halfway through, for a note that bends up and back down; a straight slide when left out. */
	middleFrequency?: number;
	/** How loud, before the whole sound is scaled to TONE_PEAK. */
	level: number;
	/** How fast it dies away: larger is shorter. */
	decay: number;
	/**
	 * How loud the partials above the note are, from the octave up: the first
	 * at twice the pitch, the next at three times, and so on. More of them make
	 * a brighter or buzzier sound.
	 */
	harmonics?: readonly number[];
}

/** Fade in over this long, so a note starts without a click. */
const ATTACK_SECONDS = 0.006;
/** Fade out over this long at the end of each note. */
const RELEASE_SECONDS = 0.03;

const NOTES: Record<BundledSound, { length: number; notes: Note[] }> = {
	// Two soft notes, a fourth apart, the second over the first.
	chime: {
		length: 0.55,
		notes: [
			{ at: 0, length: 0.4, frequency: 659.25, level: 1, decay: 7 },
			{ at: 0.13, length: 0.42, frequency: 880, level: 0.9, decay: 7 },
		],
	},
	// One short bright note.
	ping: {
		length: 0.3,
		notes: [{ at: 0, length: 0.3, frequency: 1318.5, level: 1, decay: 14, harmonics: [0.25] }],
	},
	// Two short low thumps, each falling in pitch.
	knock: {
		length: 0.32,
		notes: [
			{ at: 0, length: 0.1, frequency: 180, endFrequency: 110, level: 1, decay: 30, harmonics: [0.3] },
			{ at: 0.16, length: 0.1, frequency: 180, endFrequency: 110, level: 0.9, decay: 30, harmonics: [0.3] },
		],
	},
	// One rounded note with a long ring and a soft overtone.
	bell: {
		length: 0.58,
		notes: [{ at: 0, length: 0.58, frequency: 784, level: 1, decay: 5, harmonics: [0.15] }],
	},
	// One very short note that drops sharply in pitch.
	pop: {
		length: 0.12,
		notes: [{ at: 0, length: 0.12, frequency: 900, endFrequency: 300, level: 1, decay: 25 }],
	},
	// Three quick notes going up, like "done".
	rise: {
		length: 0.5,
		notes: [
			{ at: 0, length: 0.16, frequency: 523.25, level: 0.85, decay: 10 },
			{ at: 0.09, length: 0.16, frequency: 659.25, level: 0.9, decay: 10 },
			{ at: 0.18, length: 0.3, frequency: 783.99, level: 1, decay: 10 },
		],
	},
	// Two notes going down, like "needs you".
	fall: {
		length: 0.48,
		notes: [
			{ at: 0, length: 0.3, frequency: 783.99, level: 1, decay: 7, harmonics: [0.15] },
			{ at: 0.16, length: 0.32, frequency: 587.33, level: 0.9, decay: 7, harmonics: [0.15] },
		],
	},
	// Two very short high notes, close together.
	blip: {
		length: 0.13,
		notes: [
			{ at: 0, length: 0.05, frequency: 1760, level: 1, decay: 20 },
			{ at: 0.07, length: 0.05, frequency: 1760, level: 1, decay: 20 },
		],
	},
	// Two short yips that jump up and drop back.
	puppy: {
		length: 0.32,
		notes: [
			{ at: 0, length: 0.12, frequency: 900, middleFrequency: 1350, endFrequency: 750, level: 1, decay: 10, harmonics: [0.5, 0.3, 0.15] },
			{ at: 0.18, length: 0.12, frequency: 950, middleFrequency: 1400, endFrequency: 800, level: 0.9, decay: 10, harmonics: [0.5, 0.3, 0.15] },
		],
	},
	// One meow: a soft note that bends up and slides back down.
	cat: {
		length: 0.52,
		notes: [{ at: 0, length: 0.5, frequency: 520, middleFrequency: 820, endFrequency: 470, level: 1, decay: 2, harmonics: [0.6, 0.4, 0.25, 0.15] }],
	},
	// A sonar ping: one pure note that dies away fast, then a faint echo that lingers.
	sonar: {
		length: 0.48,
		notes: [
			{ at: 0, length: 0.2, frequency: 1000, endFrequency: 985, level: 1, decay: 21 },
			{ at: 0.18, length: 0.28, frequency: 985, endFrequency: 975, level: 0.13, decay: 8 },
		],
	},
};

/** How loud a note is `time` seconds after it started: a short fade in, a fall, and a fade to zero at its end. */
function envelope(note: Note, time: number): number {
	if (time < 0 || time >= note.length) return 0;
	const attack = time < ATTACK_SECONDS ? 0.5 - 0.5 * Math.cos((Math.PI * time) / ATTACK_SECONDS) : 1;
	const left = note.length - time;
	const release = left < RELEASE_SECONDS ? 0.5 - 0.5 * Math.cos((Math.PI * left) / RELEASE_SECONDS) : 1;
	return attack * release * Math.exp(-note.decay * time);
}

/**
 * A note's pitch `progress` of the way through it, from 0 to 1: a straight
 * slide from `frequency` to `endFrequency`, or through `middleFrequency` at
 * the halfway point when it has one.
 */
function pitchAt(note: Note, progress: number): number {
	const end = note.endFrequency ?? note.frequency;
	if (note.middleFrequency === undefined) return note.frequency + (end - note.frequency) * progress;
	return progress < 0.5
		? note.frequency + (note.middleFrequency - note.frequency) * (progress * 2)
		: note.middleFrequency + (end - note.middleFrequency) * (progress * 2 - 1);
}

/** The samples of one bundled sound, from -1 to 1, the loudest at TONE_PEAK. */
export function toneSamples(name: BundledSound): Float64Array {
	const { length, notes } = NOTES[name];
	const samples = new Float64Array(Math.round(length * TONE_SAMPLE_RATE));
	for (const note of notes) {
		let phase = 0;
		const first = Math.round(note.at * TONE_SAMPLE_RATE);
		const count = Math.round(note.length * TONE_SAMPLE_RATE);
		for (let index = 0; index < count && first + index < samples.length; index += 1) {
			const time = index / TONE_SAMPLE_RATE;
			// The phase follows the moving pitch so the wave stays smooth.
			phase += (2 * Math.PI * pitchAt(note, time / note.length)) / TONE_SAMPLE_RATE;
			let wave = Math.sin(phase);
			for (const [partial, level] of (note.harmonics ?? []).entries()) wave += level * Math.sin((partial + 2) * phase);
			samples[first + index]! += note.level * envelope(note, time) * wave;
		}
	}
	let loudest = 0;
	for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
	if (loudest > 0) for (let index = 0; index < samples.length; index += 1) samples[index] = (samples[index]! / loudest) * TONE_PEAK;
	return samples;
}

/** A WAV file of 16-bit mono PCM from samples between -1 and 1. */
export function wavFile(samples: ArrayLike<number>, sampleRate: number): Uint8Array {
	const dataLength = samples.length * 2;
	const bytes = new Uint8Array(44 + dataLength);
	const view = new DataView(bytes.buffer);
	const text = (offset: number, value: string) => {
		for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index);
	};
	text(0, "RIFF");
	view.setUint32(4, 36 + dataLength, true);
	text(8, "WAVE");
	text(12, "fmt ");
	view.setUint32(16, 16, true); // size of the format chunk
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, 1, true); // mono
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true); // bytes per second
	view.setUint16(32, 2, true); // bytes per frame
	view.setUint16(34, 16, true); // bits per sample
	text(36, "data");
	view.setUint32(40, dataLength, true);
	for (let index = 0; index < samples.length; index += 1) {
		const clamped = Math.max(-1, Math.min(1, samples[index]!));
		view.setInt16(44 + index * 2, Math.round(clamped * 32767), true);
	}
	return bytes;
}

/** One bundled sound as a WAV file. */
export function toneWav(name: BundledSound): Uint8Array {
	return wavFile(toneSamples(name), TONE_SAMPLE_RATE);
}

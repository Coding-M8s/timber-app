/**
 * Hearing when a person stops talking (issue 829, see docs/phone.md): the
 * desktop's speech engine takes a whole clip, so no words come while someone
 * speaks, and the phone has to find the pause itself, from how loud the
 * samples are. Time is counted in samples and not by a clock, so the same
 * samples always end at the same place.
 */

/** Why listening ends by itself: a pause after a voice, no voice at all, or the longest clip there may be. */
export type ListeningEnd = "quiet" | "nothing" | "limit";

export interface PauseTimes {
	/** The pause that ends listening, in seconds. */
	quiet: number;
	/** How long to wait for a voice, in seconds. */
	first: number;
	/** The longest recording, in seconds. */
	limit: number;
}

/** Loudness is measured over this long. */
const FRAME_SECONDS = 0.02;
/** The room is as loud as the quietest frame of this long: people pause for a moment within it, and a new noise counts as the room after it. */
const ROOM_FRAMES = 150;
/** A voice is this many times as loud as the room, */
const OVER_ROOM = 3;
/** and never less than this, where 1 is the loudest a sample can be. */
const LEAST_VOICE = 0.005;
/** So many loud frames in a row are a voice. Fewer are a click or a tap on the phone. */
const VOICE_FRAMES = 3;

/** Takes the samples as they come, and answers why listening ends, or null to go on. */
export function createPauseListener(rate: number, { quiet, first, limit }: PauseTimes): (block: Float32Array) => ListeningEnd | null {
	const frame = Math.max(1, Math.round(rate * FRAME_SECONDS));
	const recent: number[] = [];
	let energy = 0;
	let filled = 0;
	let frames = 0;
	let loud = 0;
	/** The last frame with a voice, or null before the first. */
	let voice: number | null = null;

	function endFrame(): void {
		const level = Math.sqrt(energy / frame);
		energy = 0;
		filled = 0;
		frames += 1;
		recent.push(level);
		if (recent.length > ROOM_FRAMES) recent.shift();
		loud = level > Math.max(LEAST_VOICE, Math.min(...recent) * OVER_ROOM) ? loud + 1 : 0;
		if (loud >= VOICE_FRAMES) voice = frames;
	}

	function ending(): ListeningEnd | null {
		const seconds = (count: number) => (count * frame) / rate;
		if (seconds(frames) >= limit) return "limit";
		if (voice === null) return seconds(frames) >= first ? "nothing" : null;
		return seconds(frames - voice) >= quiet ? "quiet" : null;
	}

	return block => {
		for (const sample of block) {
			energy += sample * sample;
			filled += 1;
			if (filled === frame) endFrame();
		}
		return ending();
	};
}

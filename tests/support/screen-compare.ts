import type { Pixels } from "./png";

/**
 * How a screenshot is compared with its kept image (issue 928): pixel by
 * pixel, with a tolerance for the faint differences of drawing text and edges
 * that another Chrome or machine makes. Pure, so it is tested without a window.
 */

export interface CompareTolerance {
	/** How far one channel of a pixel may move, out of 255, before the pixel counts as changed. */
	channel: number;
	/** How many changed pixels an image may have and still match. */
	pixels: number;
}

export interface Comparison {
	/** Whether the images are the same size and no more pixels changed than the tolerance allows. */
	matches: boolean;
	/** The pixels that changed, or every pixel of the larger image when the sizes differ. */
	changed: number;
	/** The kept image, faded, with each changed pixel in magenta; the current image when the sizes differ. */
	difference: Pixels;
	/** Why it does not match, in words for the test's failure; null when it matches. */
	reason: string | null;
}

/** A pixel's channel faded three quarters of the way to white, so the changed pixels stand out over it. */
const fade = (value: number) => 191 + (value >> 2);

/** Compare `now` with `kept`. */
export function compareImages(kept: Pixels, now: Pixels, tolerance: CompareTolerance): Comparison {
	if (kept.width !== now.width || kept.height !== now.height) {
		return {
			matches: false,
			changed: Math.max(kept.width * kept.height, now.width * now.height),
			difference: now,
			reason: `it is ${now.width} by ${now.height}, and the kept image ${kept.width} by ${kept.height}`,
		};
	}
	const difference = new Uint8Array(kept.data.length);
	let changed = 0;
	for (let at = 0; at < kept.data.length; at += 4) {
		let moved = false;
		for (let channel = 0; channel < 4; channel++) {
			if (Math.abs(kept.data[at + channel]! - now.data[at + channel]!) > tolerance.channel) moved = true;
		}
		if (moved) {
			changed += 1;
			difference.set([255, 0, 255, 255], at);
		} else {
			difference.set([fade(kept.data[at]!), fade(kept.data[at + 1]!), fade(kept.data[at + 2]!), 255], at);
		}
	}
	const matches = changed <= tolerance.pixels;
	return {
		matches,
		changed,
		difference: { width: kept.width, height: kept.height, data: difference },
		reason: matches ? null : `${changed} ${changed === 1 ? "pixel" : "pixels"} changed, more than the ${tolerance.pixels} allowed`,
	};
}

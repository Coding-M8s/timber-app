import { MAX_SIZE, MIN_SIZE } from "./text-size";

/**
 * A pinch on the Terminal screen that changes its text size (issue 954, see docs/phone.md), as plain decisions so they
 * are tested without a page. The part that hears the fingers is ./terminal-pinch.ts.
 */

/** How far, in pixels, two fingers come apart or together before they are a pinch and not two resting fingers. */
export const PINCH_SLOP = 8;

export interface Finger {
	clientX: number;
	clientY: number;
}

export const apart = (one: Finger, two: Finger): number => Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY);

/** The size while the fingers move, in tenths of a pixel: as many times `start` as they are further apart. A fit size under 8 is its own least. */
export function pinchSize(start: number, from: number, to: number): number {
	const size = start * to / Math.max(1, from);
	return Math.round(Math.min(MAX_SIZE, Math.max(Math.min(MIN_SIZE, start), size)) * 10) / 10;
}

/** The size a pinch leaves behind: whole pixels from 8 to 24, as the buttons make. Null when it ends at the size it began at, so a fit stays a fit. */
export function pinchedSize(start: number, end: number): number | null {
	const whole = Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(end)));
	return end === start || whole === start ? null : whole;
}

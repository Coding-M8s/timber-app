import { PRESS_SLOP, type Point } from "./terminal-select";

/**
 * One finger that scrolls the phone's terminal (issue 1160, see docs/phone.md), as plain decisions so they are tested
 * without a page. The part that hears the finger is ./terminal-swipe.ts, and what a program is told is in
 * ./terminal-wheel.ts. A distance is in pixels, above 0 toward the newest line or to the right.
 */

export type Axis = "x" | "y";

/** Which way a finger that went down at `from` swipes, once it is past the slop of a tap: it keeps to that way until it lifts. */
export function swipeAxis(from: Point, to: Point): Axis | null {
	const [x, y] = [Math.abs(to.x - from.x), Math.abs(to.y - from.y)];
	if (Math.hypot(x, y) <= PRESS_SLOP) return null;
	return x > y ? "x" : "y";
}

/** Where the terminal is: the history's line on top of xterm's screen, and how far the pane is scrolled over that screen. */
export interface ScrollPlace {
	line: number;
	top: number;
}

/** What it can scroll over: a row's height, the line at which the newest one shows, and the most the pane scrolls. */
export interface ScrollRoom {
	row: number;
	base: number;
	max: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/**
 * The place `by` pixels on. The history and the pane count as one long page: up in the history the pane holds the part of
 * a row that is scrolled past, so the text moves with the finger and not a row at a time.
 */
export function scrolledBy(place: ScrollPlace, by: number, { row, base, max }: ScrollRoom): ScrollPlace {
	if (!(row > 0)) return place;
	const at = clamp(place.line * row + place.top + by, 0, base * row + max);
	const line = Math.min(base, Math.floor(at / row + 1e-6));
	return { line, top: Math.max(0, at - line * row) };
}

/** The pane's place `by` pixels on when only it scrolls, and what of `by` it had no room for. */
export function paneBy(top: number, by: number, max: number): { top: number; left: number } {
	const next = clamp(top + by, 0, max);
	return { top: next, left: top + by - next };
}

/** Where the finger was, and when. */
export interface Sample {
	at: number;
	/** How far it had moved along its axis. */
	moved: number;
}

/** How long before the lift counts for the speed: a finger that rested longer lifts with none. */
const SPEED_MS = 100;

export const recentSamples = (samples: readonly Sample[], now: number): Sample[] => samples.filter(sample => now - sample.at <= SPEED_MS);

/** The finger's speed as it lifts, in pixels a millisecond. */
export function liftSpeed(samples: readonly Sample[], now: number): number {
	const recent = recentSamples(samples, now);
	const [first, last] = [recent[0], recent.at(-1)];
	if (first === undefined || last === undefined || last.at <= first.at) return 0;
	return (last.moved - first.moved) / (last.at - first.at);
}

/** How long a glide takes to slow to about a third of its speed, near an iPhone's own. */
const GLIDE_TAU_MS = 400;
/** Slower than this, in pixels a millisecond, a glide is over, and a lift starts none. */
const GLIDE_LEAST = 0.03;

export const glides = (speed: number): boolean => Math.abs(speed) >= GLIDE_LEAST;

/** How far a glide goes in `ms`, and its speed after. */
export function glideStep(speed: number, ms: number): { by: number; speed: number } {
	const next = speed * Math.exp(-ms / GLIDE_TAU_MS);
	return { by: (speed - next) * GLIDE_TAU_MS, speed: next };
}

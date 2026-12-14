/**
 * How much of the screen the phone's keyboard covers (issue 862, after issue 450), so the Terminal screen ends
 * above it and the field stays in sight. Pure, so it is tested without a window.
 */

/** What `window` and its `visualViewport` say. */
export interface ViewportReading {
	innerHeight: number;
	height: number;
	offsetTop: number;
	scale: number;
}

/** Above this the page is pinch zoomed. Chrome and Safari rest a little off 1. */
const ZOOMED = 1.01;

/** The layout's height less the visible part's. While pinch zoomed, `previous`: a zoom shrinks the visible part too and is no keyboard. */
export function keyboardInset(reading: ViewportReading, previous: number): number {
	if (reading.scale > ZOOMED) return previous;
	return Math.max(0, Math.round(reading.innerHeight - reading.height - reading.offsetTop));
}

/** Above this many pixels the keyboard is open: the stripes some phones keep above the home bar are not. */
const KEYBOARD_OPEN = 60;

export const keyboardIsOpen = (inset: number): boolean => inset > KEYBOARD_OPEN;

/** The Terminal screen's `data-keyboard` mark: "open" while the keyboard is open, none otherwise. */
export const keyboardMark = (inset: number): "open" | undefined => keyboardIsOpen(inset) ? "open" : undefined;

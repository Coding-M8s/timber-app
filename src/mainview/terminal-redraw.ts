/**
 * The way to a drawn terminal's redraw (issue 709) for what does not load
 * xterm, such as the palette. How a program is made to draw its whole screen
 * again is in src/shared/terminal-redraw.ts.
 */

const redraws = new Map<string, () => void>();

/** Let `redrawTerminal` reach a session's drawn terminal. Answers the function that lets go. */
export function onRedrawRequest(id: string, redraw: () => void): () => void {
	redraws.set(id, redraw);
	return () => {
		if (redraws.get(id) === redraw) redraws.delete(id);
	};
}

/** Have the session's program draw its whole screen again, as the palette's "Redraw terminal" does. Nothing for a session with no drawn terminal. */
export function redrawTerminal(id: string): void {
	redraws.get(id)?.();
}

/**
 * Making a full-screen program draw its whole screen again, by changing its
 * session's size by one row for a moment (issue 709). No key is sent: a
 * shell clears its screen on Ctrl+L, and other programs give keys their own
 * meaning.
 *
 * The size comes back only after a short wait. Sent back to back, the two
 * sizes reach the program before it reads either, so it reads the size it
 * had and draws nothing: Node and Bun only report a resize when the size
 * they read changed, and Claude Code and Codex then skip their redraw.
 */

/** How long the session keeps the smaller size, in milliseconds. Programs saw the change with 5 ms; this leaves room for a busy one. */
export const REDRAW_WAIT_MILLISECONDS = 100;

export interface RedrawNudgeOptions {
	/** The terminal's size now. Read again when the size comes back, so a fit meanwhile is kept. */
	size(): { cols: number; rows: number };
	/** Tell the session a size, as the store's `resizeTerminal` does. */
	resize(cols: number, rows: number): void;
	/** Run once after a wait. Answers a function that cancels it. */
	later(milliseconds: number, run: () => void): () => void;
}

export interface RedrawNudge {
	/** Change the size for a moment. Nothing while a change is under way. */
	nudge(): void;
	/** Drop a change under way without sending the size back, as when the session is gone. */
	dispose(): void;
}

export function createRedrawNudge({ size, resize, later }: RedrawNudgeOptions): RedrawNudge {
	let cancel: (() => void) | null = null;
	return {
		nudge() {
			if (cancel !== null) return;
			const { cols, rows } = size();
			resize(cols, rows > 1 ? rows - 1 : rows + 1);
			cancel = later(REDRAW_WAIT_MILLISECONDS, () => {
				cancel = null;
				const now = size();
				resize(now.cols, now.rows);
			});
		},
		dispose() {
			cancel?.();
			cancel = null;
		},
	};
}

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

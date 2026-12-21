import type { TerminalSession } from "./terminal";

/**
 * Making a full-screen program draw its whole screen again, by changing its
 * session's size by one row for a moment (issue 709). No key is sent: a
 * shell clears its screen on Ctrl+L, and other programs give keys their own
 * meaning.
 *
 * The size comes back only after a short wait. Sent back to back, the two
 * sizes reach the program before it reads either, so it reads the size it
 * had and draws nothing: Node and Bun only report a resize when the size
 * they read changed, and Claude Code and Codex then skip their redraw. A
 * fixed wait is not enough for a program held up for all of it, nor is the
 * time between a pane's shrinking and growing back, so a size comes back only
 * once the program drew for the one before it (issue 900).
 *
 * The window does this for a terminal it draws, and the main process for a
 * session a phone starts to follow (issue 1123).
 */

/** The least time the session keeps the smaller size, in milliseconds. Programs saw the change with 5 ms; this leaves room for a busy one. */
export const REDRAW_WAIT_MILLISECONDS = 100;

/** The most time a size is held back while the program shows no sign of having seen the one before it (issue 900). */
export const REDRAW_LIMIT_MILLISECONDS = 1000;

/** How long after a size was sent a program may still not have seen it. After that it is taken as seen, for one that shows no sign. */
export const UNSEEN_MILLISECONDS = 2000;

/**
 * What a program prints as it draws its screen again: an erase of the
 * screen, or, as Claude Code does outside full screen, of the first row from
 * the top left. Moving to the top left alone is no sign: Claude Code in full
 * screen starts every small change with it.
 */
const ERASE = /\x1b\[(?:[0-3]?J|H\x1b\[2K)/;
/** The most characters of an erase cut between two parts that are in the first one. */
const CUT_ERASE = 6;

/**
 * Whether output leaves the terminal on the alternate screen, which
 * full-screen programs such as vim, less, and htop draw on. They switch to it
 * with `CSI ? 1049 h` (or the older 1047 and 47) and back with `l`.
 */
export function leftInAlternateScreen(data: string): boolean {
	let on = -1;
	let off = -1;
	for (const mode of ["1049", "1047", "47"]) {
		on = Math.max(on, data.lastIndexOf(`\x1b[?${mode}h`));
		off = Math.max(off, data.lastIndexOf(`\x1b[?${mode}l`));
	}
	return on > off;
}

/**
 * Whether a drawn terminal changes its session's size for a moment after it
 * drew a part, so the program draws its whole screen again (issue 709). Only
 * after a part that starts the screen afresh: the session read once more, on
 * the first show, after more was kept off screen than the window holds, or
 * after the window fell behind. That text starts somewhere in the middle of
 * the output, so a full-screen program is drawn from half a picture. A part
 * that does not start afresh is the output as printed, and draws right.
 *
 * Full-screen means on the alternate screen, as vim, less, and htop are, or a
 * coding agent, which draws its whole screen in the normal one: an agent
 * session whose agent still runs, or an agent typed into a Terminal chip
 * (known on Linux only). A shell at its prompt is left alone: a size change
 * makes some shells print their prompt again. An empty read, as a session
 * that just started gives, has nothing to draw again.
 */
export function redrawsAfter(draw: { data: string; reset: boolean }, session: Pick<TerminalSession, "kind" | "state" | "endedAgent" | "typed"> | undefined): boolean {
	return draw.reset && draw.data !== "" && drawsWholeScreen(leftInAlternateScreen(draw.data), session);
}

/** Whether a session's program is a full-screen one, as `redrawsAfter` means it: `alternate` says that its terminal is on the alternate screen. */
export function drawsWholeScreen(alternate: boolean, session: Pick<TerminalSession, "kind" | "state" | "endedAgent" | "typed"> | undefined): boolean {
	// An ended session has no program to draw again.
	if (session?.state.kind === "exited") return false;
	if (alternate) return true;
	if (session === undefined) return false;
	return (session.kind === "agent" && session.endedAgent === undefined) || session.typed !== undefined;
}

interface Size {
	cols: number;
	rows: number;
}

const same = (one: Size | null, other: Size) => one?.cols === other.cols && one.rows === other.rows;

export interface PaneSizesOptions {
	/** The size the session should have now: the terminal's in its pane, or for the main process the pseudo terminal's own. */
	size(): Size;
	/** Give the session's program a size: through the store's `resizeTerminal` in the window, straight to the pseudo terminal in the main process. */
	resize(cols: number, rows: number): void;
	/** Whether the program draws its whole screen by itself (`drawsWholeScreen`). A shell does not. */
	wholeScreen(): boolean;
	/** Run once after a wait. Answers a function that cancels it. */
	later(milliseconds: number, run: () => void): () => void;
	/** Milliseconds, only compared. */
	now(): number;
}

/**
 * Tells a session its terminal's size. A full-screen program is not told
 * that a size came back before it showed that it saw it change (issue 900).
 * As a pane gets smaller, xterm drops the rows below the cursor, such as an
 * agent's status line, and as it grows back they are blank. A program too
 * busy to look in between finds its size as it was, takes its screen for
 * whole, and from then on draws only what changes.
 */
export interface PaneSizes {
	/** The terminal was fitted: tell the session its size, when it changed. */
	fitted(): void;
	/** Have the program draw its whole screen again, by one row fewer for a moment. Nothing while a size is held back. */
	nudge(): void;
	/** Whether a size is held back now. */
	holding(): boolean;
	/** The session printed `data`. */
	heard(data: string): void;
	/** Drop a size held back, as when the session is gone. */
	dispose(): void;
}

export function createPaneSizes({ size, resize, wholeScreen, later, now }: PaneSizesOptions): PaneSizes {
	/** The size last sent, when, and whether the program drew since. */
	let told: (Size & { at: number; drew: boolean }) | null = null;
	/** The size the program last drew for, as far as it showed. */
	let seen: Size | null = null;
	/** While the terminal's size is held back: whether its shortest wait is over, and what cancels the timer. */
	let held: { rested: boolean; cancel: () => void } | null = null;
	let tail = "";
	/** Whether the program may not have seen the size last sent. */
	const unseen = () => told !== null && !told.drew && now() - told.at < UNSEEN_MILLISECONDS;
	const tell = (next: Size) => {
		if (!unseen()) seen = told ?? next;
		told = { cols: next.cols, rows: next.rows, at: now(), drew: false };
		tail = "";
		resize(next.cols, next.rows);
	};
	const letGo = () => {
		held?.cancel();
		held = null;
		const own = size();
		// Fitted meanwhile to the very size it was told: xterm may have lost rows since the program drew for it.
		if (same(told, own)) return nudge();
		tell(own);
	};
	/** Hold the terminal's size back until the program drew for the one it was told, for `least` milliseconds at least. */
	const hold = (least: number) => {
		const wait = { rested: least === 0, cancel: () => {} };
		held = wait;
		const limit = () => {
			wait.cancel = later(REDRAW_LIMIT_MILLISECONDS - least, letGo);
		};
		if (wait.rested) return limit();
		wait.cancel = later(least, () => {
			wait.rested = true;
			if (told?.drew) letGo();
			else limit();
		});
	};
	function nudge() {
		if (held !== null) return;
		const { cols, rows } = size();
		tell({ cols, rows: rows > 1 ? rows - 1 : rows + 1 });
		hold(REDRAW_WAIT_MILLISECONDS);
	}
	return {
		fitted() {
			const own = size();
			if (held !== null || same(told, own)) return;
			if (unseen() && same(seen, own) && wholeScreen()) hold(0);
			else tell(own);
		},
		nudge,
		holding: () => held !== null,
		heard(data) {
			if (told === null || told.drew) return;
			const text = tail + data;
			tail = text.slice(-CUT_ERASE);
			told.drew = ERASE.test(text);
			if (told.drew && held?.rested) letGo();
		},
		dispose() {
			held?.cancel();
			held = null;
		},
	};
}

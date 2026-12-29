import type { Terminal } from "@xterm/xterm";
import type { Mirror } from "./mirror";
import type { Keep } from "./reflow";
import type { Place } from "./terminal-place";
import { goToLine } from "./terminal-scroll";

/**
 * What the Terminal screen's pane needs of a terminal whose lines are wrapped again (issue 1220): how far it scrolls
 * sideways, where a person reads, and which of the program's cells stands behind one on the page.
 */

interface WrappedPaneParts {
	mirror: Pick<Mirror, "columns" | "drawingAnew" | "toSource" | "toDisplay">;
	/** The program's own terminal, which is on no page. */
	program: Terminal;
	/** The terminal on the page. */
	shown: Terminal;
	scroller: HTMLElement;
	host: HTMLElement;
	screen(): Element;
	/** The host's padding, left and right together. */
	padding(): number;
	rowHeight(): number;
	/** The columns lines are wrapped at, or null for the desktop's rows as they are. */
	wrapAt(): number | null;
	/** What follows moves the pane, and is not the person's scroll. */
	hush(): void;
}

/** A line the person reads at: the program's cell it shows, its number on the page, and how far it stands below the pane's edge, in rows. */
export interface Reading {
	cell: Keep;
	line: number;
	viewport: number;
	below: number;
}

/**
 * `measure`, but its last answer while `held` says so. A pinch draws many text sizes: lines are wrapped anew once, as it
 * ends, not with each part of output meanwhile.
 */
export function heldWhile<T>(held: () => boolean, measure: () => T): () => T {
	let last: { value: T } | null = null;
	return () => {
		if (last === null || !held()) last = { value: measure() };
		return last.value;
	};
}

export function createWrappedPane({ mirror, program, shown, scroller, host, screen, padding, rowHeight, wrapAt, hush }: WrappedPaneParts) {
	/** Where the screen's first row is, in pixels from the top of the pane's content. */
	const screenTop = () => screen().getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

	return {
		/** The pane scrolls sideways only as far as there is something to see. With "Fit to width" all the desktop's columns show. */
		clip(): void {
			const columns = mirror.columns();
			const cell = screen().getBoundingClientRect().width / shown.cols;
			const width = wrapAt() === null || columns >= shown.cols ? "" : `${Math.max(scroller.clientWidth, Math.ceil(columns * cell) + padding())}px`;
			if (host.style.width === width) return;
			hush();
			host.style.width = width;
		},

		/** Whether any of the program's lines may be wrapped. */
		wraps: (): boolean => (wrapAt() ?? shown.cols) < shown.cols,

		/** The line at the top of a pane scrolled to `scrollTop`, or null for one that follows its last lines. Wrapping anew renumbers the lines, not the program's cells. */
		reading(scrollTop: number, following = false): Reading | null {
			// A display half drawn, as a resize may hear it, would name the program's first row: the draw keeps the line itself.
			if (following || mirror.drawingAnew()) return null;
			const over = (scrollTop - screenTop()) / rowHeight();
			const viewport = shown.buffer.active.viewportY;
			const top = viewport + Math.floor(over);
			// A line a wrap added may show no cell of the program's: the first one under it that does. A screen shorter than
			// the pane stands low in it (issue 1191), so `top` may be rows above the viewport.
			for (let line = Math.max(viewport, top); line < viewport + shown.rows; line += 1) {
				const cell = mirror.toSource({ row: line, col: 0 });
				if (cell !== null) return { cell, line, viewport, below: line - top - (over - Math.floor(over)) };
			}
			return null;
		},

		/** Brings the line read at back to where it stood, and answers the place that is now: `place` where nothing was renumbered. */
		readOn(reading: Reading | null, place: Place): Place {
			if (reading === null) return place;
			const { cell, line, viewport, below } = reading;
			const to = mirror.toDisplay(cell);
			if (to === null || (to.row === line && shown.buffer.active.viewportY === viewport)) return place;
			if (to.row < shown.buffer.active.viewportY || to.row >= shown.buffer.active.viewportY + shown.rows) goToLine(shown, Math.min(to.row, shown.buffer.active.baseY));
			return { following: false, top: screenTop() + (to.row - shown.buffer.active.viewportY - below) * rowHeight() };
		},

		/** A place to keep: a line of the history as the program's own row, which a new width does not renumber. */
		programSpot<Spot extends { line?: number } | null>(spot: Spot): Spot {
			if (spot?.line === undefined) return spot;
			const line = mirror.toSource({ row: spot.line, col: 0 })?.row;
			return line === undefined ? spot : { ...spot, line };
		},

		/** Back to the line of the history that shows a kept row of the program's, where a place has one. */
		goBack(row: number | undefined): void {
			if (row !== undefined) goToLine(shown, Math.min(mirror.toDisplay({ row, col: 0 })?.row ?? row, shown.buffer.active.baseY));
		},

		/** The cell of the program's screen behind a cell of the screen on the page. */
		programCell(col: number, row: number): { col: number; row: number } {
			const under = mirror.toSource({ row: shown.buffer.active.baseY + row, col });
			if (under === null) return { col, row: Math.min(row, program.rows - 1) };
			return { col: under.col, row: Math.max(0, under.row - program.buffer.active.baseY) };
		},
	};
}

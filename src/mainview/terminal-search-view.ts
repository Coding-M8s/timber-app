import type { IBufferRange, IDecoration, IDecorationOptions, IDisposable, IMarker, Terminal } from "@xterm/xterm";

/**
 * The terminal as xterm's search addon sees it (issue 1217). The addon copies
 * the lines it reads, forgets the copy only on a cursor move, a line feed, or a
 * resize, and searches again by itself. A program on the alternate screen
 * rewrites its rows in place and puts the cursor back, so the addon would mark
 * the old rows again. Here the addon hears of nothing, so it never searches by
 * itself, and `forget` drops its copy.
 *
 * On the alternate screen the addon's selection is only kept here, not made:
 * xterm draws a selection a frame after the text, so the current match would
 * trail a redraw, and clearing one ends a drag of the person's. The current
 * match's decoration is drawn over the others instead.
 *
 * Its marks there are also pinned to their rows. xterm's markers move and go
 * with their lines, and a decoration whose line the program erases or scrolls
 * away stays in xterm's list, which puts that out of order: later marks are
 * then not found, or not taken off.
 */
export interface SearchView {
	/** What the addon is activated on. */
	terminal: Terminal;
	/** Drop the addon's copy of the lines. */
	forget(): void;
	/** On the alternate screen, take a selection of this text as the current match, and leave nothing selected. */
	keep(text: string): void;
	/** Forget where the current match is. */
	release(): void;
	/** Take the marks of the alternate screen off the cells that no longer hold what they marked. */
	dropChanged(): void;
}

/** One row of a match's mark. A match wrapped over two rows has two, which share `pieces`. */
interface Mark {
	decoration: IDecoration;
	column: number;
	width: number;
	text: string;
	pieces: IDecoration[];
}

/** The end of a selection of `length` cells from `column` of `row`, as xterm computes it. */
export function selectionRange(column: number, row: number, length: number, cols: number): IBufferRange {
	const past = column + length;
	// Ending on the right edge, it does not take in the next row's start.
	const rows = past <= cols ? 0 : Math.ceil(past / cols) - 1;
	return { start: { x: column, y: row }, end: { x: past - rows * cols, y: row + rows } };
}

const quiet = (): IDisposable => ({ dispose() {} });

/** A marker that stays on its row whatever the program does there. The alternate screen has no scrollback to move it. */
const pinned = (line: number): IMarker => ({ id: -1, line, isDisposed: false, onDispose: quiet, dispose() {} });

export function createSearchView(terminal: Terminal, isCurrent: (color: string | undefined) => boolean): SearchView {
	const isAlternate = () => terminal.buffer.active.type === "alternate";
	const textAt = (line: number, column: number, width: number) => terminal.buffer.active.getLine(line)?.translateToString(false, column, column + width) ?? "";
	let forget = () => {};
	let kept: { column: number; row: number; length: number } | undefined;
	const marks = new Set<Mark>();
	let last: Mark | undefined;

	const record = (decoration: IDecoration, options: IDecorationOptions) => {
		const line = decoration.marker.line;
		const column = options.x ?? 0;
		const width = options.width ?? 1;
		// The second row of a wrapped match comes right after its first. Another mark can pass for one, and is then only taken off early.
		const goesOn = column === 0 && last !== undefined && last.column + last.width === terminal.cols && line === last.decoration.marker.line + 1;
		const pieces = goesOn ? last!.pieces : [];
		pieces.push(decoration);
		const mark = { decoration, column, width, text: textAt(line, column, width), pieces };
		marks.add(mark);
		decoration.onDispose(() => {
			marks.delete(mark);
			// Should xterm keep it in its list all the same, it marks no cell.
			Object.assign(options, { width: 0 });
		});
		last = mark;
	};
	const register = (options: IDecorationOptions) => {
		if (!isAlternate()) return terminal.registerDecoration(options);
		const current = isCurrent(options.backgroundColor) ? { layer: "top" as const } : {};
		const given: IDecorationOptions = { ...options, ...current, marker: pinned(options.marker.line) };
		const decoration = terminal.registerDecoration(given);
		if (decoration !== undefined) record(decoration, given);
		return decoration;
	};

	// Everything not named here is the terminal's own.
	const view: Terminal = Object.create(terminal, {
		onWriteParsed: { value: quiet },
		onResize: { value: quiet },
		onLineFeed: { value: quiet },
		// Only the addon's copy of the lines asks for this, to drop itself.
		onCursorMove: {
			value: (drop: () => void) => {
				forget = drop;
				return quiet();
			},
		},
		select: {
			value: (column: number, row: number, length: number) => {
				if (isAlternate()) kept = { column, row, length };
				else terminal.select(column, row, length);
			},
		},
		clearSelection: {
			value: () => {
				if (isAlternate()) kept = undefined;
				else terminal.clearSelection();
			},
		},
		getSelectionPosition: {
			value: () => {
				if (!isAlternate()) return terminal.getSelectionPosition();
				return kept && selectionRange(kept.column, kept.row, kept.length, terminal.cols);
			},
		},
		registerDecoration: { value: register },
	});

	return {
		terminal: view,
		forget: () => forget(),
		keep(text) {
			if (!isAlternate() || terminal.getSelection().toLowerCase() !== text.toLowerCase()) return;
			const at = terminal.getSelectionPosition();
			if (at === undefined) return;
			kept = { column: at.start.x, row: at.start.y, length: (at.end.y - at.start.y) * terminal.cols + at.end.x - at.start.x };
			terminal.clearSelection();
		},
		release() {
			kept = undefined;
		},
		dropChanged() {
			for (const mark of marks) {
				if (textAt(mark.decoration.marker.line, mark.column, mark.width) === mark.text) continue;
				for (const piece of mark.pieces) piece.dispose();
			}
		},
	};
}

/**
 * File paths in a terminal line, for opening them in the file viewer. Pure,
 * so it is tested without a terminal (see ./terminal-view.ts for the clicks).
 */

/** A file path found in a line: `start` and `end` are string indexes, `end` past the last character. */
export interface FoundPath {
	start: number;
	end: number;
	/** The path as written, without a `:line` or `:line:column` after it. */
	path: string;
	/** The line number written after the path, if any. */
	line: number | null;
	/** The column written after the line number, if any. */
	column: number | null;
}

/** A web address, which the URL links handle; a path inside one is not a file. */
const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/**
 * A path: folders and a name with an extension that starts with a letter,
 * such as `src/app.ts`, `./docs/plan.md`, `/home/me/x/notes.txt`, or
 * `README.md`, folders and names starting with a dot such as
 * `.superpowers/plan.md` too, then maybe `:12` or `:12:4`. A name alone needs its extension,
 * so plain words and version numbers such as `1.2.3` are not paths.
 */
const PATH = /(?:\.{1,2}\/|\/)?(?:\.?[\w@+-][\w.@+-]*\/)*\.?[\w@+-][\w.@+-]*\.[A-Za-z][\w-]*(?::(\d+)(?::(\d+))?)?/g;

/** Characters that may come before a path: not part of a word or another path. */
const BEFORE = /[\s"'`(<[{=,;]/;

export function findFilePaths(text: string): FoundPath[] {
	const urls: [number, number][] = [];
	for (const match of text.matchAll(URL)) urls.push([match.index, match.index + match[0].length]);
	const found: FoundPath[] = [];
	for (const match of text.matchAll(PATH)) {
		const start = match.index;
		const end = start + match[0].length;
		if (notAPath(text, start, end, match[0], urls)) continue;
		found.push(foundPath(start, end, match));
	}
	return found;
}

/**
 * Whether a match from `start` to `end` is not a file path: it follows part
 * of a word, sits inside one of the web addresses `urls`, or is an email
 * address or a package name.
 */
export function notAPath(text: string, start: number, end: number, written: string, urls: readonly [number, number][]): boolean {
	if (start > 0 && !BEFORE.test(text.charAt(start - 1))) return true;
	if (urls.some(([from, to]) => start < to && end > from)) return true;
	// An email address or a package name such as `user@host.com` is not a file.
	return written.includes("@") && !written.includes("/");
}

/** A path match as found: the path without its `:line:column`, and the line and column as numbers. */
export function foundPath(start: number, end: number, match: RegExpMatchArray): FoundPath {
	const colon = match[0].search(/:\d/);
	const path = colon === -1 ? match[0] : match[0].slice(0, colon);
	return { start, end, path, line: match[1] === undefined ? null : Number(match[1]), column: match[2] === undefined ? null : Number(match[2]) };
}

/** Where a found path asks the file to open, for `openFile`: its line and column, or nothing without a line. */
export function placeOf(found: Pick<FoundPath, "line" | "column">): { line: number; column: number | null } | undefined {
	return found.line === null ? undefined : { line: found.line, column: found.column };
}

/** One cell of a terminal row: its characters, empty for the second half of a wide one, and its width. */
export interface Cell {
	chars: string;
	width: number;
}

/** One row of a terminal: its cells, and whether the terminal wrapped the row above onto it (xterm's `isWrapped`). */
export interface TerminalRow {
	cells: readonly Cell[];
	wrapped: boolean;
}

/** Where a character of a joined line is drawn: its row, as the rows were given, and the column it starts in, from 1. */
export interface CellPlace {
	row: number;
	column: number;
}

/** A line read across rows as text, with the place of each character of the text, and one more for the end. */
export interface JoinedRows {
	text: string;
	places: CellPlace[];
}

const blank = (cell: Cell) => cell.chars === "" || cell.chars === " ";

/** Whether a row's text runs into its last column, as a program that breaks its own lines leaves a word it cut. */
export function filledToEnd(cells: readonly Cell[]): boolean {
	for (let index = cells.length - 1; index >= 0; index--) {
		const cell = cells[index]!;
		// The second half of a wide character: the character itself is before it.
		if (cell.width === 0) continue;
		return !blank(cell);
	}
	return false;
}

/** How many cells at the start of a row are blank: its indent. */
function indentOf(cells: readonly Cell[]): number {
	let indent = 0;
	while (indent < cells.length && blank(cells[indent]!)) indent++;
	return indent;
}

/** Whether a cell is part of a run of characters with no space between them: the second half of a wide character is. */
const inRun = (cell: Cell) => cell.width === 0 || !blank(cell);

/** The run of characters with no space between them that ends a row: how many cells it takes, and its text. */
function endingRun(cells: readonly Cell[]): { cells: number; text: string } {
	let at = cells.length;
	while (at > 0 && inRun(cells[at - 1]!)) at--;
	return { cells: cells.length - at, text: cells.slice(at).map(cell => cell.chars).join("") };
}

/** The run of characters with no space between them that starts at `from`: how many cells it takes, and its text. */
function startingRun(cells: readonly Cell[], from: number): { cells: number; text: string } {
	let to = from;
	while (to < cells.length && inRun(cells[to]!)) to++;
	return { cells: to - from, text: cells.slice(from, to).map(cell => cell.chars).join("") };
}

/** Characters a path has. */
const PATH_CHARACTERS = /^[\w.@+~:/-]+$/;

/**
 * Whether the end of a row, `ending`, is the start of a path whose rest,
 * `rest`, starts the next row: after the last character that may come
 * before a path, such as a quote or a bracket, only characters a path has,
 * with a folder in it or the rest starting one.
 */
function pathPiece(ending: string, rest: string): boolean {
	const piece = ending.slice(Math.max(...[..."\"'`(<[{=,;"].map(opening => ending.lastIndexOf(opening))) + 1);
	return PATH_CHARACTERS.test(piece) && (piece.includes("/") || rest.startsWith("/"));
}

/**
 * Whether `row` goes on with the line of the row above: the terminal wrapped
 * it there, or a program broke a path itself, as agent CLIs do. A program
 * breaks a word only when it is longer than a row can hold, so the row above
 * must run into its last column with the start of a path (`pathPiece`),
 * and the word across the break, after the row's indent, must be longer
 * than the row has room for. A short path at the end of a full row and a
 * word on the next, and a rule or a box drawn across a row and what follows
 * it, stay apart.
 */
export function continuesAbove(above: Pick<TerminalRow, "cells">, row: TerminalRow): boolean {
	if (row.wrapped) return true;
	if (!filledToEnd(above.cells)) return false;
	const ending = endingRun(above.cells);
	const indent = indentOf(row.cells);
	const starting = startingRun(row.cells, indent);
	return pathPiece(ending.text, starting.text) && ending.cells + starting.cells > row.cells.length - indent;
}

/** At most this many rows above and below a row are read as part of its line, so a screen of full rows is not read whole. */
export const MAX_JOINED_ROWS = 8;

/** The first and last rows of the line that row `index` is part of, from `rowAt`, which gives nothing past the buffer. */
export function lineAround(rowAt: (index: number) => TerminalRow | undefined, index: number): { first: number; last: number } {
	let first = index;
	for (let row = rowAt(first); row !== undefined && first > index - MAX_JOINED_ROWS;) {
		const above = rowAt(first - 1);
		if (above === undefined || !continuesAbove(above, row)) break;
		first--;
		row = above;
	}
	let last = index;
	for (let row = rowAt(last); row !== undefined && last < index + MAX_JOINED_ROWS;) {
		const below = rowAt(last + 1);
		if (below === undefined || !continuesAbove(row, below)) break;
		last++;
		row = below;
	}
	return { first, last };
}

/** Where a row a program broke itself starts its part of the line: past its indent, as Claude Code's, which is not part of the line. */
function partStart(row: TerminalRow, first: boolean): number {
	return first || row.wrapped ? 0 : indentOf(row.cells);
}

/** Where a row's part of the line ends: before the empty cell a wide character left when it did not fit and went on to the next row. */
function partEnd(cells: readonly Cell[], from: number, nextWrapped: boolean): number {
	let to = cells.length;
	if (nextWrapped) while (to > from && cells[to - 1]!.chars === "" && cells[to - 1]!.width === 1) to--;
	return to;
}

/** The cells of a row that hold its part of a joined line, from `from` to before `to`. */
function cellRange(rows: readonly TerminalRow[], index: number): { from: number; to: number } {
	const row = rows[index]!;
	const from = partStart(row, index === 0);
	return { from, to: partEnd(row.cells, from, rows[index + 1]?.wrapped === true) };
}

/**
 * Rows that make one line, as `lineAround` finds them, as one text, with the
 * place each character of the text is drawn in, so a path found in the text
 * can be drawn under the right cells even after wide characters such as
 * emoji, and across rows. An empty cell reads as a space.
 */
export function joinRows(rows: readonly TerminalRow[]): JoinedRows {
	let text = "";
	const places: CellPlace[] = [];
	rows.forEach((row, index) => {
		const { from, to } = cellRange(rows, index);
		for (let column = from; column < to; column++) {
			const cell = row.cells[column]!;
			if (cell.width === 0) continue;
			const chars = cell.chars === "" ? " " : cell.chars;
			for (let offset = 0; offset < chars.length; offset++) places.push({ row: index, column: column + 1 });
			text += chars;
		}
	});
	const lastRow = Math.max(0, rows.length - 1);
	places.push({ row: lastRow, column: (rows[lastRow]?.cells.length ?? 0) + 1 });
	return { text, places };
}

/** A path found on a terminal row, with where it starts and ends in the buffer: rows from 1, as xterm counts them, and its first and last cells. */
export interface PathOnRow {
	found: FoundPath;
	start: { x: number; y: number };
	end: { x: number; y: number };
}

/**
 * The file paths on buffer row `index` (from 0), read with the rows that
 * continue its line above and below it, so a path that wraps onto the next
 * row is found whole, from whichever of its rows it is looked for.
 */
export function pathsOnRow(readRow: (index: number) => TerminalRow | undefined, index: number): PathOnRow[] {
	// Each row is read from the terminal once, though finding the line looks at most of them twice.
	const read = new Map<number, TerminalRow | undefined>();
	const rowAt = (at: number) => {
		if (!read.has(at)) read.set(at, readRow(at));
		return read.get(at);
	};
	if (rowAt(index) === undefined) return [];
	const { first, last } = lineAround(rowAt, index);
	const rows: TerminalRow[] = [];
	for (let row = first; row <= last; row++) rows.push(rowAt(row)!);
	const { text, places } = joinRows(rows);
	const onRow: PathOnRow[] = [];
	for (const found of findFilePaths(text)) {
		const start = places[found.start]!;
		const end = places[found.end - 1]!;
		if (start.row > index - first || end.row < index - first) continue;
		onRow.push({ found, start: { x: start.column, y: first + start.row + 1 }, end: { x: end.column, y: first + end.row + 1 } });
	}
	return onRow;
}

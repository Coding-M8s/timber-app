/**
 * The maths of selecting text in the phone's terminal (issue 810), as plain
 * functions so they are tested without a window. A cell is a column and a row
 * of xterm's whole buffer, scrollback included: row 0 is the oldest line.
 * Both ends of a selection are cells and both are inside it.
 */

/** How long a finger rests before it is a long press, in milliseconds. */
export const LONG_PRESS_MS = 450;
/** How far, in pixels, a resting finger may drift and still be a long press, or a tap. */
export const PRESS_SLOP = 10;
/** How near a pane's edge, in pixels, a finger starts scrolling it. */
export const EDGE_ZONE = 32;

export interface Cell {
	col: number;
	row: number;
}

/** Where xterm's screen is and what it shows now. Pixels are the page's. */
export interface Geometry {
	left: number;
	top: number;
	cellWidth: number;
	cellHeight: number;
	cols: number;
	/** The rows the screen shows. */
	rows: number;
	/** The buffer row the screen's first row is. */
	viewportY: number;
}

export interface Point {
	x: number;
	y: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The cell under a point, held to the screen: a point past an edge gives the cell at that edge. */
export function cellAt(point: Point, geometry: Geometry): Cell {
	const col = clamp(Math.floor((point.x - geometry.left) / geometry.cellWidth), 0, geometry.cols - 1);
	const row = clamp(Math.floor((point.y - geometry.top) / geometry.cellHeight), 0, geometry.rows - 1);
	return { col, row: geometry.viewportY + row };
}

/** Whether `a` comes before `b`. */
export const before = (a: Cell, b: Cell): boolean => a.row < b.row || (a.row === b.row && a.col < b.col);

/** The two ends in reading order, whichever way the handles were dragged. */
export function ordered(a: Cell, b: Cell): { start: Cell; end: Cell } {
	return before(b, a) ? { start: b, end: a } : { start: a, end: b };
}

/** What xterm's `select(column, row, length)` takes for the cells from `a` to `b`, both inside, across rows. */
export function selectArguments(a: Cell, b: Cell, cols: number): { column: number; row: number; length: number } {
	const { start, end } = ordered(a, b);
	return { column: start.col, row: start.row, length: (end.row - start.row) * cols + (end.col - start.col) + 1 };
}

/** The two ends after a finger that pressed on `word` drags to `cell`: the word stays inside, and the far end is the finger's. */
export function extendWord(word: { start: Cell; end: Cell }, cell: Cell): [Cell, Cell] {
	if (before(cell, word.start)) return [word.end, cell];
	return [word.start, before(cell, word.end) ? word.end : cell];
}

/** The middle of a cell, in the page's pixels. */
export const cellCentre = (cell: Cell, geometry: Geometry): Point => ({
	x: geometry.left + (cell.col + 0.5) * geometry.cellWidth,
	y: geometry.top + (cell.row - geometry.viewportY + 0.5) * geometry.cellHeight,
});

/**
 * Where a handle is drawn, in pixels from the screen's top left: the start handle at the left edge of its cell and
 * the end handle at the right edge of its cell, both under it. Null when the cell's row is not on screen.
 */
export function handlePoint(cell: Cell, which: "start" | "end", geometry: Geometry): Point | null {
	const row = cell.row - geometry.viewportY;
	if (row < 0 || row >= geometry.rows) return null;
	return { x: (cell.col + (which === "end" ? 1 : 0)) * geometry.cellWidth, y: (row + 1) * geometry.cellHeight };
}

/** The sides of a pane. */
export interface Sides {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Which way a finger at `point` pushes a pane to scroll: -1 up or left, 1 down or right, 0 not near an edge. */
export function edgeDirection(point: Point, pane: Sides, zone = EDGE_ZONE): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
	const side = (at: number, low: number, high: number) => (at < low + zone ? -1 : at > high - zone ? 1 : 0);
	return { x: side(point.x, pane.left, pane.right), y: side(point.y, pane.top, pane.bottom) };
}

/**
 * Which way a drag pushes a pane: like `edgeDirection`, but an edge only pushes once the finger has moved more than
 * `slop` toward it since the drag began (each axis and direction on its own), so a press that happens to be in the zone,
 * as on the first row, and then drifts along the row does not run away.
 */
export function pushDirection(from: Point, point: Point, pane: Sides, zone = EDGE_ZONE, slop = PRESS_SLOP): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
	const near = edgeDirection(point, pane, zone);
	const pushed = (way: -1 | 0 | 1, travelled: number): -1 | 0 | 1 => (way !== 0 && travelled * way > slop ? way : 0);
	return { x: pushed(near.x, point.x - from.x), y: pushed(near.y, point.y - from.y) };
}

/** Whether a point is inside a box, edges included. */
export const pointInBox = (point: Point, box: Sides): boolean => point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;

/** A finger on the pane as the lift reads it. */
export interface PressFacts {
	/** Past the slop, or joined by a second finger: neither a long press nor a tap. */
	dead: boolean;
	recognized: boolean;
	/** When it went down, in milliseconds. */
	at: number;
}

/** Whether a lift ends a tap on the pane while text is selected: quick, still, one finger, and not a long press. */
export const isTap = (press: PressFacts, now: number, selecting: boolean): boolean => !press.dead && !press.recognized && selecting && now - press.at < LONG_PRESS_MS;

/** What a mouse's left button went down on: where, the link there, and what a click does without one. */
export interface HeldClick {
	start: Point;
	link: TappedLink | null;
	tap: (() => void) | null;
}

/** A mouse click on the terminal (issue 1649): nothing when the pointer moved off, as a drag that selects does. */
export function actOnClick(held: HeldClick | null, at: Point, openLink: (link: TappedLink) => void): void {
	if (held === null || Math.hypot(at.x - held.start.x, at.y - held.start.y) > PRESS_SLOP) return;
	if (held.link !== null) openLink(held.link);
	else held.tap?.();
}

/**
 * Whether a lift is a tap that opens the link the finger went down on (issue 812) or, elsewhere, the keyboard (issue 949): quick, still, one finger, and nothing selected. A
 * lift the browser will not let the page stop is the end of a scroll.
 */
const isQuickTap = (press: PressFacts, now: number, selecting: boolean, cancelable: boolean): boolean => cancelable && !press.dead && !press.recognized && !selecting && now - press.at < LONG_PRESS_MS;

/** The link a touch that ends opens: the one it went down on, when the end is a lift, not a touch the browser took away. */
export const linkOfLift = (press: PressFacts & { link: TappedLink | null }, now: number, selecting: boolean, event: { type: string; cancelable: boolean }): TappedLink | null =>
	event.type === "touchend" && isQuickTap(press, now, selecting, event.cancelable) ? press.link : null;

/** What such a touch does where it went down on no link: null for nothing. */
export const tapOfLift = (press: PressFacts & { link: TappedLink | null; tap: (() => void) | null }, now: number, selecting: boolean, event: { type: string; cancelable: boolean }): (() => void) | null =>
	press.link === null && event.type === "touchend" && isQuickTap(press, now, selecting, event.cancelable) ? press.tap : null;

/** A link in the terminal: where it leads, and its text there, which for one a program marked can be anything. */
export interface TappedLink {
	address: string;
	shown: string;
}

/** How far from a link, in pixels, a finger still means it: under half a row at 12px, so a tap on the middle of the next row does not open it. */
export const LINK_REACH = 6;

/** The part of xterm's screen that shows in its scrolling pane: a link scrolled out of sight is not near a finger. */
export const shownPart = (screen: Sides, pane: Sides): Sides => ({
	left: Math.max(screen.left, pane.left),
	top: Math.max(screen.top, pane.top),
	right: Math.min(screen.right, pane.right),
	bottom: Math.min(screen.bottom, pane.bottom),
});

/** A touch this soon after the person's own scroll, in milliseconds, stops a pane that still glides: it is not a tap. */
export const GLIDE_MS = 100;

/**
 * The link at a point, or the only one within `LINK_REACH` of it. Two different links near a point with none under it
 * give null, so a tap between them opens neither. Only points inside `screen` are asked for.
 */
export function linkNear(point: Point, screen: Sides, linkAt: (point: Point) => TappedLink | null, reach = LINK_REACH): TappedLink | null {
	const ask = (at: Point) => (pointInBox(at, screen) ? linkAt(at) : null);
	const exact = ask(point);
	if (exact !== null) return exact;
	const around = [-reach, 0, reach].flatMap(y => [-reach, 0, reach].map(x => ({ x: point.x + x, y: point.y + y })));
	const found = around.map(ask).filter(link => link !== null);
	return new Set(found.map(link => link.address)).size === 1 ? found[0]! : null;
}

/**
 * Whether the touchend is swallowed. The mouse events Chrome makes of a lift would clear xterm's selection and focus
 * its field, so a recognized press and a tap that ends a selection swallow it (when the browser lets them).
 */
export const swallowsLift = (press: PressFacts, tap: boolean, cancelable: boolean): boolean => cancelable && (press.recognized || tap);

/** One cell as the word search reads it: its characters ("" when empty) and its width (0 for the second half of a wide character). */
export interface WordCell {
	chars: string;
	width: number;
}

/** One row of the buffer as the word search reads it. */
export interface WordRow {
	cells: readonly WordCell[];
	/** Whether the row continues the one above it, as a long line wrapped. */
	wrapped: boolean;
}

/** xterm's default word separators, and so the phone's: a space and ()[]{}',"` */
export const WORD_SEPARATORS = " ()[]{}',\"`";

/** How many rows a wrapped line is followed up or down, so one huge line cannot stall a press. */
const WRAP_LIMIT = 40;

const isGap = (cell: WordCell) => cell.chars === "" || cell.chars.trim() === "" || [...cell.chars].every(character => WORD_SEPARATORS.includes(character));

/** The column of the nearest cell on a row that is part of a word, or null. The left one wins a tie. */
function nearestWord(cells: readonly WordCell[], col: number): number | null {
	for (let distance = 0; distance < cells.length; distance += 1) {
		for (const at of [col - distance, col + distance]) {
			const cell = cells[at];
			if (cell !== undefined && cell.width !== 0 && !isGap(cell)) return at;
		}
	}
	return null;
}

/** The cells of the line a row belongs to, in reading order, across the rows it wrapped over. */
function lineAround(row: number, rowAt: (row: number) => WordRow | null): { cell: Cell; word: boolean; width: number }[] {
	let first = row;
	for (let steps = 0; steps < WRAP_LIMIT && rowAt(first)?.wrapped === true && rowAt(first - 1) !== null; steps += 1) first -= 1;
	const flat: { cell: Cell; word: boolean; width: number }[] = [];
	for (let at = first; at < first + 2 * WRAP_LIMIT; at += 1) {
		const line = rowAt(at);
		if (line === null || (at > first && !line.wrapped)) break;
		line.cells.forEach((cell, col) => flat.push({ cell: { col, row: at }, word: !isGap(cell) || cell.width === 0, width: cell.width }));
	}
	return flat;
}

/**
 * The word at a cell, as `{ start, end }`, or null. The word runs over rows that wrapped, holds a wide character
 * whole, and ends at xterm's separators. On a blank cell, or a separator, it is the nearest word on that row; with
 * none on the row there is no word.
 */
export function wordAt(cell: Cell, rowAt: (row: number) => WordRow | null): { start: Cell; end: Cell } | null {
	const own = rowAt(cell.row);
	if (own === null) return null;
	const col = nearestWord(own.cells, cell.col);
	if (col === null) return null;
	const flat = lineAround(cell.row, rowAt);
	const at = flat.findIndex(entry => entry.cell.row === cell.row && entry.cell.col === col);
	if (at < 0) return null;
	let low = at;
	let high = at;
	while (low > 0 && flat[low - 1]!.word) low -= 1;
	while (high < flat.length - 1 && flat[high + 1]!.word) high += 1;
	return { start: flat[low]!.cell, end: flat[high]!.cell };
}

/** What a buffer line gives the word search: its cells, which may be missing past the line's end. */
export interface BufferLine {
	isWrapped: boolean;
	getCell(col: number): { getChars(): string; getWidth(): number } | undefined;
}

/** A row of xterm's buffer, cell by cell, or null past the buffer's ends. */
export function rowOfLine(line: BufferLine | undefined, cols: number): WordRow | null {
	if (line === undefined) return null;
	const cells: WordCell[] = [];
	for (let col = 0; col < cols; col += 1) cells.push(wordCellOf(line.getCell(col)));
	return { cells, wrapped: line.isWrapped };
}

const wordCellOf = (cell: ReturnType<BufferLine["getCell"]>): WordCell => ({ chars: cell?.getChars() ?? "", width: cell?.getWidth() ?? 1 });

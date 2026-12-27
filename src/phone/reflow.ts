/**
 * Wraps the rows of a desktop-wide terminal again at a phone's width (issue 1220, see docs/phone.md), as plain
 * decisions so they are tested without xterm. The pseudo terminal keeps the desktop's size; only what the phone draws
 * is laid out anew, and every column drawn remembers the cell of the desktop's screen it came from.
 *
 * Prose is wrapped. Tables, boxes, and diffs keep their rows as they are, and the phone's pane scrolls sideways to them.
 * A rule is shortened to the width.
 */

/** One column's cell. A wide character has `width` 2 and is followed by a cell of width 0. */
export interface ReflowCell {
	chars: string;
	width: number;
	/** The SGR parameters that draw it, or "" for the terminal's own look. */
	style: string;
	/** Where a link the program marked (OSC 8) leads. */
	link?: string;
}

export interface ReflowRow {
	cells: readonly ReflowCell[];
	/** The row continues the one above, as the terminal wrapped a long line. */
	wrapped: boolean;
}

/** The row at this number of the desktop's buffer, or undefined past its ends. */
export type RowReader = (row: number) => ReflowRow | undefined;

export interface ReflowOptions {
	/** The columns to wrap at. With `cols` or more every row stays as it is. */
	width: number;
	/** The desktop's columns. */
	cols: number;
	/** An agent draws the session: the paragraphs it breaks by itself are joined again. */
	agent: boolean;
}

/** `length` columns of a line, from `at`, that show the cells of a row from `col` on. */
export interface Run {
	at: number;
	row: number;
	col: number;
	length: number;
}

/** One line as the phone draws it. */
export interface Line {
	cells: ReflowCell[];
	runs: Run[];
	/** The terminal wraps into it from the line before, so it is written with no line break. */
	continues: boolean;
	/** The row it ends in goes on in the next line, so a column past its end shows nothing of that row. */
	broken?: boolean;
}

/** Rows that are laid out together. */
export interface Block {
	from: number;
	to: number;
	lines: Line[];
}

/** What a block passes on to the next: whether it is inside a unified diff's hunk. */
export interface ReflowState {
	hunk: boolean;
}

/** The most rows one paragraph is followed over, so that one huge line is not laid out again with every part of output. */
export const BLOCK_LIMIT = 40;
/** An agent breaks a paragraph at most this short of the desktop's edge, the next word counted. */
const JOIN_MARGIN = 4;

const RULE = /^\s*([\u2500\u2501\u2550\u254c\u254d\u2594\u2581\-=_])\1{9,}\s*$/;
const TITLED_RULE = /^\s*[\u2500\u2501\u2550\u254c]{2,}[^\u2502]*[\u2500\u2501\u2550\u254c]{10,}\s*$/;
const BOX = /^\s*[\u2500-\u257f]|[\u2502\u2503\u2551].*[\u2502\u2503\u2551]/;
/** A row of a table drawn in ASCII, as `psql`, `mysql`, and Markdown's source have it. */
const ASCII_TABLE = /^\s*[|+].*[|+]$/;
/** A row of a diff with its line's number, as agents draw it. */
const NUMBERED = /^\s*\d+(?:\s[+-]|\s{2,}\S)/;
const HUNK_HEADER = /^@@ .*@@/;
const HUNK_ROW = /^(?:[ +\\-]|@@)/;
/** What starts a paragraph of its own: a list's mark, an agent's, or a prompt's. */
const MARK = /^\s*(?:(?:[-*+•●⏺⎿❯›▎>✻✽✶✳∗·]|\d+[.)])(?:\s+|$))/;

type Kind = "rule" | "verbatim" | "prose";

const textOf = (row: ReflowRow) => row.cells.map(cell => cell.width === 0 ? "" : cell.chars || " ").join("").trimEnd();

function kindOf(text: string, state: ReflowState): Kind {
	if (HUNK_HEADER.test(text)) state.hunk = true;
	// A blank line of the context is a lone space, which is trimmed to nothing here.
	else if (state.hunk && text !== "" && !HUNK_ROW.test(text)) state.hunk = false;
	if (state.hunk) return "verbatim";
	if (RULE.test(text) || TITLED_RULE.test(text)) return "rule";
	return BOX.test(text) || ASCII_TABLE.test(text) || NUMBERED.test(text) ? "verbatim" : "prose";
}

/** The columns a paragraph's later lines stand in from the edge: its indent, and its mark. */
const hangOf = (text: string) => (MARK.exec(text) ?? /^\s*/.exec(text)!)[0].length;

interface Item {
	cell: ReflowCell;
	/** Null for a space put between two joined rows. */
	row: number | null;
	col: number;
}

const BLANK: ReflowCell = { chars: " ", width: 1, style: "" };

const blank = (cell: ReflowCell) => cell.chars === "" || cell.chars === " ";
/** A blank cell that shows nothing: no background, and not inverse. A text color's own numbers say neither. */
const unseen = (cell: ReflowCell) => blank(cell) && !/(^|;)(7|4[0-7]|48|10[0-7])(;|$)/.test(cell.style.replace(/(^|;)38;(5;\d+|2;\d+;\d+;\d+)/g, ""));

/** The columns of the rows of a logical line: one the terminal wrapped, or one row. */
function logicalLine(read: RowReader, from: number, end: number): { rows: ReflowRow[]; text: string } {
	const rows = [read(from)!];
	for (let at = from + 1; at < end && rows.length < BLOCK_LIMIT; at += 1) {
		const row = read(at);
		if (row === undefined || !row.wrapped) break;
		rows.push(row);
	}
	return { rows, text: rows.map(textOf).join("") };
}

function itemsOf(rows: readonly ReflowRow[], first: number, skip: number): Item[] {
	const items: Item[] = [];
	rows.forEach((row, index) => row.cells.forEach((cell, col) => {
		if (cell.width !== 0 && !(index === 0 && col < skip)) items.push({ cell, row: first + index, col });
	}));
	return items;
}

const columns = (items: readonly Item[]) => items.reduce((sum, item) => sum + item.cell.width, 0);

/** Drops the blanks a row is padded with: all that show nothing, and past the width also those with a background. Never up to the cursor. */
function trimmed(items: Item[], width: number, keep: Keep | undefined): Item[] {
	let length = items.length;
	let across = columns(items);
	while (length > 0) {
		const item = items[length - 1]!;
		const kept = keep !== undefined && item.row === keep.row && item.col <= keep.col;
		if (kept || !blank(item.cell) || (!unseen(item.cell) && across <= width)) break;
		across -= item.cell.width;
		length -= 1;
	}
	items.length = length;
	return items;
}

/** A cell of the desktop's screen, the cursor's, which is drawn also where it stands behind the text. */
export interface Keep {
	row: number;
	col: number;
}

/** A line of the items, after `indent` blank columns. */
function lineOf(items: readonly Item[], indent: number, continues = false): Line {
	const cells: ReflowCell[] = Array.from({ length: indent }, () => BLANK);
	const runs: Run[] = [];
	for (const { cell, row, col } of items) {
		const at = cells.length;
		cells.push(cell);
		if (cell.width === 2) cells.push({ ...cell, chars: "", width: 0 });
		if (row === null) continue;
		const last = runs.at(-1);
		if (last !== undefined && last.row === row && last.col + last.length === col && last.at + last.length === at) last.length += cell.width;
		else runs.push({ at, row, col, length: cell.width });
	}
	return { cells, runs, continues };
}

/** A line that shows no text still stands for its row: for the cursor on it, and a place kept there. */
function marked(line: Line, row: number): Line {
	if (line.runs.length === 0) line.runs.push({ at: 0, row, col: 0, length: 0 });
	return line;
}

const RULE_CELL = /^[\u2500\u2501\u2550\u254c\u254d\u2594\u2581\-=_]$/;

/** A rule no wider than the width: its longest stretches lose columns first, so a title in it stays. */
function shortRule(items: Item[], width: number): Item[] {
	let over = columns(items) - width;
	for (let at = items.length - 1; at >= 0 && over > 0; at -= 1) {
		if (!RULE_CELL.test(items[at]!.cell.chars)) continue;
		items.splice(at, 1);
		over -= 1;
	}
	return items;
}

const isGap = (item: Item) => blank(item.cell);

/** The first item from `at` that is no gap. */
function pastGaps(items: readonly Item[], at: number): number {
	let next = at;
	while (next < items.length && isGap(items[next]!)) next += 1;
	return next;
}

/** The last gap before `fits` to break at, which leaves more than `least` on the line, or null. */
function gapBreak(items: readonly Item[], from: number, fits: number, least: number): { end: number; next: number } | null {
	for (let at = fits; at > from + least; at -= 1) {
		if (!isGap(items[at]!)) continue;
		let end = at;
		while (end > from && isGap(items[end - 1]!)) end -= 1;
		if (end > from + least) return { end, next: pastGaps(items, at) };
	}
	return null;
}

/**
 * Where a word with no gap in its room is cut. A web address that begins in the room is never broken, whatever stands
 * before it in the word: it is found and opened whole.
 */
function cutWord(items: readonly Item[], from: number, fits: number): { end: number; next: number } {
	const texts = items.slice(from).map(item => item.cell.chars || " ");
	const address = /https?:\/\/\S+/.exec(texts.join(""));
	/** How many items the first `length` characters are. One item may hold several. */
	const itemsIn = (length: number) => {
		let count = 0;
		for (let seen = 0; seen < length; count += 1) seen += texts[count]!.length;
		return count;
	};
	const whole = address !== null && itemsIn(address.index + 1) <= fits - from;
	const end = whole ? from + itemsIn(address.index + address[0].length) : Math.max(fits, from + 1);
	return { end, next: pastGaps(items, end) };
}

/** Where the line that starts at `from` ends when `room` columns are free: before a gap, else after what fits. */
function breakAt(items: readonly Item[], from: number, room: number, least: number): { end: number; next: number } {
	let across = 0;
	let fits = from;
	while (fits < items.length && across + items[fits]!.cell.width <= room) across += items[fits++]!.cell.width;
	if (fits === items.length) return { end: fits, next: fits };
	return gapBreak(items, from, fits, least) ?? cutWord(items, from, fits);
}

function wrap(items: readonly Item[], width: number, hang: number): Line[] {
	const lines: Line[] = [];
	const indent = hang <= width / 2 ? hang : 0;
	let from = 0;
	do {
		const first = lines.length === 0;
		const { end, next } = breakAt(items, from, width - (first ? 0 : indent), first ? Math.min(hang, indent) : 0);
		lines.push(lineOf(items.slice(from, end), first ? 0 : indent));
		from = next;
	} while (from < items.length);
	return lines;
}

/** The part of a line's runs that stands in the columns from `from` to before `to`, counted from `from`. */
function runsIn(runs: readonly Run[], from: number, to: number): Run[] {
	return runs.flatMap(run => {
		const at = Math.max(run.at, from);
		const length = Math.min(run.at + run.length, to) - at;
		return length > 0 ? [{ at: at - from, row: run.row, col: run.col + at - run.at, length }] : [];
	});
}

/**
 * A line wider than the desktop, as a long address makes one, in the rows the display's terminal wraps it to: each
 * stays one line here and one row there.
 */
function folded(line: Line, cols: number): Line[] {
	if (line.cells.length <= cols) return [line];
	// Never between the halves of a wide character.
	const end = line.cells[cols - 1]!.width === 2 ? cols - 1 : cols;
	const first = { cells: line.cells.slice(0, end), runs: runsIn(line.runs, 0, end), continues: line.continues };
	return [first, ...folded({ cells: line.cells.slice(end), runs: runsIn(line.runs, end, line.cells.length), continues: true }, cols)];
}

/** Says of each line whether the row it ends in goes on in the next. */
function markBroken(lines: Line[]): Line[] {
	lines.forEach((line, at) => {
		const row = line.runs.at(-1)?.row;
		if (lines[at + 1]?.runs.some(run => run.row === row)) line.broken = true;
	});
	return lines;
}

/** Whether an agent broke the paragraph before `next`: the next starts at the same indent with no mark, and its first word had no room. */
function joins(previous: string, next: string, hang: number, cols: number): boolean {
	if (next === "" || MARK.test(next) || /^\s*/.exec(next)![0].length !== hang) return false;
	const word = /\S+/.exec(next)![0];
	return previous.length >= cols * 0.6 && previous.length + 1 + word.length > cols - JOIN_MARGIN;
}

/** The rows from `from` on that are laid out together. `end` is the first row not to read. */
export function reflowBlock(read: RowReader, from: number, end: number, options: ReflowOptions, state: ReflowState, keep?: Keep): Block {
	const { width, cols } = options;
	const first = logicalLine(read, from, end);
	const kind = kindOf(first.text, state);
	let to = from + first.rows.length;
	if (width >= cols || kind === "verbatim") {
		const lines = first.rows.map((row, index) => marked(lineOf(trimmed(itemsOf([row], from + index, 0), cols, keep), 0, index > 0 && row.wrapped), from + index));
		return { from, to, lines };
	}
	const items = trimmed(itemsOf(first.rows, from, 0), width, keep);
	if (kind === "rule") return { from, to, lines: [lineOf(shortRule(items, width), 0)] };
	const hang = hangOf(first.text);
	let previous = first.text;
	while (options.agent && to < end && to - from < BLOCK_LIMIT) {
		const next = logicalLine(read, to, end);
		const held = { ...state };
		if (previous === "" || !joins(previous, next.text, hang, cols) || kindOf(next.text, held) !== "prose") break;
		items.push({ cell: items.at(-1)?.cell.style ? { ...BLANK, style: items.at(-1)!.cell.style } : BLANK, row: null, col: 0 });
		items.push(...trimmed(itemsOf(next.rows, to, hang), width, keep));
		to += next.rows.length;
		previous = next.text;
	}
	const lines = wrap(items, width, hang).flatMap(line => folded(line, cols));
	marked(lines[0]!, from);
	return { from, to, lines: markBroken(lines) };
}

/** A column of what the phone draws. */
export interface Spot {
	line: number;
	col: number;
}

/**
 * The desktop's cell a column of a line shows, or the nearest before it, or null for a line that shows none. Past the end
 * of a line whose row goes on below, the line's last cell.
 */
export function sourceOf(line: Line, col: number): Keep | null {
	let found: Run | undefined;
	for (const run of line.runs) if (run.at <= col) found = run;
	found ??= line.runs[0];
	if (found === undefined) return null;
	const along = Math.max(0, col - found.at);
	const held = line.broken === true && found === line.runs.at(-1) ? Math.min(along, found.length - 1) : along;
	return { row: found.row, col: found.col + held };
}

/**
 * Where the desktop's cell shows: on the line that holds it, else behind what that row shows last before it. Null when
 * no line shows the row. `count` lines are asked, `lineAt` gives each.
 */
export function shownAt(count: number, lineAt: (line: number) => Line, cell: Keep): Spot | null {
	const runs = Array.from({ length: count }, (_, line) => lineAt(line).runs.filter(run => run.row === cell.row).map(run => ({ line, run }))).flat();
	const at = ({ line, run }: (typeof runs)[number]): Spot => ({ line, col: run.at + Math.max(0, cell.col - run.col) });
	const holding = runs.find(({ run }) => cell.col >= run.col && cell.col < run.col + run.length);
	if (holding !== undefined) return at(holding);
	let near = runs[0];
	for (const each of runs) if (each.run.col <= cell.col && each.run.col >= near!.run.col) near = each;
	return near === undefined ? null : at(near);
}

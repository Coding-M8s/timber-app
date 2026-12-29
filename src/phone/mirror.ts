import type { IBufferCell, IBufferLine, IMarker, Terminal } from "@xterm/xterm";
import { type Keep, type Line, type ReflowCell, type ReflowOptions, type ReflowRow, type ReflowState, type Spot, reflowBlock, shownAt, sourceOf } from "./reflow";
import { goToLine } from "./terminal-scroll";
import { rowOfLine, wordAt } from "./terminal-select";

/**
 * The phone's two terminals (issue 1220, see docs/phone.md). The program's output goes to `source`, an xterm with the
 * desktop's columns and rows that is never put on the page. What the person sees is `display`, written from the source's
 * cells with the prose wrapped again at the phone's width (./reflow.ts). The phone's gestures work on the display, and
 * what they mean for the program is asked of the source through the maps here.
 *
 * Rows that left the source's screen are written to the display's scrollback once. The rows on the screen are painted
 * again as they change.
 *
 * Where the program's screen is shorter than the page's pane, the display is given as many rows as the pane holds, so
 * the history shows above that screen (issue 1191). The display's buffer is the history and then the screen either way.
 */

/** Starts and ends a frame the display draws at once. */
const FRAME = "\x1b[?2026h";
const FRAME_END = "\x1b[?2026l";
/** A program's synchronized output is waited for this long, then drawn as it is. */
const SYNC_LIMIT_MS = 1000;

export interface MirrorParts {
	source: Terminal;
	display: Terminal;
	/** The columns to wrap at, or null to draw the desktop's rows as they are. */
	width(): number | null;
	/** An agent draws the session: its paragraphs are joined, and its full screen is wrapped too. */
	agent(): boolean;
	/** The whole rows the page's pane holds, or 0 while not measured. Left out, the display has the screen's rows only. */
	rows?(): number;
}

export interface Mirror {
	/** Output of the program. `done` runs once the display shows it. */
	write(data: string, done?: () => void): void;
	/** A full reset, in the same stream as the output. */
	clear(): void;
	/** The desktop's size. */
	resize(cols: number, rows: number, done?: () => void): void;
	/** Draws again when the width or the agent changed. */
	refresh(done?: () => void): void;
	/** Runs `done` once all that was written shows. */
	flush(done: () => void): void;
	/** Whether the display is reset and not yet written again: what it holds then is no place to read from (issue 1527). */
	drawingAnew(): boolean;
	/** The desktop's cell, a row of the source's buffer, under a cell of the display's buffer. */
	toSource(spot: Keep): Keep | null;
	/** The cell of the display's buffer that shows a cell of the source's buffer. */
	toDisplay(cell: Keep): Keep | null;
	/** The word at a cell of the display, as the desktop's rows have it, both ends as cells of the display. */
	word(spot: Keep): { start: Keep; end: Keep } | null;
	/** The desktop's text from one cell of the display to another, both inside. */
	text(start: Keep, end: Keep): string;
	/** The columns in use: up to the end of the widest line drawn. The display itself keeps the desktop's columns. */
	columns(): number;
	/** Whether the program shows its cursor. */
	cursorShown(): boolean;
	dispose(): void;
}

function colorParams(cell: IBufferCell, of: "Fg" | "Bg"): string[] {
	const [base, bright, extended] = of === "Fg" ? [30, 90, 38] : [40, 100, 48];
	const color = of === "Fg" ? cell.getFgColor() : cell.getBgColor();
	if (of === "Fg" ? cell.isFgRGB() : cell.isBgRGB()) return [`${extended};2;${color >> 16 & 255};${color >> 8 & 255};${color & 255}`];
	if (!(of === "Fg" ? cell.isFgPalette() : cell.isBgPalette())) return [];
	if (color < 8) return [`${base + color}`];
	return [color < 16 ? `${bright + color - 8}` : `${extended};5;${color}`];
}

const FLAGS = [["isBold", 1], ["isDim", 2], ["isItalic", 3], ["isUnderline", 4], ["isBlink", 5], ["isInverse", 7], ["isInvisible", 8], ["isStrikethrough", 9], ["isOverline", 53]] as const;

/** The SGR parameters that draw a cell as it is. */
export function styleOf(cell: IBufferCell): string {
	const params: string[] = FLAGS.flatMap(([is, param]) => cell[is]() ? [`${param}`] : []);
	return [...params, ...colorParams(cell, "Fg"), ...colorParams(cell, "Bg")].join(";");
}

/** What xterm keeps of a marked link, which its API does not say (a test with a real xterm holds this). */
type Linked = IBufferCell & { extended?: { urlId: number }; hasExtendedAttrs?(): number };
type Links = { _core: { _oscLinkService: { getLinkData(id: number): { uri: string } | undefined } } };

export function linkOf(terminal: Terminal, cell: IBufferCell): string | undefined {
	const linked = cell as Linked;
	const id = linked.hasExtendedAttrs?.() ? linked.extended?.urlId : undefined;
	return id ? (terminal as unknown as Links)._core._oscLinkService.getLinkData(id)?.uri : undefined;
}

export function readRow(terminal: Terminal, line: IBufferLine): ReflowRow {
	const cells: ReflowCell[] = [];
	const reused = terminal.buffer.active.getNullCell();
	for (let col = 0; col < terminal.cols; col += 1) {
		const cell = line.getCell(col, reused);
		if (cell === undefined) break;
		const link = linkOf(terminal, cell);
		cells.push({ chars: cell.getChars(), width: cell.getWidth(), style: styleOf(cell), ...(link === undefined ? {} : { link }) });
	}
	return { cells, wrapped: line.isWrapped };
}

/** Starts a link the program marked, or ends one. One id for each address, so the parts of a link on two lines are one link. */
const oscLink = (link: string | undefined): string => link === undefined ? "\x1b]8;;\x1b\\" : `\x1b]8;id=${encodeURIComponent(link).replaceAll(";", "")};${link}\x1b\\`;

/** Draws what follows in `style`, from the terminal's own look. */
const sgr = (style: string): string => `\x1b[0${style === "" ? "" : `;${style}`}m`;

/** A line as it is written to a terminal. With `pad` it fills that many columns, so the next goes on by the terminal's own wrap. */
export function ansiOf(line: Line, pad = 0): string {
	let out = "";
	let style = "";
	let link: string | undefined;
	let across = 0;
	for (const cell of line.cells) {
		if (cell.width === 0) continue;
		if (cell.link !== link) out += oscLink(cell.link);
		if (cell.style !== style) out += sgr(cell.style);
		link = cell.link;
		style = cell.style;
		out += cell.chars || " ";
		across += cell.width;
	}
	if (link !== undefined) out += oscLink(undefined);
	if (style !== "") out += "\x1b[0m";
	return across < pad ? out + " ".repeat(pad - across) : out;
}

/** Whether the line shows nothing and stands for rows under `cursorRow` only. */
const blankBelow = (line: Line, cursorRow: number) => line.cells.length === 0 && line.runs.every(run => run.row > cursorRow);

/**
 * The screen's lines without the blank ones under the cursor, so what was printed last is the last row (issue 1191).
 * Never fewer than two, which the display needs.
 */
function endedAt(lines: Line[], cursorRow: number): Line[] {
	while (lines.length > 0 && blankBelow(lines.at(-1)!, cursorRow)) lines.pop();
	while (lines.length < 2) lines.push({ cells: [], runs: [], continues: false });
	return lines;
}

const written = (lines: readonly Line[], cols: number): string[] => lines.map((line, at) => ansiOf(line, lines[at + 1]?.continues ? cols : 0));

export function createMirror({ source, display, width, agent, rows: room }: MirrorParts): Mirror {
	/** The lines in the display's scrollback, and those on its screen. Their rows are counted from the first row ever drawn. */
	let history: Line[] = [];
	let screen: Line[] = [];
	/** The widest line in the history. */
	let widest = 0;
	/** What is on the display's screen, or null when it must be painted whole. */
	let painted: string[] | null = null;
	/** The row of the display's screen where the program's screen starts: history stands above it. */
	let top = 0;
	/** The rows the pane held at the last draw. */
	let holds = 0;
	/** The last row of the source that is in the display's scrollback, and its number counted from the first. */
	let mark: IMarker | null = null;
	let committed = 0;
	let state: ReflowState = { hunk: false };
	let laidOut = "";
	let alternate = false;
	/** Where a person reading back was as a full screen took over, to be there again once it goes. */
	let behind: Keep | null = null;
	let rebuild = true;
	let cursorShown = true;
	let gone = false;
	let busy = false;
	let dirty = false;
	let anew = false;
	let waiting: (() => void)[] = [];
	let syncTimer: ReturnType<typeof setTimeout> | null = null;
	let syncExpired = false;

	/** How far the source's buffer has dropped rows off its top since the display was drawn whole. */
	const dropped = () => (mark === null || mark.line < 0 ? 0 : committed - 1 - mark.line);
	const mode = (shown: boolean) => (params: (number | number[])[]) => {
		if (params.includes(25)) cursorShown = shown;
		return false;
	};
	const hooks = [
		source.parser.registerCsiHandler({ prefix: "?", final: "h" }, mode(true)),
		source.parser.registerCsiHandler({ prefix: "?", final: "l" }, mode(false)),
		source.parser.registerEscHandler({ final: "c" }, () => {
			cursorShown = true;
			rebuild = true;
			return false;
		}),
	];

	/** Whether the source is between the start and the end of a frame it draws at once: then the display waits. */
	function midFrame(): boolean {
		if (!source.modes.synchronizedOutputMode) {
			if (syncTimer !== null) clearTimeout(syncTimer);
			syncTimer = null;
			syncExpired = false;
			return false;
		}
		syncTimer ??= setTimeout(() => {
			syncExpired = true;
			paint();
		}, SYNC_LIMIT_MS);
		return !syncExpired;
	}

	/** A full screen that is not an agent's is a layout of its own, which wrapping would break. */
	function optionsFor(whole: boolean, wrapAt: number | null): ReflowOptions {
		const asItIs = wrapAt === null || (whole && !agent());
		return { width: asItIs ? source.cols : wrapAt, cols: source.cols, agent: agent() };
	}

	function read(row: number): ReflowRow | undefined {
		const line = source.buffer.active.getLine(row);
		return line === undefined ? undefined : readRow(source, line);
	}

	/** Lays out the rows from `from`: those that left the screen for good, and the rest. */
	function layOut(from: number, wrapAt: number | null) {
		const buffer = source.buffer.active;
		const whole = buffer.type === "alternate";
		const options = optionsFor(whole, wrapAt);
		const keep = { row: buffer.baseY + buffer.cursorY, col: buffer.cursorX - 1 };
		const offset = whole ? 0 : dropped();
		const past: Line[] = [];
		const shown: Line[] = [];
		let held = whole ? { hunk: false } : { ...state };
		let upTo = from;
		for (let at = from; at < buffer.length;) {
			const block = reflowBlock(read, at, buffer.length, options, held, keep);
			at = block.to;
			for (const line of block.lines) for (const run of line.runs) run.row += offset;
			// Only whole blocks, in order: a paragraph that reaches into the screen is painted with it.
			if (!whole && shown.length === 0 && block.to <= buffer.baseY) {
				past.push(...block.lines);
				upTo = block.to;
				state = { ...held };
			} else shown.push(...block.lines);
		}
		return { past, shown: endedAt(shown, keep.row + offset), upTo, offset };
	}

	/** Moves the mark to the last row now in the display's scrollback. */
	function markCommitted(upTo: number, offset: number): void {
		const buffer = source.buffer.active;
		mark?.dispose();
		mark = upTo === 0 ? null : source.registerMarker(upTo - 1 - (buffer.baseY + buffer.cursorY)) ?? null;
		committed = upTo + offset;
	}

	/** The cursor's place and whether it shows, as the last thing of a paint. */
	function cursor(offset: number): string {
		const buffer = source.buffer.active;
		const spot = shownAt(screen.length, line => screen[line]!, { row: buffer.baseY + buffer.cursorY + offset, col: buffer.cursorX });
		const place = spot === null ? "" : `\x1b[${top + spot.line + 1};${Math.min(spot.col, source.cols - 1) + 1}H`;
		return `${place}\x1b[?25${cursorShown ? "h" : "l"}`;
	}

	/** The rows the display gets: the screen's, and what the pane has room for of the `past` lines above it. */
	function rowsFor(past: number): number {
		return screen.length + (alternate ? 0 : Math.min(past, Math.max(0, holds - screen.length)));
	}

	/** Writes only the rows of the screen that changed, when nothing moved. Answers false when the screen must be painted whole. */
	function repaintRows(next: string[], offset: number, done: () => void): boolean {
		const before = painted;
		if (before === null || before.length !== next.length || display.rows !== rowsFor(history.length) || display.cols !== source.cols || screen.some(line => line.continues)) return false;
		const changed = next.map((text, at) => text === before[at] ? "" : `\x1b[${top + at + 1};1H\x1b[0m\x1b[2K${text}`).join("");
		painted = next;
		display.write(changed + cursor(offset), done);
		return true;
	}

	/**
	 * Sizes the display once all is written and its cursor is on the last line: first up to the cursor, which drops the
	 * blank rows under it, then to `rows`, which brings lines back from the scrollback. A person reading back stays.
	 */
	function fit(rows: number): void {
		const { baseY, cursorY, viewportY } = display.buffer.active;
		if (display.rows === rows && cursorY === rows - 1) return;
		let reading = viewportY < baseY ? viewportY : null;
		// Where the newest line will show, follow it: xterm would go on as if the person still read back.
		if (reading !== null && baseY + cursorY + 1 - rows <= reading) {
			display.scrollToBottom();
			reading = null;
		}
		display.resize(source.cols, cursorY + 1);
		display.resize(source.cols, rows);
		if (reading !== null) goToLine(display, reading);
	}

	/**
	 * Erases from where the screen starts, so the history over it stays, then the lines, then the size. All as one
	 * synchronized frame, or a screen drawn between them would be blank.
	 */
	function repaint(lines: Line[], next: string[], rows: number, offset: number, done: () => void): void {
		display.write(`${FRAME}\x1b[0m\x1b[${top + 1};1H\x1b[J`, () => {
			if (gone) return;
			// With no history on the display, as on a full screen and after a reset, it is sized first: what is written then
			// scrolls into its scrollback by itself, and xterm's viewport knows how far it scrolls. A resize after the writing
			// tells the viewport only in the next frame, and a scroll to a line before that stops short.
			display.resize(source.cols, alternate || history.length === 0 ? rows : display.rows);
			painted = next;
			const texts = written(lines, source.cols);
			display.write(texts.map((text, at) => at === 0 || lines[at]!.continues ? text : `\r\n${text}`).join(""), () => {
				if (gone) return;
				if (!alternate) fit(rows);
				top = display.rows - next.length;
				display.write(`${cursor(offset)}${FRAME_END}`, done);
			});
		});
	}

	/** Which buffer the display shows, and whether all of it is drawn again. */
	function begin(wrapAt: number | null): boolean {
		const whole = source.buffer.active.type === "alternate";
		const layout = `${wrapAt} ${source.cols} ${agent()}`;
		const left = alternate && !whole;
		if (whole !== alternate) {
			alternate = whole;
			painted = null;
			top = 0;
			display.write(whole ? "\x1b[?1049h" : "\x1b[?1049l");
		}
		// A resize changes both buffers, so the scrollback behind a full screen is drawn again on the way back.
		const all = rebuild || layout !== laidOut || (!whole && (left || (committed > 0 && (mark === null || mark.isDisposed || mark.line < 0))));
		if (!all) return false;
		laidOut = layout;
		rebuild = false;
		painted = null;
		top = 0;
		history = [];
		screen = [];
		widest = 0;
		mark?.dispose();
		mark = null;
		committed = 0;
		state = { hunk: false };
		// A reset puts the cursor to sleep again, which the switch of screens wakes (see ./terminal-cursor.ts).
		display.write(`\x1bc${FRAME}\x1b[?1047l${whole ? "\x1b[?1049h" : ""}`);
		return true;
	}

	/** The source's cell at the top of the display of a person reading back, or null. */
	function readingBack(): Keep | null {
		const shown = display.buffer.active;
		return shown.viewportY < shown.baseY ? toSource({ row: shown.viewportY, col: 0 }) : null;
	}

	function draw(done: () => void): void {
		// Where a person reading back was, to put them there again after all is drawn anew. A full screen has no
		// scrollback: what was behind it is kept until it goes.
		const reading = alternate ? behind : readingBack();
		if (!alternate) behind = reading;
		// The pane holds another number of rows under a person reading back, as with the keyboard: all is drawn anew, as for
		// another width. Sized after the writing, xterm's viewport would lose the line.
		const held = holds;
		holds = room?.() ?? 0;
		if (Math.max(holds, screen.length) !== Math.max(held, screen.length) && reading !== null && !alternate) rebuild = true;
		const wrapAt = width();
		const all = begin(wrapAt);
		anew = all;
		const whole = alternate;
		const from = whole ? 0 : mark === null ? 0 : mark.line + 1;
		const laid = layOut(from, wrapAt);
		screen = laid.shown;
		if (!whole) markCommitted(laid.upTo, laid.offset);
		const next = written(screen, source.cols);
		const finish = () => {
			anew = false;
			if (!whole) {
				// One at a time: there may be more lines than a call takes arguments.
				for (const line of laid.past) {
					history.push(line);
					widest = Math.max(widest, line.cells.length);
				}
				// The display's scrollback is full: its oldest lines are gone.
				history.splice(0, Math.max(0, history.length - (display.buffer.active.length - screen.length)));
			}
			if (all && reading !== null) {
				const to = toDisplay(reading);
				if (to !== null) display.scrollToLine(to.row);
			}
			done();
		};
		if (laid.past.length === 0 && repaintRows(next, laid.offset, finish)) return;
		repaint([...laid.past, ...screen], next, rowsFor(history.length + laid.past.length), laid.offset, finish);
	}

	function paint(): void {
		if (gone) return;
		if (busy) {
			dirty = true;
			return;
		}
		if (midFrame()) return;
		busy = true;
		const told = waiting;
		waiting = [];
		draw(() => {
			busy = false;
			for (const done of told) done();
			if (!dirty) return;
			dirty = false;
			paint();
		});
	}

	/** Paints once the source has read all that was written to it before. */
	function after(data: string, done?: () => void): void {
		source.write(data, () => {
			if (done !== undefined) waiting.push(done);
			paint();
		});
	}

	/** The line at a row of the display's buffer. */
	const lineAt = (row: number): Line | undefined => (alternate ? screen[row] : row < history.length ? history[row] : screen[row - history.length]);

	function toSource({ row, col }: Keep): Keep | null {
		const line = lineAt(row);
		const cell = line === undefined ? null : sourceOf(line, col);
		if (cell === null) return null;
		const at = cell.row - (alternate ? 0 : dropped());
		// The display may still hold lines whose rows the source has dropped.
		return at < 0 ? null : { row: at, col: Math.min(cell.col, source.cols - 1) };
	}

	function toDisplay(cell: Keep): Keep | null {
		const wanted = { row: cell.row + (alternate ? 0 : dropped()), col: cell.col };
		const before = alternate ? 0 : history.length;
		const found = (spot: Spot | null, first: number) => spot === null ? null : { row: first + spot.line, col: Math.min(spot.col, source.cols - 1) };
		return found(shownAt(screen.length, line => screen[line]!, wanted), before)
			?? found(shownAt(before, line => history[line]!, wanted), 0);
	}

	/** The text as the display draws it: for lines the source no longer holds, and cells no row of its stands behind. */
	function drawnText(start: Keep, end: Keep): string {
		const rows = Array.from({ length: end.row - start.row + 1 }, (_, at) => start.row + at);
		return rows.map(row => display.buffer.active.getLine(row)?.translateToString(true, row === start.row ? start.col : 0, row === end.row ? end.col + 1 : source.cols) ?? "").join("\n");
	}

	const sourceRows = () => (row: number) => rowOfLine(source.buffer.active.getLine(row), source.cols);

	return {
		write: after,
		clear() {
			// Drawn with what is written next, which always follows. Painted alone it would show blank, and a paint between
			// the two would leave the program's modes read as off for as long as it takes.
			source.write("\x1bc");
		},
		resize(cols, rows, done) {
			// The source reads what it was given before at the size it had.
			source.write("", () => {
				if (cols !== source.cols || rows !== source.rows) {
					source.resize(cols, rows);
					rebuild = true;
				}
				if (done !== undefined) waiting.push(done);
				paint();
			});
		},
		refresh(done) {
			after("", done);
		},
		flush(done) {
			after("", done);
		},
		drawingAnew: () => anew,
		toSource,
		toDisplay,
		word(spot) {
			const cell = toSource(spot);
			const word = cell === null ? null : wordAt(cell, sourceRows());
			const [start, end] = word === null ? [null, null] : [toDisplay(word.start), toDisplay(word.end)];
			return start === null || end === null ? null : { start, end };
		},
		text(start, end) {
			const [from, to] = [toSource(start), toSource(end)];
			if (from === null || to === null) return drawnText(start, end);
			const buffer = source.buffer.active;
			let out = "";
			for (let row = from.row; row <= to.row; row += 1) {
				const line = buffer.getLine(row);
				const wraps = buffer.getLine(row + 1)?.isWrapped === true;
				if (row > from.row && line?.isWrapped !== true) out += "\n";
				out += line?.translateToString(!wraps || row === to.row, row === from.row ? from.col : 0, row === to.row ? to.col + 1 : source.cols) ?? "";
			}
			return out;
		},
		columns: () => screen.reduce((most, line) => Math.max(most, line.cells.length), Math.max(alternate ? 0 : widest, display.buffer.active.cursorX + 1)),
		cursorShown: () => cursorShown,
		dispose() {
			gone = true;
			if (syncTimer !== null) clearTimeout(syncTimer);
			mark?.dispose();
			for (const hook of hooks) hook.dispose();
		},
	};
}

import type { IDisposable, Terminal } from "@xterm/xterm";
import { type Arrows, type DrawnCell, type Drawn, type Known, type Typing, arrowsTo, nowKnown, typingIn } from "./cursor-move";
import type { Mirror } from "./mirror";
import type { Point } from "./terminal-select";

/**
 * Reads the phone's xterm for a tap that moves the cursor (issue 1161): the rows on screen, whether the program shows
 * its cursor, and whether what was typed last shows yet. What the tap then sends is decided in ./cursor-move.ts.
 */

/** What of an xterm this needs, so it is tested with one that is not on a page. */
type Read = Pick<Terminal, "rows" | "buffer" | "modes"> & { parser: Pick<Terminal["parser"], "registerCsiHandler" | "registerEscHandler"> };

/** Output is quiet this long before the screen is taken as whole: a prompt is drawn in several parts, and a suggestion before the cursor goes back over it. */
const QUIET_MS = 100;
/** What was typed shows this soon after it went, if the program drew anything since. */
const ECHO_MS = 300;
/** After this long the program had nothing to draw for it. */
const NO_ECHO_MS = 1500;

/** Whether the screen shows what was sent last. Arrows counted from an older one could go past the text. */
export function showsWhatWasSent({ sent, heard, now }: { sent: number; heard: number; now: number }): boolean {
	return now - sent >= NO_ECHO_MS || (heard > sent && now - sent >= ECHO_MS);
}

/** The terminal's screen as cells. */
export function readDrawn({ rows, buffer }: Pick<Terminal, "rows" | "buffer">): Drawn {
	const active = buffer.active;
	const lines = Array.from({ length: rows }, (_, row) => active.getLine(active.baseY + row));
	return {
		rows: lines.map(line => Array.from({ length: line?.length ?? 0 }, (_, col): DrawnCell => {
			const cell = line!.getCell(col)!;
			return { text: cell.getChars(), width: cell.getWidth(), look: `${cell.getFgColorMode()} ${cell.getFgColor()} ${cell.isDim()}` };
		})),
		wrapped: lines.map(line => line?.isWrapped === true),
		cursor: { row: active.cursorY, col: active.cursorX },
	};
}

export interface TapMoves {
	/** Output was drawn. */
	heard(): void;
	/** Something was sent to the program. */
	sent(): void;
	/** What a tap at this point sends, or null for nothing. */
	aim(point: Point): Arrows | null;
	/** The row and column of the program's cursor on the screen, or null while it shows none. */
	caret(): { row: number; col: number } | null;
	dispose(): void;
}

export interface TapMovesParts {
	terminal: Read;
	/** Whether an agent runs in the session. */
	agent(): boolean;
	/** xterm's screen on the page. */
	screen(): { left: number; top: number; width: number; height: number };
	now(): number;
	/** Run this later. Answers how to call it off. */
	later(milliseconds: number, run: () => void): () => void;
}

export function createTapMoves({ terminal, agent, screen, now, later }: TapMovesParts): TapMoves {
	let cursorShown = true;
	let sentAt = Number.NEGATIVE_INFINITY;
	let heardAt = Number.NEGATIVE_INFINITY;
	let known: Known | null = null;
	let callOff = () => {};
	const active = () => terminal.buffer.active;

	/** The program's DECTCEM, which xterm does not tell. */
	const heardMode = (shown: boolean) => (params: (number | number[])[]) => {
		if (params.includes(25)) cursorShown = shown;
		return false;
	};
	const hooks: IDisposable[] = [
		terminal.parser.registerCsiHandler({ prefix: "?", final: "h" }, heardMode(true)),
		terminal.parser.registerCsiHandler({ prefix: "?", final: "l" }, heardMode(false)),
		terminal.parser.registerEscHandler({ final: "c" }, () => {
			cursorShown = true;
			return false;
		}),
	];

	function typingNow(drawn: Drawn): Typing | null {
		return typingIn(drawn, { agent: agent(), bracketed: terminal.modes.bracketedPasteMode, alternate: active().type === "alternate", cursorShown });
	}

	/** Look at the text again, and remember how much of it is typed. */
	function look(): { drawn: Drawn; typing: Typing; known: Known } | null {
		const drawn = readDrawn(terminal);
		const typing = typingNow(drawn);
		known = typing === null ? null : nowKnown(known, drawn, typing);
		return typing === null || known === null ? null : { drawn, typing, known };
	}

	return {
		heard() {
			heardAt = now();
			callOff();
			callOff = later(QUIET_MS, look);
		},
		sent: () => void (sentAt = now()),
		aim(point) {
			// Up in the history the rows on the page are not the program's.
			if (active().viewportY !== active().baseY || !showsWhatWasSent({ sent: sentAt, heard: heardAt, now: now() })) return null;
			const box = screen();
			const seen = look();
			if (seen === null || !(box.width > 0) || !(box.height > 0)) return null;
			const cols = seen.drawn.rows[0]?.length ?? 0;
			return arrowsTo(seen.drawn, seen.typing, seen.known, {
				row: Math.floor((point.y - box.top) / box.height * terminal.rows),
				// To the nearer side of the character under the finger.
				col: Math.min(cols - 1, Math.round((point.x - box.left) / box.width * cols)),
			});
		},
		caret() {
			const { cursorX: col, cursorY: row, viewportY, baseY } = active();
			if (viewportY !== baseY) return null;
			return cursorShown || typingNow(readDrawn(terminal)) !== null ? { row, col } : null;
		},
		dispose() {
			callOff();
			for (const hook of hooks) hook.dispose();
		},
	};
}

/**
 * The cell of the program's screen behind a point of the page, or null for one that is not on it: in the history, or
 * on no row of its. Read where the display is scrolled to, so a tall dialog that was wrapped to the phone is found
 * while its top is scrolled into view.
 */
export function programCellAt(point: Point, { source, display, cells, screen }: Omit<CaretParts, "host" | "now">): { row: number; col: number } | null {
	const box = screen().getBoundingClientRect();
	const col = Math.floor((point.x - box.left) / box.width * display.cols);
	const row = Math.floor((point.y - box.top) / box.height * display.rows);
	if (!(col >= 0 && col < display.cols && row >= 0 && row < display.rows)) return null;
	const under = cells.toSource({ row: display.buffer.active.viewportY + row, col });
	const at = under === null ? -1 : under.row - source.buffer.active.baseY;
	return under === null || at < 0 || at >= source.rows ? null : { row: at, col: under.col };
}

/** The ring around the cursor, so it is found at a glance. An element of the page over xterm's screen, in the way of no finger. */
export function createCursorRing(host: HTMLElement, screen: () => Element, moves: Pick<TapMoves, "caret">, size: () => { cols: number; rows: number }) {
	const ring = document.createElement("div");
	ring.className = "cursor-ring";
	ring.hidden = true;
	host.append(ring);
	return {
		place() {
			const caret = moves.caret();
			ring.hidden = caret === null;
			if (caret === null) return;
			const [drawn, around] = [screen().getBoundingClientRect(), host.getBoundingClientRect()];
			const { cols, rows } = size();
			const [width, height] = [drawn.width / cols, drawn.height / rows];
			ring.style.width = `${width}px`;
			ring.style.height = `${height}px`;
			ring.style.transform = `translate(${drawn.left - around.left + Math.min(caret.col, cols - 1) * width}px, ${drawn.top - around.top + caret.row * height}px)`;
		},
		remove: () => ring.remove(),
	};
}

/** With the switch off: no key is read, and none is sent. */
const NO_TAP_MOVES: TapMoves = { heard() {}, sent() {}, aim: () => null, caret: () => null, dispose() {} };

interface Caret {
	moves: TapMoves;
	dispose(): void;
}

interface CaretParts {
	/** The program's own terminal, which is on no page. */
	source: Terminal;
	/** The terminal on the page, which shows the program's rows wrapped again (issue 1220). */
	display: Terminal;
	cells: Pick<Mirror, "toSource" | "toDisplay">;
	host: HTMLElement;
	screen: () => Element;
	/** What the session is like, or nothing while a tap moves no cursor. */
	now: () => { agent: boolean } | undefined;
}

/**
 * The moves of the program's terminal, asked and answered in cells of the screen on the page. The program's own screen
 * is read as one a column wide and a row high for each of its cells, so a point on it is a column and a row.
 */
export function onPage(moves: TapMoves, { source, display, cells, screen }: Omit<CaretParts, "host" | "now">): TapMoves {
	const shown = () => display.buffer.active;
	return {
		...moves,
		aim(point) {
			if (shown().viewportY !== shown().baseY) return null;
			const box = screen().getBoundingClientRect();
			if (!(box.width > 0) || !(box.height > 0)) return null;
			const col = (point.x - box.left) / box.width * display.cols;
			const row = Math.floor((point.y - box.top) / box.height * display.rows);
			const cell = { row: shown().baseY + row, col: Math.floor(col) };
			const under = cells.toSource(cell);
			// History shows above the program's screen (issue 1191): no key is counted from there.
			if (under === null || under.row < source.buffer.active.baseY) return null;
			// Past the end of a line the phone broke, the cell is the line's last: the tap goes behind it.
			const back = cells.toDisplay(under);
			const across = back !== null && back.col < cell.col ? 1 : col - cell.col;
			return moves.aim({ x: under.col + across, y: under.row - source.buffer.active.baseY + 0.5 });
		},
		caret() {
			const caret = moves.caret();
			if (caret === null || shown().viewportY !== shown().baseY) return null;
			const to = cells.toDisplay({ row: source.buffer.active.baseY + caret.row, col: caret.col });
			return to === null || to.row < shown().baseY ? null : { row: to.row - shown().baseY, col: to.col };
		},
	};
}

/** The cursor of the terminal on the page, for taps that move it, with its ring placed whenever xterm drew. */
export function watchCaret(parts: CaretParts): Caret {
	const { source, display, host, screen, now } = parts;
	if (now() === undefined) return { moves: NO_TAP_MOVES, dispose() {} };
	const own = createTapMoves({
		terminal: source,
		agent: () => now()?.agent === true,
		screen: () => ({ left: 0, top: 0, width: source.cols, height: source.rows }),
		now: () => performance.now(),
		later(milliseconds, run) {
			const timer = setTimeout(run, milliseconds);
			return () => clearTimeout(timer);
		},
	});
	const moves = onPage(own, parts);
	const ring = createCursorRing(host, screen, moves, () => display);
	const rendered = display.onRender(ring.place);
	return {
		moves,
		dispose() {
			rendered.dispose();
			moves.dispose();
			ring.remove();
		},
	};
}

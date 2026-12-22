import type { IDisposable, Terminal } from "@xterm/xterm";
import { type Arrows, type DrawnCell, type Drawn, type Known, type Typing, arrowsTo, nowKnown, typingIn } from "./cursor-move";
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

/** The cursor of an xterm on the page, for taps that move it, with its ring placed whenever xterm drew. `now` says what the session is like, or nothing while a tap moves no cursor. */
export function watchCaret({ terminal, host, screen, now }: { terminal: Terminal; host: HTMLElement; screen: () => Element; now: () => { agent: boolean } | undefined }): Caret {
	if (now() === undefined) return { moves: NO_TAP_MOVES, dispose() {} };
	const moves = createTapMoves({
		terminal,
		agent: () => now()?.agent === true,
		screen: () => screen().getBoundingClientRect(),
		now: () => performance.now(),
		later(milliseconds, run) {
			const timer = setTimeout(run, milliseconds);
			return () => clearTimeout(timer);
		},
	});
	const ring = createCursorRing(host, screen, moves, () => terminal);
	const rendered = terminal.onRender(ring.place);
	return {
		moves,
		dispose() {
			rendered.dispose();
			moves.dispose();
			ring.remove();
		},
	};
}

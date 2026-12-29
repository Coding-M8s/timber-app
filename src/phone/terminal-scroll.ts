import type { Terminal } from "@xterm/xterm";
import type { AgentId } from "../shared/agent-registry";
import { type Axis, type ScrollRoom, paneBy, scrolledBy } from "./swipe";
import { type WheelForm, type WheelPoint, rowsATurn, takesWheel, wheelReport, wheelTurns } from "./terminal-wheel";
import type { Point } from "./terminal-select";

/**
 * Moves what the phone's terminal shows by pixels (issue 1160): the pane over xterm's screen and the history in xterm
 * as one long page, or the program, when it asked for the mouse wheel. What is worked out is in ./swipe.ts and ./terminal-wheel.ts.
 */

type Lines = Pick<Terminal, "scrollToLine" | "scrollLines"> & { readonly buffer: { readonly active: { readonly viewportY: number } } };

/** How often a line is asked for again. */
const TRIES = 4;

/**
 * Shows the history from `line`. xterm keeps its place in pixels and does not work it out again for a new text size, so
 * its next scroll can land on another line, or not move at all. A step up sets the pixels right, and then the line is asked for again.
 */
export function goToLine(terminal: Lines, line: number): void {
	for (let time = 0; time < TRIES; time += 1) {
		terminal.scrollToLine(line);
		if (terminal.buffer.active.viewportY === line) return;
		terminal.scrollLines(-1);
	}
}

export const goToNewest = (terminal: Lines & { readonly buffer: { readonly active: { readonly baseY: number } } }): void => goToLine(terminal, terminal.buffer.active.baseY);

export interface ScrollerParts {
	/** xterm as it is on the page. */
	terminal: Pick<Terminal, "scrollToLine" | "scrollLines" | "buffer" | "onRender" | "cols" | "rows">;
	/** The program's own terminal (issue 1220): what it asked for, its rows, and which of its cells a cell of the screen on the page shows, both from 0. */
	program: { modes(): Pick<Terminal["modes"], "mouseTrackingMode">; rows(): number; cell(col: number, row: number): { col: number; row: number } };
	/** The agent that runs in the session, which says how far a turn of the wheel goes. */
	agent(): AgentId | undefined;
	pane: HTMLElement;
	/** xterm's screen as it is on the page. */
	screen(): DOMRect;
	form(): WheelForm;
	/** Tells the program, or undefined while the session takes no input: then the wheel is nobody's. */
	tell(): ((bytes: string) => void) | undefined;
	/** Marks the scroll event our own set sends as heard already. */
	hush(): void;
	/** The person moved the view, or only the program (`"program"`). */
	moved(what: "view" | "program"): void;
}

export interface Scroller {
	/** A finger goes down: nothing is left over from the one before. */
	begin(): void;
	/** Goes `pixels` on, toward the newest line or to the right, for a finger at `point`. Answers false at the end of the way. */
	by(axis: Axis, pixels: number, point: Point): boolean;
	/** Forgets a move that waits to be drawn, as something else decides the place now. */
	forget(): void;
	dispose(): void;
}

export function createScroller({ terminal, program: told, agent, pane, screen, form, tell, hush, moved }: ScrollerParts): Scroller {
	// What the pane did not take of the last move: it may round, and has no room for part of a row when the whole screen fits.
	let left = { x: 0, y: 0 };
	let travel = 0;
	// Where the pane goes once xterm has drawn the line it goes with. Before that the text would jump by a row for a frame.
	let owed: number | null = null;

	const room = (): ScrollRoom => ({ row: screen().height / terminal.rows, base: terminal.buffer.active.baseY, max: Math.max(0, pane.scrollHeight - pane.clientHeight) });

	function setTop(top: number): void {
		owed = null;
		hush();
		pane.scrollTop = top;
		left.y = top - pane.scrollTop;
		moved("view");
	}

	const drawn = terminal.onRender(() => {
		if (owed !== null) setTop(owed);
	});

	function sideways(pixels: number): boolean {
		const { top: next } = paneBy(pane.scrollLeft + left.x, pixels, Math.max(0, pane.scrollWidth - pane.clientWidth));
		const before = pane.scrollLeft + left.x;
		hush();
		pane.scrollLeft = next;
		left.x = next - pane.scrollLeft;
		moved("view");
		return next !== before;
	}

	function lines(pixels: number, over: ScrollRoom): boolean {
		const { viewportY } = terminal.buffer.active;
		const from = { line: viewportY, top: owed ?? pane.scrollTop + left.y };
		const to = scrolledBy(from, pixels, over);
		if (to.line === from.line && to.top === from.top) return false;
		if (to.line !== viewportY) {
			owed = to.top;
			goToLine(terminal, to.line);
		} else if (owed !== null) owed = to.top;
		else setTop(to.top);
		return true;
	}

	/** The pane first, for the rows of the program's screen that it hides, and then the program. */
	function program(pixels: number, over: ScrollRoom, point: Point, say: (bytes: string) => void): boolean {
		const from = owed ?? pane.scrollTop + left.y;
		const pushed = paneBy(from, pixels, over.max);
		if (pushed.top !== from) setTop(pushed.top);
		if (pushed.left === 0) return true;
		const full = terminal.buffer.active.type === "alternate";
		const rows = rowsATurn(agent(), { full, shown: terminal.rows, program: told.rows() });
		const { turns, left: rest } = wheelTurns(travel + pushed.left, over.row, rows);
		travel = rest;
		if (turns !== 0) say(wheelReport(form(), turns < 0 ? "up" : "down", wheelPoint(point)).repeat(Math.abs(turns)));
		moved("program");
		return true;
	}

	/** The cell under the finger, held to the part of the screen there is. */
	function wheelPoint(point: Point): WheelPoint {
		const box = screen();
		const within = (at: number, size: number) => Math.min(Math.max(at, 0), Math.max(0, size - 1));
		const [x, y] = [within(point.x - box.left, box.width), within(point.y - box.top, box.height)];
		const cell = told.cell(Math.floor(x / box.width * terminal.cols), Math.floor(y / box.height * terminal.rows));
		return { col: cell.col + 1, row: cell.row + 1, x: Math.floor(x), y: Math.floor(y) };
	}

	/** How the program is told, when it takes the wheel. History above it, as from a shell, is scrolled back from first. */
	function teller(base: number): ((bytes: string) => void) | undefined {
		if (terminal.buffer.active.viewportY < base || !takesWheel(told.modes().mouseTrackingMode)) return undefined;
		return tell();
	}

	return {
		begin() {
			left = { x: 0, y: 0 };
			travel = 0;
		},
		by(axis, pixels, point) {
			if (axis === "x") return sideways(pixels);
			const over = room();
			if (!(over.row > 0)) return false;
			const say = teller(over.base);
			return say === undefined ? lines(pixels, over) : program(pixels, over, point, say);
		},
		forget: () => void (owed = null),
		dispose: () => drawn.dispose(),
	};
}

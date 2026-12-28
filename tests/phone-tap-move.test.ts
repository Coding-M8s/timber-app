import { describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { createTapMoves, onPage, programCellAt, showsWhatWasSent } from "../src/phone/terminal-tap-move";

/* Issue 1161: what a tap reads from a real xterm, one that is on no page. */

const RULE = "─".repeat(40);

function made(agent = false) {
	const terminal = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
	const state = { now: 10_000 };
	let later: (() => void) | null = null;
	const moves = createTapMoves({
		terminal, agent: () => agent, now: () => state.now,
		// Ten pixels a column and twenty a row.
		screen: () => ({ left: 100, top: 50, width: 400, height: 200 }),
		later(_milliseconds, run) {
			later = run;
			return () => void (later = null);
		},
	});
	return {
		terminal, moves, state,
		/** The program draws this, and is quiet after. */
		async draw(data: string) {
			await new Promise<void>(done => terminal.write(data, done));
			state.now += 1000;
			moves.heard();
			later?.();
			state.now += 1000;
		},
		tap: (col: number, row: number) => moves.aim({ x: 100 + col * 10, y: 50 + row * 20 + 10 }),
	};
}

test("what was sent shows once the program drew after it, or had long enough to", () => {
	expect(showsWhatWasSent({ sent: 1000, heard: 1050, now: 1100 })).toBe(false);
	expect(showsWhatWasSent({ sent: 1000, heard: 1050, now: 1300 })).toBe(true);
	expect(showsWhatWasSent({ sent: 1000, heard: 900, now: 2400 })).toBe(false);
	expect(showsWhatWasSent({ sent: 1000, heard: 900, now: 2500 })).toBe(true);
	expect(showsWhatWasSent({ sent: Number.NEGATIVE_INFINITY, heard: Number.NEGATIVE_INFINITY, now: 5 })).toBe(true);
});

describe("in a shell", () => {
	test("a tap in the line goes there, over a wrapped row, and not into a dimmed suggestion", async () => {
		const { draw, tap } = made();
		await draw("\x1b[?2004h$ echo hello");
		expect(tap(4, 0)).toEqual([["left", 8]]);
		await draw("\x1b[8D");
		expect(tap(9, 0)).toEqual([["right", 5]]);
		await draw("\x1b[8C\x1b[90m world\x1b[39m\x1b[6D");
		expect(tap(17, 0)).toBeNull();
		await draw(`${"a".repeat(40)}`);
		expect(tap(12, 0)).toEqual([["left", 40]]);
	});

	test("nothing goes while a command runs, on the alternate screen, or with the cursor hidden", async () => {
		const { draw, tap } = made();
		await draw("$ cat\r\nabc");
		expect(tap(1, 1)).toBeNull();
		await draw("\x1b[?2004h");
		expect(tap(1, 1)).toEqual([["left", 2]]);
		await draw("\x1b[?25l");
		expect(tap(1, 1)).toBeNull();
		await draw("\x1b[?25h");
		expect(tap(1, 1)).toEqual([["left", 2]]);
		await draw("\x1b[?1049habc");
		expect(tap(1, 1)).toBeNull();
	});

	test("nothing goes before what was typed last shows, nor up in the history", async () => {
		const { terminal, moves, state, draw, tap } = made();
		await draw(`${"old\r\n".repeat(30)}\x1b[?2004h$ echo`);
		moves.sent();
		state.now += 200;
		expect(tap(3, 9)).toBeNull();
		await draw("");
		expect(tap(3, 9)).toEqual([["left", 3]]);
		terminal.scrollLines(-5);
		expect(tap(3, 9)).toBeNull();
		expect(moves.caret()).toBeNull();
	});
});

describe("in an agent's prompt", () => {
	const PROMPT = `\x1b[?2004h\x1b[?25l${RULE}\r\n❯ first line\r\n  second\r\n${RULE}\x1b[3;9H`;

	test("a tap goes by rows and characters, and the hidden cursor still has a place for its ring", async () => {
		const { draw, tap, moves } = made(true);
		await draw(PROMPT);
		expect(tap(7, 1)).toEqual([["left", 6], ["up", 1], ["right", 5]]);
		expect(moves.caret()).toEqual({ row: 2, col: 8 });
	});

	test("on a menu nothing goes, and a cursor that is hidden has no ring", async () => {
		const { draw, tap, moves } = made(true);
		await draw(`\x1b[?2004h\x1b[?25l${RULE}\r\n  Yes\r\n❯ No\x1b[3;3H`);
		expect(tap(1, 2)).toBeNull();
		expect(moves.caret()).toBeNull();
		await draw("\x1bc");
		expect(moves.caret()).toEqual({ row: 0, col: 0 });
		moves.dispose();
	});
});

test("the program's cell behind a point is found where the page is scrolled to, and none for the history (issue 1209)", () => {
	const at = (viewportY: number, point: { x: number; y: number }) => programCellAt(point, {
		source: { rows: 24, buffer: { active: { baseY: 100 } } } as never,
		display: { cols: 40, rows: 10, buffer: { active: { viewportY } } } as never,
		// The page's row 8 shows the program's row 1, from its column 18 on, and row 2 the history's.
		cells: { toSource: ({ row, col }) => row === 8 ? { row: 101, col: 18 + col } : row === 2 ? { row: 99, col } : null, toDisplay: () => null },
		screen: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) }) as never,
	});
	expect(at(5, { x: 25, y: 70 })).toEqual({ row: 1, col: 20 });
	// Read back three rows: the same line is three rows lower on the page.
	expect(at(2, { x: 25, y: 130 })).toEqual({ row: 1, col: 20 });
	expect([at(0, { x: 25, y: 50 }), at(5, { x: 25, y: 5 }), at(5, { x: 900, y: 70 }), at(5, { x: 25, y: -5 })]).toEqual([null, null, null, null]);
});

test("the cell behind a point is a row off while the program has scrolled and the page is not painted (issue 1209)", () => {
	const source = { rows: 24, buffer: { active: { baseY: 100 } } };
	const at = () => programCellAt({ x: 5, y: 90 }, {
		source: source as never,
		display: { cols: 40, rows: 10, buffer: { active: { viewportY: 0 } } } as never,
		cells: { toSource: ({ row, col }) => ({ row: 100 + row, col }), toDisplay: () => null },
		screen: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) }) as never,
	});
	expect(at()).toEqual({ row: 4, col: 0 });
	source.buffer.active.baseY = 101;
	expect(at()).toEqual({ row: 3, col: 0 });
});

describe("on the screen the phone wraps (issue 1220)", () => {
	/** The program's row 1 from column 20 on shows on the page's row 3, from column 2. */
	function wrapped(viewportY = 5) {
		const aimed: { x: number; y: number }[] = [];
		const program = { row: 1, col: 20 } as { row: number; col: number } | null;
		const state = { caret: program };
		const moves = onPage({
			heard() {}, sent() {}, dispose() {},
			aim: point => (aimed.push(point), [["left", 1]]),
			caret: () => state.caret,
		}, {
			source: { buffer: { active: { baseY: 100 } } } as never,
			display: { cols: 40, rows: 10, buffer: { active: { viewportY, baseY: 5 } } } as never,
			cells: {
				// The line ends at column 10 of the page: past it, the cell is the last one's.
				toSource: ({ row, col }) => row === 8 ? { row: 101, col: 18 + Math.min(col, 10) } : null,
				toDisplay: ({ row, col }) => row === 101 ? { row: 8, col: col - 18 } : row === 99 ? { row: 1, col } : null,
			},
			screen: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) }) as never,
		});
		return { moves, aimed, state };
	}

	test("a tap is asked of the program's cell behind it, and the ring goes to where the cursor's cell shows", () => {
		const { moves, aimed, state } = wrapped();
		expect(moves.aim({ x: 53, y: 70 })).toEqual([["left", 1]]);
		expect(aimed).toEqual([{ x: 23.3, y: 1.5 }]);
		expect(moves.aim({ x: 53, y: 5 })).toBeNull();
		expect(moves.caret()).toEqual({ row: 3, col: 2 });
		// Over the screen on the page, gone from the program's rows, or hidden: no ring.
		for (const caret of [{ row: -1, col: 0 }, { row: 7, col: 0 }, null]) {
			state.caret = caret;
			expect(moves.caret()).toBeNull();
		}
	});

	test("a tap past the end of a line the phone broke goes behind its last letter", () => {
		const { moves, aimed } = wrapped();
		// The cell under the finger maps to one that shows further left: the line ended there.
		moves.aim({ x: 203, y: 70 });
		expect(aimed).toEqual([{ x: 29, y: 1.5 }]);
	});

	test("a tap on history shown above the program's screen sends nothing (issue 1191)", () => {
		const aimed: unknown[] = [];
		const moves = onPage({ heard() {}, sent() {}, dispose() {}, caret: () => null, aim: point => (aimed.push(point), [["left", 1]]) }, {
			source: { buffer: { active: { baseY: 100 } } } as never,
			display: { cols: 40, rows: 10, buffer: { active: { viewportY: 5, baseY: 5 } } } as never,
			cells: { toSource: ({ col }) => ({ row: 99, col }), toDisplay: () => null },
			screen: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) }) as never,
		});
		expect([moves.aim({ x: 53, y: 70 }), aimed]).toEqual([null, []]);
	});

	test("up in the history there is neither", () => {
		const { moves } = wrapped(2);
		expect([moves.aim({ x: 53, y: 70 }), moves.caret()]).toEqual([null, null]);
	});
});

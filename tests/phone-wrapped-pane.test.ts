import { describe, expect, test } from "bun:test";
import { restSideways, sideRest, topShowing } from "../src/phone/terminal-place";
import { createWrappedPane, heldWhile } from "../src/phone/terminal-wrapped";

// What the Terminal screen's pane asks of a wrapped terminal (issue 1220), with stand-ins for the page and xterm.

/** A pane 390 wide and a screen of 100 cells of 7 pixels and rows of 16, its first row at the content's top. */
function made(options: { columns?: number; wrapAt?: number | null } = {}) {
	const active = { viewportY: 40, baseY: 50 };
	const shown = {
		cols: 100, rows: 10, buffer: { active },
		scrollToLine: (line: number) => void (active.viewportY = line),
		scrollLines: (by: number) => void (active.viewportY += by),
	};
	const scroller = { scrollTop: 0, clientWidth: 390, getBoundingClientRect: () => ({ top: 0 }) };
	const host = { style: { width: "" } };
	/** Where each of the program's rows shows, and which of its cells a line starts with. A line not here shows none. */
	const rows = new Map<number, number>([[3, 41], [4, 42]]);
	let hushed = 0;
	const pane = createWrappedPane({
		mirror: {
			columns: () => options.columns ?? 50,
			drawingAnew: () => false,
			toSource: ({ row }) => {
				const found = [...rows].find(([, line]) => line === row);
				return found === undefined ? null : { row: found[0], col: 0 };
			},
			toDisplay: ({ row }) => rows.has(row) ? { row: rows.get(row)!, col: 0 } : null,
		},
		program: { rows: 5, buffer: { active: { baseY: 2 } } } as never,
		shown: shown as never,
		scroller: scroller as never,
		host: host as never,
		screen: () => ({ getBoundingClientRect: () => ({ top: -scroller.scrollTop, width: 700 }) }) as never,
		padding: () => 16,
		rowHeight: () => 16,
		wrapAt: () => options.wrapAt === undefined ? 50 : options.wrapAt,
		hush: () => void (hushed += 1),
	});
	return { pane, active, scroller, host, rows, hushed: () => hushed };
}

describe("how far the pane scrolls sideways", () => {
	test("to the end of the widest line drawn, never narrower than the pane", () => {
		const wide = made({ columns: 80 });
		wide.pane.clip();
		expect(wide.host.style.width).toBe("576px");
		wide.pane.clip();
		expect(wide.hushed()).toBe(1);
		const narrow = made({ columns: 20 });
		narrow.pane.clip();
		expect(narrow.host.style.width).toBe("390px");
	});

	test("as far as the screen is wide where nothing is wrapped, or a line fills it", () => {
		for (const options of [{ wrapAt: null }, { columns: 100 }]) {
			const { pane, host, hushed } = made(options);
			pane.clip();
			expect([host.style.width, hushed()]).toEqual(["", 0]);
		}
	});
});

describe("the line a person reads at", () => {
	test("is found by the program's cell, past lines that show none, and put back where the cell shows now", () => {
		const { pane, active, scroller, rows } = made();
		// Four pixels into the first row on the page, which shows no cell: the one under it does.
		scroller.scrollTop = 4;
		const reading = pane.reading(scroller.scrollTop)!;
		expect(reading).toEqual({ cell: { row: 3, col: 0 }, line: 41, viewport: 40, below: 0.75 });
		expect(pane.reading(scroller.scrollTop, true)).toBeNull();
		// The same numbers as before: the pane stays.
		const place = { following: false, top: 4 };
		expect(pane.readOn(reading, place)).toBe(place);
		rows.set(3, 60);
		rows.set(4, 61);
		// Past the newest screenful: the view goes there, and the line stands as far below the edge as it did.
		expect(pane.readOn(reading, place)).toEqual({ following: false, top: (60 - 50 - 0.75) * 16 });
		expect(active.viewportY).toBe(50);
	});

	test("is found on the viewport's lines where the screen stands low in the pane (issue 1191)", () => {
		const { pane, scroller } = made();
		// The screen starts five rows under the pane's edge: line 41 is six rows down.
		scroller.scrollTop = -80;
		expect(pane.reading(scroller.scrollTop)).toEqual({ cell: { row: 3, col: 0 }, line: 41, viewport: 40, below: 6 });
	});

	test("is none where no line shows a cell, and nothing is put back for one the program dropped", () => {
		const { pane, rows } = made();
		const reading = pane.reading(0)!;
		const place = { following: false, top: 0 };
		rows.clear();
		expect([pane.reading(0), pane.readOn(reading, place), pane.readOn(null, place)]).toEqual([null, place, place]);
	});

	test("is kept as the program's row, and gone back to on the line that has it", () => {
		const { pane, active } = made();
		const spots: ({ top: number; line?: number } | null)[] = [{ top: 9, line: 42 }, { top: 9, line: 7 }, { top: 9 }, null];
		expect(spots.map(spot => pane.programSpot(spot))).toEqual([{ top: 9, line: 4 }, { top: 9, line: 7 }, { top: 9 }, null]);
		const to = (row: number | undefined) => (pane.goBack(row), active.viewportY);
		expect([to(3), to(undefined), to(12), to(99)]).toEqual([41, 41, 12, 50]);
	});

	test("wraps only where the columns it wraps at are fewer than the screen's", () => {
		expect([made().pane.wraps(), made({ wrapAt: 100 }).pane.wraps(), made({ wrapAt: null }).pane.wraps()]).toEqual([true, false, false]);
	});
});

test("the wheel's cell is the program's behind the one on the page, or its row kept on the screen", () => {
	const { pane, active } = made();
	active.baseY = 40;
	expect(pane.programCell(6, 2)).toEqual({ col: 0, row: 2 });
	expect(pane.programCell(6, 9)).toEqual({ col: 6, row: 4 });
});

test("a wrapped pane rests at its left edge or well in, and one that wraps nothing where it is (issue 1161)", () => {
	const sideways = { paneWidth: 400, cell: 8, padding: 8 };
	expect([restSideways(0, sideways), restSideways(50, sideways), restSideways(150, sideways), restSideways(150, sideways, true), restSideways(150, { ...sideways, cell: 0 })]).toEqual([0, 0, 144, 152, 0]);
	expect([sideRest(() => true, () => sideways)(50), sideRest(() => false, () => sideways)(50)]).toEqual([0, 50]);
});

test("a cursor high in a long prompt keeps its row in the pane (issue 1161)", () => {
	const rowTop = (row: number) => row * 20 - 4;
	expect([25, 10, 0].map(row => topShowing(300, { row }, rowTop))).toEqual([300, 196, 0]);
	expect(topShowing(300, null, rowTop)).toBe(300);
});

test("the columns lines wrap at are held while a pinch draws its sizes", () => {
	let pinching = false;
	let columns = 50;
	const wrapAt = heldWhile(() => pinching, () => columns);
	pinching = true;
	expect(wrapAt()).toBe(50);
	columns = 40;
	expect(wrapAt()).toBe(50);
	pinching = false;
	expect(wrapAt()).toBe(40);
});

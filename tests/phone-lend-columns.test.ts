import { describe, expect, test } from "bun:test";
import { createLender, steadyColumns } from "../src/phone/lend-columns";
import { restSideways, sideRest, topShowing } from "../src/phone/terminal-place";

/* Issues 862 and 1161: when a Terminal screen asks the desktop for columns, and where its pane rests. */

function made(fits: boolean) {
	const state = { cols: 51 as number | null, hidden: false, taken: false, heard: true };
	const given: unknown[] = [];
	const act = { current: true };
	const open = () => createLender({
		fits, columns: () => state.cols, hidden: () => state.hidden,
		async give(...call) {
			given.push(call);
			return state.heard;
		},
		taken: { get: () => state.taken, set: taken => void (state.taken = taken) },
		act,
	});
	return { state, given, lender: open(), open };
}

/** What was asked is answered. */
const heard = () => Bun.sleep(0);

describe("asking for columns", () => {
	test("the phone's own width is taken once, kept at new columns, and given back once", async () => {
		const { state, given, lender } = made(true);
		lender.ask();
		await heard();
		lender.ask();
		state.cols = 40;
		lender.ask();
		lender.giveBack();
		lender.giveBack();
		expect(given).toEqual([[51, "take"], [40, "keep"], [null]]);
	});

	test("a reconnect only keeps the width, which the desktop may refuse, until a person's act", async () => {
		const { given, lender, open } = made(true);
		lender.ask();
		await heard();
		const next = open();
		next.ask();
		next.lost();
		next.take();
		expect(given).toEqual([[51, "take"], [51, "keep"], [51, "take"]]);
	});

	test("an act the desktop never heard of still takes the width on the next connection", async () => {
		const { state, given, lender, open } = made(true);
		state.heard = false;
		lender.ask();
		await heard();
		state.heard = true;
		open().ask();
		await heard();
		open().ask();
		expect(given).toEqual([[51, "take"], [51, "take"], [51, "keep"]]);
	});

	test("only lent, no fit is said, as before", () => {
		const { given, lender } = made(false);
		lender.ask();
		expect(given).toEqual([[51]]);
	});

	test("nothing is asked while the page is out of sight or no cell is measured", () => {
		const { state, given, lender } = made(true);
		state.hidden = true;
		lender.ask();
		state.hidden = false;
		state.cols = null;
		lender.ask();
		lender.giveBack();
		expect(given).toEqual([]);
	});

	test("once the desktop has its width back only a person's act asks again, also after a reconnect", () => {
		const { state, given, lender } = made(true);
		lender.ask();
		lender.lost();
		state.cols = 40;
		lender.ask();
		lender.giveBack();
		expect(given).toEqual([[51, "take"]]);
		expect(state.taken).toBe(true);
		lender.take();
		expect(given.slice(1)).toEqual([[40, "take"]]);
		expect(state.taken).toBe(false);
	});
});

test("columns that show whole stay as they are when the measure is one off, so two widths never take turns", () => {
	expect(steadyColumns({ measured: 52, asked: 51, shown: 51, overflows: false })).toBe(51);
	expect(steadyColumns({ measured: 50, asked: 51, shown: 51, overflows: true })).toBe(50);
	expect(steadyColumns({ measured: 53, asked: 51, shown: 51, overflows: false })).toBe(53);
	expect(steadyColumns({ measured: 52, asked: 51, shown: 100, overflows: false })).toBe(52);
	expect(steadyColumns({ measured: 9, asked: null, shown: 100, overflows: true })).toBe(20);
});

test("a pane rests at its left edge, or well in at the start of a column", () => {
	const at = { paneWidth: 400, cell: 7, padding: 8 };
	expect(restSideways(0, at)).toBe(0);
	expect(restSideways(12, at)).toBe(0);
	expect(restSideways(99, at)).toBe(0);
	expect(restSideways(120, at)).toBe(8 + 16 * 7);
	// Gone to for the cursor, it goes on, or the cursor would be out of view.
	expect(restSideways(12, at, true)).toBe(8 + 14 * 7);
	expect(restSideways(121, at, true)).toBe(8 + 17 * 7);
	expect(restSideways(120, { ...at, cell: 0 })).toBe(0);
	// Off, it rests wherever it is.
	expect([sideRest(true, () => at)(12), sideRest(false, () => at)(12)]).toEqual([0, 12]);
});

test("a cursor high in a long prompt keeps its row in the pane", () => {
	const rowTop = (row: number) => row * 20 - 4;
	expect(topShowing(300, { row: 25 }, rowTop)).toBe(300);
	expect(topShowing(300, { row: 10 }, rowTop)).toBe(196);
	expect(topShowing(300, { row: 0 }, rowTop)).toBe(0);
	expect(topShowing(300, null, rowTop)).toBe(300);
});

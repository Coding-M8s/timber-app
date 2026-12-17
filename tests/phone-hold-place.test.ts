import { describe, expect, test } from "bun:test";
import { DIFF_PLACES, type Debt, LIST_PLACES, type PlacedRow, payOrOwe, rowAtTop, settleDebt, shiftOfRow, topRow } from "../src/phone/use-hold-place";

/** Just enough of an element for the key functions: its attributes. */
const element = (attributes: Record<string, string>) => ({ getAttribute: (name: string) => attributes[name] ?? null }) as unknown as Element;
const rows = (...tops: [string, number][]): PlacedRow[] => tops.map(([key, top]) => ({ key, top, bottom: top + 40 }));

describe("holding the place in a list that updates", () => {
	test("the row at the top is the first one that reaches into the view, with how far below the top it starts", () => {
		const list = rows(["a", -100], ["b", -60], ["c", -20], ["d", 20]);
		expect(rowAtTop(0, list)).toEqual({ kind: "row", key: "c", offset: -20 });
		expect(rowAtTop(500, list)).toBeNull();
	});

	test("a row that moved down is held by scrolling down as far, found by its key and not its place in the list", () => {
		const held = { key: "c", offset: -20 };
		// Two rows were added above: c is now two rows (80) lower, and the list is 80 longer.
		expect(shiftOfRow(held, 0, rows(["x", -180], ["y", -140], ["a", -100], ["b", -60], ["c", 60]))).toBe(80);
		// Rows removed above: it moved up.
		expect(shiftOfRow(held, 0, rows(["c", -60]))).toBe(-40);
		expect(shiftOfRow(held, 0, rows(["a", -100], ["c", -20]))).toBe(0);
	});

	test("a row that is gone leaves the pixel place as it is", () => {
		expect(shiftOfRow({ key: "c", offset: -20 }, 0, rows(["a", 0], ["b", 40]))).toBe(0);
	});

	test("a file is keyed by area and path, so a staged and an unstaged row of one path differ", () => {
		const staged = LIST_PLACES.keyOf(element({ "data-file-path": "a.txt", "data-file-area": "staged" }));
		const unstaged = LIST_PLACES.keyOf(element({ "data-file-path": "a.txt", "data-file-area": "unstaged" }));
		expect(staged).not.toBe(unstaged);
		expect(LIST_PLACES.keyOf(element({ "data-worktree-path": "/w" }))).toBe("worktree\0/w");
		expect(LIST_PLACES.keyOf(element({ "data-session": "s1" }))).toBe("session\0s1");
		expect(LIST_PLACES.keyOf(element({}))).toBeNull();
	});

	test("a diff line is keyed by its section and old line number, and an added line has none", () => {
		expect(DIFF_PLACES.keyOf(element({ "data-section": "1", "data-old-line": "40" }))).toBe("1\x0040");
		expect(DIFF_PLACES.keyOf(element({ "data-section": "0", "data-old-line": "40" }))).not.toBe(DIFF_PLACES.keyOf(element({ "data-section": "1", "data-old-line": "40" })));
		expect(DIFF_PLACES.keyOf(element({ "data-section": "0" }))).toBeNull();
	});
});

describe("which rows of a long diff are measured", () => {
	test("a block above the view is passed over, and so are the blocks after the one with the line at the top", () => {
		const measured: string[] = [];
		const line = (old: string, top: number) => ({
			closest: () => null,
			getAttribute: (name: string) => (name === "data-old-line" ? old : name === "data-section" ? "0" : null),
			getBoundingClientRect: () => (measured.push(old), { top, bottom: top + 20 }),
		});
		const block = (top: number, height: number, lines: unknown[]) => ({ getBoundingClientRect: () => ({ top, bottom: top + height }), querySelectorAll: () => lines });
		const blocks = [block(-100, 40, [line("1", -100), line("2", -80)]), block(-60, 80, [line("3", -10), line("4", 10)]), block(20, 20, [line("5", 20)])];
		const box = { querySelectorAll: () => blocks } as unknown as HTMLElement;
		expect(topRow(box, 0, DIFF_PLACES)).toEqual({ kind: "row", key: "0\x003", offset: -10 });
		expect(measured).toEqual(["3", "4"]);
	});

	test("a list with no row in the view holds none", () => {
		expect(topRow({ querySelectorAll: () => [] } as unknown as HTMLElement, 0, DIFF_PLACES)).toBeNull();
		expect(topRow({ querySelectorAll: () => [] } as unknown as HTMLElement, 0, LIST_PLACES)).toBeNull();
	});
});

describe("a thing lifted by a drag (issue 913)", () => {
	/** A worktree row as the list has it; `lifted` is whether it is inside a `[data-lifted]` thing. */
	const row = (path: string, top: number, lifted: boolean) => ({
		closest: (selector: string) => (lifted && selector === "[data-lifted]" ? {} : null),
		getAttribute: (name: string) => (name === "data-worktree-path" ? path : null),
		getBoundingClientRect: () => ({ top, bottom: top + 40 }),
	});

	test("its rows are not what the place is held by, since the thing moves", () => {
		const box = { querySelectorAll: () => [row("/a", 0, true), row("/b", 40, true), row("/c", 80, false)] } as unknown as HTMLElement;
		expect(topRow(box, 0, LIST_PLACES)).toEqual({ kind: "row", key: "worktree\0/c", offset: 80 });
		const none = { querySelectorAll: () => [row("/a", 0, true)] } as unknown as HTMLElement;
		expect(topRow(none, 0, LIST_PLACES)).toBeNull();
	});

	/** A list scrolled to 100, with or without a lifted thing in it, and what its fingers hold back. */
	const held = (lifted: boolean) => {
		const box = { scrollTop: 100, querySelector: () => (lifted ? {} : null) };
		const debt: Debt = { owed: 0, dragged: false };
		return { box, debt, update: (shift: number, touching: boolean) => payOrOwe(box as unknown as HTMLElement, debt, shift, touching), leave: () => settleDebt(box as unknown as HTMLElement, debt) };
	};

	test("with no finger down the list scrolls after an update at once, and not at all when no row moved", () => {
		const list = held(false);
		list.update(40, false);
		expect(list.box.scrollTop).toBe(140);
		list.update(0, false);
		expect(list.box.scrollTop).toBe(140);
		expect(list.debt).toEqual({ owed: 0, dragged: false });
	});

	test("under a finger nothing scrolls, and all of it is paid once when the finger leaves", () => {
		const list = held(false);
		list.update(40, true);
		list.update(-10, true);
		expect(list.box.scrollTop).toBe(100);
		list.leave();
		expect(list.box.scrollTop).toBe(130);
		list.leave();
		expect(list.box.scrollTop).toBe(130);
	});

	test("after a drag what is owed is let go, and the next touch owes again", () => {
		const list = held(true);
		list.update(40, true);
		list.leave();
		expect(list.box.scrollTop).toBe(100);
		expect(list.debt).toEqual({ owed: 0, dragged: false });
	});
});

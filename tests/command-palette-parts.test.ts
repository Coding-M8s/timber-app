import { describe, expect, test } from "bun:test";
import { followPointer, groupStarts, paletteKeyAction, paletteRowLook } from "../src/mainview/components/command-palette-parts";
import type { PaletteGroup, PaletteMatch } from "../src/mainview/palette";

const at = (change: Partial<{ query: string; scoped: boolean; rows: number; current: number }> = {}) => ({ query: "", scoped: false, rows: 5, current: 2, ...change });

describe("a key in the palette's box", () => {
	test("Enter runs the highlighted entry", () => {
		expect(paletteKeyAction("Enter", at())).toEqual({ kind: "choose" });
		expect(paletteKeyAction("Enter", at({ rows: 0, query: "x" }))).toEqual({ kind: "choose" });
	});

	test("Backspace widens the scope only in the empty box of a scoped palette", () => {
		expect(paletteKeyAction("Backspace", at({ scoped: true }))).toEqual({ kind: "widen" });
		expect(paletteKeyAction("Backspace", at({ scoped: true, query: "re" }))).toBeNull();
		expect(paletteKeyAction("Backspace", at({ scoped: false }))).toBeNull();
	});

	test("Home and End move the caret while the box has text, and the list once it is empty", () => {
		expect(paletteKeyAction("Home", at({ query: "re" }))).toBeNull();
		expect(paletteKeyAction("End", at({ query: "re" }))).toBeNull();
		expect(paletteKeyAction("Home", at())).toEqual({ kind: "move", next: 0 });
		expect(paletteKeyAction("End", at())).toEqual({ kind: "move", next: 4 });
	});

	test("the arrows move the highlight and wrap, and other keys do nothing", () => {
		expect(paletteKeyAction("ArrowDown", at({ query: "re" }))).toEqual({ kind: "move", next: 3 });
		expect(paletteKeyAction("ArrowUp", at({ current: 0 }))).toEqual({ kind: "move", next: 4 });
		expect(paletteKeyAction("ArrowDown", at({ rows: 0 }))).toBeNull();
		expect(paletteKeyAction("a", at())).toBeNull();
	});
});

describe("the palette's rows", () => {
	const group = (count: number): PaletteGroup => ({ heading: null, matches: Array.from({ length: count }, () => ({}) as PaletteMatch) });

	test("are numbered across the headings, each group from where the last one ended", () => {
		expect(groupStarts([])).toEqual([]);
		expect(groupStarts([group(2), group(0), group(3), group(1)])).toEqual([0, 2, 2, 5]);
	});

	test("follow the pointer only once it moved, so a list scrolling under a still pointer highlights nothing", () => {
		const pointer: { current: { x: number; y: number } | null } = { current: null };
		expect(followPointer(pointer, { screenX: 10, screenY: 20 })).toBe(false);
		expect(pointer.current).toEqual({ x: 10, y: 20 });
		expect(followPointer(pointer, { screenX: 10, screenY: 20 })).toBe(false);
		expect(followPointer(pointer, { screenX: 11, screenY: 20 })).toBe(true);
		expect(pointer.current).toEqual({ x: 11, y: 20 });
	});

	test("look highlighted, off, and as a worktree as they are", () => {
		expect(paletteRowLook({ kind: "action", disabledReason: null }, false)).toEqual({ className: "palette-row", disabled: undefined, labelClassName: "palette-label" });
		expect(paletteRowLook({ kind: "worktree", disabledReason: "Not now." }, true)).toEqual({ className: "palette-row active disabled", disabled: true, labelClassName: "palette-label worktree" });
	});
});

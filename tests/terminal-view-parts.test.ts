import { expect, test } from "bun:test";
import { sessionMenuItemLook } from "../src/mainview/components/TerminalPanel";
import { bufferRow, drawnSize, releasedSelection, showTerminalSize, usesTerminal, wholeSize } from "../src/mainview/terminal-view";

const line = (text: string, isWrapped = false) => ({
	length: text.length,
	isWrapped,
	getCell: (column: number) => (column === 1 ? undefined : { getChars: () => text[column]!, getWidth: () => 1 }),
});

test("bufferRow reads a line's cells and whether it wraps, and nothing past either end", () => {
	const buffer = { getLine: (index: number) => (index === 0 ? line("ab", true) : undefined) };
	expect(bufferRow(buffer, 0)).toEqual({ cells: [{ chars: "a", width: 1 }, { chars: "", width: 1 }], wrapped: true });
	expect(bufferRow(buffer, 1)).toBeUndefined();
	expect(bufferRow(buffer, -1)).toBeUndefined();
});

test("releasedSelection copies only a selection the press made", () => {
	const at = { start: { x: 0, y: 0 }, end: { x: 3, y: 0 } };
	const terminal = (has: boolean, position = at) => ({ hasSelection: () => has, getSelectionPosition: () => position, getSelection: () => "abc" });
	expect(releasedSelection(terminal(true), { before: null, cleared: true })).toBe("abc");
	expect(releasedSelection(terminal(false), { before: null, cleared: true })).toBeNull();
	// The press left an old selection as it was: nothing new to copy.
	expect(releasedSelection(terminal(true), { before: at, cleared: false })).toBeNull();
});

test("a + menu entry's mark and detail look follow its kind", () => {
	expect(sessionMenuItemLook({ agent: null }).detailClass).toBe("session-menu-detail");
	expect(sessionMenuItemLook({ agent: "Claude Code" }).detailClass).toBe("session-menu-detail mono");
	expect(sessionMenuItemLook({ agent: "Zellij", multiplexer: true }).mark).not.toBe(sessionMenuItemLook({ agent: "Claude Code" }).mark);
});

test("wholeSize takes only a size xterm's fit could measure", () => {
	expect(wholeSize({ cols: 80, rows: 24 })).toEqual({ cols: 80, rows: 24 });
	expect(wholeSize(undefined)).toBeNull();
	expect(wholeSize({ cols: Number.NaN, rows: 24 })).toBeNull();
	expect(wholeSize({ cols: 80, rows: Number.POSITIVE_INFINITY })).toBeNull();
});

test("drawnSize measures only a pane that is drawn", () => {
	const drawn = { isConnected: true, clientWidth: 800, clientHeight: 400 };
	let asked = 0;
	const propose = () => {
		asked += 1;
		return { cols: 80, rows: 24 };
	};
	for (const hidden of [{ isConnected: false }, { clientWidth: 0 }, { clientHeight: 0 }]) expect(drawnSize({ ...drawn, ...hidden }, propose)).toBeNull();
	expect(asked).toBe(0);
	expect(drawnSize(drawn, propose)).toEqual({ cols: 80, rows: 24 });
	expect(drawnSize(drawn, () => undefined)).toBeNull();
});

test("showTerminalSize draws the lent columns when they are more than the pane's, and goes back to the pane's own (issue 862)", () => {
	const resizes: [number, number][] = [];
	const terminal = {
		cols: 80,
		rows: 24,
		resize(cols: number, rows: number) {
			resizes.push([cols, rows]);
			this.cols = cols;
			this.rows = rows;
		},
	};
	const classes = new Map<string, boolean>();
	const classList = { toggle: (name: string, on?: boolean) => (classes.set(name, on === true), on === true) };
	const pane = { scrollLeft: 30 };
	const host = { classList, parentElement: pane };
	const own = { cols: 80, rows: 24 };

	showTerminalSize(terminal, host, own, 100);
	expect([resizes, classes.get("lent"), pane.scrollLeft]).toEqual([[[100, 24]], true, 30]);
	// The same again resizes nothing.
	showTerminalSize(terminal, host, own, 100);
	expect(resizes).toHaveLength(1);
	// Fewer than the pane has never make it narrower.
	showTerminalSize(terminal, host, own, 60);
	expect([resizes.at(-1), classes.get("lent"), pane.scrollLeft]).toEqual([[80, 24], false, 0]);
	// At a phone's own width (issue 1161), it is exact.
	showTerminalSize(terminal, host, own, 51, true);
	expect([resizes.at(-1), classes.get("lent"), classes.get("phone-fits")]).toEqual([[51, 24], false, true]);
	// Off screen there is no pane to scroll, and the rows are the pane's own.
	showTerminalSize(terminal, { classList, parentElement: null }, { cols: 80, rows: 30 }, 0);
	expect(resizes.at(-1)).toEqual([80, 30]);
});

test("usesTerminal takes a key the program gets, a paste, and a line break for use, not a held key, a shortcut, or a copy (issue 1161)", () => {
	const key = (name: string, more: Partial<KeyboardEvent> = {}) => ({ type: "keydown", key: name, code: "", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...more }) as KeyboardEvent;
	expect(usesTerminal(key("a"), false, false, false)).toBe(true);
	expect(usesTerminal(key("a", { type: "keyup" }), false, false, false)).toBe(false);
	expect(usesTerminal(key("Shift", { shiftKey: true }), false, false, false)).toBe(false);
	expect(usesTerminal(key("p", { ctrlKey: true }), true, false, false)).toBe(false);
	expect(usesTerminal(key("Enter", { shiftKey: true }), true, false, false)).toBe(true);
	expect(usesTerminal(key("V", { code: "KeyV", ctrlKey: true, shiftKey: true }), true, false, false)).toBe(true);
	expect(usesTerminal(key("C", { code: "KeyC", ctrlKey: true, shiftKey: true }), true, false, false)).toBe(false);
	expect(usesTerminal(key("v", { code: "KeyV", ctrlKey: true }), true, false, true)).toBe(true);
});

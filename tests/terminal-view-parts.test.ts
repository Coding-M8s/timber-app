import { expect, test } from "bun:test";
import { sessionMenuItemLook } from "../src/mainview/components/TerminalPanel";
import { bufferRow, releasedSelection } from "../src/mainview/terminal-view";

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

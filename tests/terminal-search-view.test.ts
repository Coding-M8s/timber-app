import { describe, expect, test } from "bun:test";
import type { IDecoration, IDecorationOptions, Terminal } from "@xterm/xterm";
import { searchNeeded } from "../src/mainview/terminal-find";
import { createSearchView, selectionRange } from "../src/mainview/terminal-search-view";

/**
 * The terminal as xterm's search addon sees it (issue 1217), over a pretend
 * terminal. The search in a real one is in ./terminal-find-browser.test.ts.
 */

/** A terminal 10 cells wide with these lines, keeping what is selected and marked. */
function fakeTerminal(type: "normal" | "alternate", lines: string[]) {
	const active = {
		type: type as string,
		getLine: (row: number) => lines[row] === undefined ? undefined : { translateToString: (_trim: boolean, from: number, to: number) => lines[row]!.padEnd(10).slice(from, to) },
	};
	const made: { options: IDecorationOptions; disposed: boolean; dispose(): void }[] = [];
	const state = { selection: undefined as { column: number; row: number; length: number } | undefined, text: "" };
	const terminal = {
		cols: 10,
		buffer: { active },
		select: (column: number, row: number, length: number) => void (state.selection = { column, row, length }),
		clearSelection: () => void (state.selection = undefined),
		getSelection: () => state.text,
		getSelectionPosition: () => state.selection && selectionRange(state.selection.column, state.selection.row, state.selection.length, 10),
		registerDecoration(options: IDecorationOptions) {
			const listeners: (() => void)[] = [];
			const entry = {
				options,
				disposed: false,
				dispose() {
					if (entry.disposed) return;
					entry.disposed = true;
					for (const listener of listeners) listener();
				},
			};
			made.push(entry);
			return { marker: options.marker, onDispose: (listener: () => void) => void listeners.push(listener), dispose: entry.dispose } as unknown as IDecoration;
		},
	};
	return { terminal: terminal as unknown as Terminal, state, made };
}

const view = (type: "normal" | "alternate", lines: string[] = []) => {
	const fake = fakeTerminal(type, lines);
	return { ...fake, search: createSearchView(fake.terminal, color => color === "current") };
};
const mark = (line: number, x: number, width: number, backgroundColor = "match") => ({ marker: { line }, x, width, backgroundColor }) as unknown as IDecorationOptions;

describe("what a write needs of a search", () => {
	test("on the alternate screen, a search at once while it is quick, and else only the changed marks taken off", () => {
		expect(searchNeeded({ alternate: true, held: false }, 0)).toBe("now");
		expect(searchNeeded({ alternate: true, held: false }, 8)).toBe("now");
		expect(searchNeeded({ alternate: true, held: false }, 9)).toBe("drop");
	});

	test("on the normal screen, or while drawing is held back, only the timer's search", () => {
		expect(searchNeeded({ alternate: false, held: false }, 0)).toBe("later");
		expect(searchNeeded({ alternate: true, held: true }, 0)).toBe("later");
	});
});

describe("a selection's end", () => {
	test("is on its row, or wraps to the rows after, and stays on the right edge when it ends there", () => {
		expect(selectionRange(2, 5, 4, 10)).toEqual({ start: { x: 2, y: 5 }, end: { x: 6, y: 5 } });
		expect(selectionRange(6, 5, 4, 10)).toEqual({ start: { x: 6, y: 5 }, end: { x: 10, y: 5 } });
		expect(selectionRange(8, 5, 4, 10)).toEqual({ start: { x: 8, y: 5 }, end: { x: 2, y: 6 } });
		expect(selectionRange(8, 5, 12, 10)).toEqual({ start: { x: 8, y: 5 }, end: { x: 10, y: 6 } });
		expect(selectionRange(8, 5, 13, 10)).toEqual({ start: { x: 8, y: 5 }, end: { x: 1, y: 7 } });
	});
});

describe("the terminal the search addon sees", () => {
	test("tells it of no output, new size, or line feed, and keeps how it drops its copy of the lines", () => {
		const { search } = view("alternate");
		let dropped = 0;
		for (const event of ["onWriteParsed", "onResize", "onLineFeed"] as const) search.terminal[event]((() => {
			throw new Error("told");
		}) as never).dispose();
		search.forget();
		search.terminal.onCursorMove(() => dropped++).dispose();
		search.forget();
		expect(dropped).toBe(1);
	});

	test("on the alternate screen keeps the addon's selection without making one", () => {
		const { search, state } = view("alternate");
		search.terminal.select(8, 2, 4);
		expect(state.selection).toBeUndefined();
		expect(search.terminal.getSelectionPosition()).toEqual({ start: { x: 8, y: 2 }, end: { x: 2, y: 3 } });
		search.terminal.clearSelection();
		expect(search.terminal.getSelectionPosition()).toBeUndefined();
		search.terminal.select(1, 1, 1);
		search.release();
		expect(search.terminal.getSelectionPosition()).toBeUndefined();
	});

	test("on the normal screen selects and clears for real", () => {
		const { search, state } = view("normal");
		search.terminal.select(1, 2, 3);
		expect(state.selection).toEqual({ column: 1, row: 2, length: 3 });
		expect(search.terminal.getSelectionPosition()).toEqual({ start: { x: 1, y: 2 }, end: { x: 4, y: 2 } });
		search.terminal.clearSelection();
		expect(state.selection).toBeUndefined();
	});

	test("takes over a selection of the text searched, on the alternate screen only, in any case", () => {
		const alternate = view("alternate");
		alternate.state.selection = { column: 8, row: 1, length: 4 };
		alternate.state.text = "Word";
		alternate.search.keep("other");
		expect(alternate.state.selection).toBeDefined();
		alternate.search.keep("word");
		expect(alternate.state.selection).toBeUndefined();
		expect(alternate.search.terminal.getSelectionPosition()).toEqual({ start: { x: 8, y: 1 }, end: { x: 2, y: 2 } });

		const normal = view("normal");
		normal.state.selection = { column: 0, row: 0, length: 4 };
		normal.state.text = "word";
		normal.search.keep("word");
		expect(normal.state.selection).toBeDefined();
	});

	test("draws the current match's mark over the others on the alternate screen only", () => {
		for (const [type, layer] of [["alternate", "top"], ["normal", undefined]] as const) {
			const { search, made } = view(type, ["needle"]);
			search.terminal.registerDecoration(mark(0, 0, 6, "current"));
			search.terminal.registerDecoration(mark(0, 0, 6));
			expect(made.map(each => each.options.layer)).toEqual([layer, undefined]);
		}
	});

	test("pins a mark of the alternate screen to its row, and leaves one let go of marking no cell", () => {
		const { search, made } = view("alternate", ["needle"]);
		const marker = { line: 0 };
		search.terminal.registerDecoration({ marker, x: 0, width: 6 } as unknown as IDecorationOptions);
		marker.line = -1;
		expect(made[0]!.options.marker.line).toBe(0);
		expect(made[0]!.options.marker.isDisposed).toBe(false);
		made[0]!.dispose();
		expect(made[0]!.options.width).toBe(0);
		expect(made[0]!.options.marker.line).toBe(0);
	});

	test("takes off the marks of changed cells, a wrapped match's both rows, and no others", () => {
		const lines = ["a needle", "      need", "le", "needle"];
		const { search, made } = view("alternate", lines);
		search.terminal.registerDecoration(mark(0, 2, 6));
		// Wrapped: from the right edge of one row to the start of the next.
		search.terminal.registerDecoration(mark(1, 6, 4));
		search.terminal.registerDecoration(mark(2, 0, 2));
		search.terminal.registerDecoration(mark(3, 0, 6));
		search.dropChanged();
		expect(made.map(each => each.disposed)).toEqual([false, false, false, false]);
		lines[2] = "ss";
		search.dropChanged();
		expect(made.map(each => each.disposed)).toEqual([false, true, true, false]);
		lines.length = 0;
		search.dropChanged();
		expect(made.map(each => each.disposed)).toEqual([true, true, true, true]);
	});
});

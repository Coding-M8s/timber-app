import { describe, expect, test } from "bun:test";
import { agentWrappedPath } from "../src/mainview/terminal-sample";
import { type Cell, MAX_JOINED_ROWS, type TerminalRow, continuesAbove, filledToEnd, findFilePaths, joinRows, lineAround, pathsOnRow, placeOf } from "../src/mainview/terminal-paths";

const paths = (text: string) => findFilePaths(text).map(found => found.path);

describe("findFilePaths", () => {
	test("finds relative and absolute paths with their place in the line", () => {
		const text = "Wrote docs/plan.md and ./notes/report.txt to /home/me/app/out.log";
		expect(findFilePaths(text)).toEqual([
			{ start: 6, end: 18, path: "docs/plan.md", line: null, column: null },
			{ start: 23, end: 41, path: "./notes/report.txt", line: null, column: null },
			{ start: 45, end: 65, path: "/home/me/app/out.log", line: null, column: null },
		]);
	});

	test("finds an agent's full path to scratch notes outside the worktree whole", () => {
		const path = "/tmp/claude-1000/-home-me-Projects-app/3e425b87-a055/scratchpad/issue-worktree-tags.md";
		expect(paths(`Wrote the notes to ${path}.`)).toEqual([path]);
	});

	test("finds a name alone, and keeps a line number apart", () => {
		expect(findFilePaths("see README.md")).toEqual([{ start: 4, end: 13, path: "README.md", line: null, column: null }]);
		expect(findFilePaths("src/app.ts:12:4 error")).toEqual([{ start: 0, end: 15, path: "src/app.ts", line: 12, column: 4 }]);
		expect(findFilePaths("at (src/app.ts:7)")).toEqual([{ start: 4, end: 16, path: "src/app.ts", line: 7, column: null }]);
	});

	test("keeps the line and the column an agent points at", () => {
		const at = (text: string) => findFilePaths(text).map(({ path, line, column }) => ({ path, line, column }));
		expect(at("See src/shared/engine.ts:45.")).toEqual([{ path: "src/shared/engine.ts", line: 45, column: null }]);
		expect(at("in src/mainview/store/store.ts:1770:4, then")).toEqual([{ path: "src/mainview/store/store.ts", line: 1770, column: 4 }]);
		expect(at("docs/design.md:120 and docs/design.md")).toEqual([
			{ path: "docs/design.md", line: 120, column: null },
			{ path: "docs/design.md", line: null, column: null },
		]);
	});

	test("gives the file the line and column to open at, and nothing without a line", () => {
		const [line, column, none] = findFilePaths("src/a.ts:45 src/b.ts:1770:4 README.md");
		expect([line, column, none].map(found => placeOf(found!))).toEqual([{ line: 45, column: null }, { line: 1770, column: 4 }, undefined]);
	});

	test("leaves out a full stop or a bracket after the path", () => {
		expect(paths("Updated src/a.ts.")).toEqual(["src/a.ts"]);
		expect(paths("(see `docs/plan.md`),")).toEqual(["docs/plan.md"]);
		expect(paths("../shared/x.ts")).toEqual(["../shared/x.ts"]);
	});

	test("finds nothing in web addresses, words, versions, or email addresses", () => {
		expect(paths("open https://example.com/docs/plan.md now")).toEqual([]);
		expect(paths("version 1.2.3 and words only")).toEqual([]);
		expect(paths("mail me@example.com")).toEqual([]);
		expect(paths("key#name.ts")).toEqual([]);
	});

	test("finds folders and names that start with a dot", () => {
		expect(paths("wrote .superpowers/plan.md")).toEqual([".superpowers/plan.md"]);
		expect(paths("./.github/workflows/ci.yml")).toEqual(["./.github/workflows/ci.yml"]);
		expect(paths("src/.config/a.ts and /home/me/.cfg/x.toml")).toEqual(["src/.config/a.ts", "/home/me/.cfg/x.toml"]);
		expect(paths("edit .timber.toml")).toEqual([".timber.toml"]);
	});

	test("finds scoped package paths and several on one line", () => {
		expect(paths("node_modules/@xterm/xterm/lib/xterm.js and a.ts")).toEqual(["node_modules/@xterm/xterm/lib/xterm.js", "a.ts"]);
	});
});

/** A row of `width` cells holding `text` from column 1 (or after `indent` empty cells), the rest empty, as a terminal keeps it. */
function row(text: string, width: number, options: { wrapped?: boolean; indent?: number } = {}): TerminalRow {
	const cells: Cell[] = Array.from({ length: options.indent ?? 0 }, () => ({ chars: "", width: 1 }));
	for (const character of text) {
		const wide = /\p{Extended_Pictographic}/u.test(character);
		cells.push({ chars: character, width: wide ? 2 : 1 });
		if (wide) cells.push({ chars: "", width: 0 });
	}
	while (cells.length < width) cells.push({ chars: "", width: 1 });
	return { cells, wrapped: options.wrapped ?? false };
}

/** The rows of a terminal `width` wide, soft wrapped by the terminal as xterm wraps a long line. */
function softWrapped(text: string, width: number): TerminalRow[] {
	const rows: TerminalRow[] = [];
	for (let at = 0; at < text.length; at += width) rows.push(row(text.slice(at, at + width), width, { wrapped: at > 0 }));
	return rows;
}

const screen = (rows: readonly TerminalRow[]) => (index: number) => rows[index];
const linked = (rows: readonly TerminalRow[], index: number) => pathsOnRow(screen(rows), index).map(({ found, start, end }) => ({ path: found.path, line: found.line, start, end }));

describe("joinRows", () => {
	test("maps each character to the column it starts in, after a wide character", () => {
		// "⏺ a.md": the record sign takes two cells, the second empty.
		const cells = [{ chars: "⏺", width: 2 }, { chars: "", width: 0 }, { chars: " ", width: 1 }, { chars: "a", width: 1 }, { chars: ".", width: 1 }, { chars: "m", width: 1 }, { chars: "d", width: 1 }];
		const joined = joinRows([{ cells, wrapped: false }]);
		expect(joined.text).toBe("⏺ a.md");
		const [found] = findFilePaths(joined.text);
		expect(found?.path).toBe("a.md");
		expect(joined.places[found!.start]).toEqual({ row: 0, column: 4 });
		expect(joined.places[found!.end - 1]).toEqual({ row: 0, column: 7 });
	});

	test("reads an empty cell as a space", () => {
		expect(joinRows([{ cells: [{ chars: "", width: 1 }, { chars: "x", width: 1 }], wrapped: false }]).text).toBe(" x");
	});

	test("joins a wrapped row on, each character keeping its row and column", () => {
		const joined = joinRows(softWrapped("abcdefgh", 5));
		expect(joined.text.trimEnd()).toBe("abcdefgh");
		expect(joined.places[4]).toEqual({ row: 0, column: 5 });
		expect(joined.places[5]).toEqual({ row: 1, column: 1 });
	});

	test("leaves out the empty cell a wide character left when it went on to the next row", () => {
		// Five columns: "ab/c" and a folder sign that needs two cells, so it starts the next row.
		const first = row("ab/c", 5);
		const second = row("📁/x.md", 5, { wrapped: true });
		const joined = joinRows([first, second]);
		expect(joined.text.trimEnd()).toBe("ab/c📁/x.md");
		const at = joined.text.indexOf("/x.md");
		expect(joined.places[at]).toEqual({ row: 1, column: 3 });
	});

	test("leaves out the indent of a row a program broke itself, as Claude Code indents its text", () => {
		const joined = joinRows([row("/tmp/a-", 9, { indent: 2 }), row("b/c.md", 9, { indent: 2 })]);
		expect(joined.text.trimEnd()).toBe("  /tmp/a-b/c.md");
		expect(joined.places[9]).toEqual({ row: 1, column: 3 });
	});
});

describe("continuesAbove", () => {
	test("is true for a row the terminal wrapped, and after a row that runs into its last column with the start of a path", () => {
		expect(continuesAbove(row("short", 10), row("x", 10, { wrapped: true }))).toBe(true);
		expect(continuesAbove(row("/tmp/56789", 10), row("x", 10))).toBe(true);
	});

	test("counts a wide character in the last two cells as filling the row", () => {
		expect(filledToEnd(row("01234567📁", 10).cells)).toBe(true);
		expect(filledToEnd(row("0123456 ", 10).cells)).toBe(false);
	});

	test("is false after a full row whose last word, with the start of the next row, would fit on one row", () => {
		// A program moves a word that fits to the next row whole, so a full row ending in a short path is not a word it broke.
		expect(continuesAbove(row("see the file in src/foo.ts", 26), row("and then more", 26, { indent: 2 }))).toBe(false);
		expect(continuesAbove(row("one two src/a.ts", 16), row("src/b.ts", 16))).toBe(false);
		// Box drawing that fills its rows.
		expect(continuesAbove(row("│ a.md        │", 15), row("│ b.md        │", 15))).toBe(false);
	});

	test("is true when the word across the break is longer than the row has room for", () => {
		expect(continuesAbove(row("/a/bbbbbbbbbbbb", 15, { indent: 2 }), row("cc.md", 15, { indent: 2 }))).toBe(true);
		// A wide character in the part on the next row is part of the word.
		expect(continuesAbove(row("/a/bbbbbbbbbbbb", 15, { indent: 2 }), row("日本/cc.md", 15, { indent: 2 }))).toBe(true);
	});

	test("is true after a path cut at a row's end behind a quote, a bracket, or an equals sign, and after a piece with no folder when the rest starts one", () => {
		const next = row("bb/cccccccccccccccccccc/cc/shot.png", 40, { indent: 2 });
		for (const opening of ['"', "(", "`", "out="]) {
			const above = `${opening}/tmp/${"a".repeat(40 - 5 - opening.length)}`;
			expect(continuesAbove(row(above, 40), next)).toBe(true);
		}
		expect(continuesAbove(row(`then ${"s".repeat(35)}`, 40), row("/mainview/components/worktree/File.tsx", 40, { indent: 2 }))).toBe(true);
	});

	test("finds a quoted path a program broke whole", () => {
		// The first row is full: a quote and 39 characters of the path.
		const rows = [row(`"/tmp/${"a".repeat(34)}`, 40), row('bb/cc/shot.png" done', 40, { indent: 2 })];
		const expected = `/tmp/${"a".repeat(34)}bb/cc/shot.png`;
		expect(linked(rows, 0).map(found => found.path)).toEqual([expected]);
		expect(linked(rows, 1).map(found => found.path)).toEqual([expected]);
	});

	test("is false after a rule, a box, or a full row whose last word is no path", () => {
		expect(continuesAbove(row("-".repeat(40), 40), row("src/a.ts changed", 40))).toBe(false);
		expect(continuesAbove(row("─".repeat(40), 40), row("src/a.ts changed", 40, { indent: 2 }))).toBe(false);
		expect(continuesAbove(row(`x x ${"a".repeat(36)}`, 40), row("src/components/FileViewer.tsx:12 x", 40))).toBe(false);
	});

	test("is false after a row that ends in a space or an empty cell", () => {
		expect(continuesAbove(row("short", 10), row("x", 10))).toBe(false);
		expect(continuesAbove(row("012345678 ", 10), row("x", 10))).toBe(false);
		expect(continuesAbove(row("", 10), row("x", 10))).toBe(false);
	});
});

describe("pathsOnRow", () => {
	const PATH = "/tmp/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-c1a2a631a6a7/scratchpad/shots/dark-AB.png";

	test("finds a path the terminal wrapped over two rows whole, from either row, as one link over both", () => {
		const rows = [row("$ ls", 60), ...softWrapped(`Saved ${PATH} now`, 60), row("$", 60)];
		const expected = [{ path: PATH, line: null, start: { x: 7, y: 2 }, end: { x: 45, y: 3 } }];
		expect(linked(rows, 1)).toEqual(expected);
		expect(linked(rows, 2)).toEqual(expected);
		expect(linked(rows, 0)).toEqual([]);
		expect(linked(rows, 3)).toEqual([]);
	});

	test("finds a path wrapped over three rows from each of them", () => {
		const rows = softWrapped(`see ${PATH}`, 40);
		expect(rows).toHaveLength(3);
		for (const index of [0, 1, 2]) expect(linked(rows, index)).toEqual([{ path: PATH, line: null, start: { x: 5, y: 1 }, end: { x: 23, y: 3 } }]);
	});

	test("finds the path Claude Code broke itself whole, as it drew it in a 60 column terminal", () => {
		// Recorded from Claude Code in a 60 by 30 terminal: Ink moves the cursor past a two column indent and fills each row to its last column,
		// "\x1b[2C\x1b[1B/tmp/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-\r\x1b[2C\x1b[1Bc1a2a631a6a7/scratchpad/shots/dark-AB.png".
		const rows = [
			row("Screenshot saved at", 60, { indent: 2 }),
			row("/tmp/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-", 60, { indent: 2 }),
			row("c1a2a631a6a7/scratchpad/shots/dark-AB.png", 60, { indent: 2 }),
			row("", 60),
		];
		const expected = [{ path: PATH, line: null, start: { x: 3, y: 2 }, end: { x: 43, y: 3 } }];
		expect(linked(rows, 1)).toEqual(expected);
		expect(linked(rows, 2)).toEqual(expected);
		expect(linked(rows, 0)).toEqual([]);
	});

	test("keeps a line number that lands on the next row", () => {
		const text = "error in src/mainview/store/store.ts:1770:4";
		const rows = softWrapped(text, text.indexOf(":") + 1);
		expect(rows).toHaveLength(2);
		expect(linked(rows, 1)).toEqual([{ path: "src/mainview/store/store.ts", line: 1770, start: { x: 10, y: 1 }, end: { x: 6, y: 2 } }]);
	});

	test("does not join a short path at the end of a full row with what starts the next", () => {
		const rows = [row("changed in src/foo.ts", 21), row("and then src/b.ts", 21)];
		expect(linked(rows, 0).map(found => found.path)).toEqual(["src/foo.ts"]);
		expect(linked(rows, 1).map(found => found.path)).toEqual(["src/b.ts"]);
		const both = [row("one two src/a.ts", 16), row("src/b.ts", 16)];
		expect(linked(both, 0).map(found => found.path)).toEqual(["src/a.ts"]);
	});

	test("keeps the path on the row after a rule or a full row whole, as it was found on its own", () => {
		expect(linked([row("-".repeat(40), 40), row("src/a.ts changed", 40)], 1).map(found => found.path)).toEqual(["src/a.ts"]);
		expect(linked([row("─".repeat(40), 40), row("src/a.ts changed", 40, { indent: 2 })], 1).map(found => found.path)).toEqual(["src/a.ts"]);
		expect(linked([row(`x x ${"a".repeat(36)}`, 40), row("src/components/FileViewer.tsx:12 x", 40)], 1).map(found => found.path)).toEqual(["src/components/FileViewer.tsx"]);
	});

	test("does not join two short paths on rows next to each other", () => {
		const rows = [row("src/a.ts", 40), row("src/b.ts", 40)];
		expect(linked(rows, 0).map(found => found.path)).toEqual(["src/a.ts"]);
		expect(linked(rows, 1).map(found => found.path)).toEqual(["src/b.ts"]);
	});

	test("reads at most a few rows on each side, so a screen of full rows is not read whole", () => {
		const rows = Array.from({ length: 40 }, () => row("x".repeat(20), 20, { wrapped: true }));
		expect(lineAround(screen(rows), 20)).toEqual({ first: 20 - MAX_JOINED_ROWS, last: 20 + MAX_JOINED_ROWS });
		expect(lineAround(screen(rows), 0)).toEqual({ first: 0, last: MAX_JOINED_ROWS });
	});

	test("finds nothing past the buffer", () => {
		expect(pathsOnRow(screen([]), 0)).toEqual([]);
	});
});

describe("agentWrappedPath", () => {
	test("draws a long path as Claude Code does: past a two column indent, each row filled, broken by the program itself", () => {
		expect(agentWrappedPath("Saved at", "/tmp/abcdefghij.png", 10)).toBe("\x1b[2CSaved at\r\n\x1b[2C/tmp/abc\r\n\x1b[2Cdefghij.\r\n\x1b[2Cpng\r\n");
	});
});

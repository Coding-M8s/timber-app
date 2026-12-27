import { describe, expect, test } from "bun:test";
import { type ReflowOptions, type ReflowRow, reflowBlock, shownAt, sourceOf } from "../src/phone/reflow";

// Wrapping the desktop's rows again at a phone's width (issue 1220), with rows made by hand.

const rowOf = (text: string, wrapped = false): ReflowRow => ({ cells: [...text].map(chars => ({ chars, width: 1, style: "" })), wrapped });

/** The lines the rows are drawn as. */
function drawn(rows: readonly ReflowRow[], options: Partial<ReflowOptions> = {}): string[] {
	const all: ReflowOptions = { width: 30, cols: 80, agent: true, ...options };
	const state = { hunk: false };
	const out: string[] = [];
	for (let at = 0; at < rows.length;) {
		const block = reflowBlock(row => rows[row], at, rows.length, all, state);
		out.push(...block.lines.map(line => line.cells.map(cell => cell.width === 0 ? "" : cell.chars).join("")));
		at = block.to;
	}
	return out;
}

const texts = (lines: string[], options?: Partial<ReflowOptions>) => drawn(lines.map(line => rowOf(line)), options);

describe("wrapping prose", () => {
	test("breaks before a word, and stands the later lines in at the mark", () => {
		expect(texts(["● one two three four five six seven eight"])).toEqual(["● one two three four five six", "  seven eight"]);
		expect(texts(["  - alpha beta gamma delta epsilon zeta eta"])).toEqual(["  - alpha beta gamma delta", "    epsilon zeta eta"]);
	});

	test("breaks a word with no room, and never a wide character", () => {
		expect(texts(["a".repeat(70)])).toEqual(["a".repeat(30), "a".repeat(30), "a".repeat(10)]);
		const wide: ReflowRow = { cells: Array.from({ length: 40 }, (_, at) => at % 2 === 0 ? { chars: "界", width: 2, style: "" } : { chars: "", width: 0, style: "" }), wrapped: false };
		expect(drawn([wide], { width: 25 }).map(line => [...line].length)).toEqual([12, 8]);
	});

	test("never breaks a web address", () => {
		const address = "https://example.com/a/very/long/path/that/goes/on";
		expect(texts([`see ${address} now`])).toEqual(["see", address, "now"]);
	});

	test("never breaks an address with text before it in the word, or after a mark", () => {
		const address = "https://example.com/a/very/long/path/that/goes/on";
		expect(texts([`(${address}) now`])).toEqual([`(${address})`, "now"]);
		expect(texts([`[docs](${address})`])).toEqual([`[docs](${address})`]);
		expect(texts([`- ${address}`])).toEqual([`- ${address}`]);
		// One that begins past the room is cut to first.
		expect(texts([`${"a".repeat(40)}${address}`])).toEqual(["a".repeat(30), `${"a".repeat(10)}${address}`]);
	});

	test("folds an address wider than the desktop at its columns, each row a line of its own", () => {
		const address = `https://example.com/${"x".repeat(120)}`;
		const row = (at: number) => [rowOf(address.slice(0, 80)), rowOf(address.slice(80), true)][at];
		const { lines } = reflowBlock(row, 0, 2, { width: 30, cols: 80, agent: false }, { hunk: false });
		expect(lines.map(line => [line.cells.length, line.continues, line.broken === true])).toEqual([[80, false, false], [60, true, false]]);
		expect([sourceOf(lines[0]!, 79), sourceOf(lines[1]!, 0)]).toEqual([{ row: 0, col: 79 }, { row: 1, col: 0 }]);
	});

	test("maps a column past the end of a broken line to that line, not to the next one's text", () => {
		const { lines } = reflowBlock(() => rowOf("alpha beta gamma delta epsilonlonglong zeta"), 0, 1, { width: 30, cols: 80, agent: false }, { hunk: false });
		expect(sourceOf(lines[0]!, 60)).toEqual({ row: 0, col: "alpha beta gamma delta".length - 1 });
		// The last line of a row goes on as far as is asked: a tap there is behind the text.
		expect(sourceOf(lines[1]!, 60)!.col).toBeGreaterThan(43);
	});

	test("joins rows the terminal wrapped", () => {
		expect(drawn([rowOf("alpha beta gamma del"), rowOf("ta epsilon", true)], { cols: 20, width: 12, agent: false })).toEqual(["alpha beta", "gamma delta", "epsilon"]);
	});

	const full = "  alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi om";
	test("joins the rows an agent broke, and nobody else's", () => {
		expect(texts([`● ${full.trim()}`, "  omicron pi"], { width: 40 }).join(" ").replace(/\s+/g, " ")).toBe(`● ${full.trim()} omicron pi`);
		expect(texts([`● ${full.trim()}`, "  omicron pi"], { width: 40 }).at(-1)).toEndWith("omicron pi");
		expect(texts([`● ${full.trim()}`, "  omicron pi"], { width: 40, agent: false }).at(-1)).toBe("  omicron pi");
	});

	test("keeps apart what had room, a new mark, another indent, and a blank row", () => {
		for (const next of ["  - omicron", "      omicron pi", ""]) expect(texts([full, next], { width: 40 }).at(-1)).toBe(next);
		expect(texts(["  short", "  omicron"], { width: 40 })).toEqual(["  short", "  omicron"]);
	});
});

describe("what keeps its rows", () => {
	test("tables, boxes, and diffs", () => {
		const rows = ["  ┌──────────────┬──────────────────────────────┐", "  │ File         │ What changes                 │", "      12 -  return Math.max(live.cols, live.lent ?? 0);", "      12 +  return live.cols; // and nothing more"];
		expect(texts(rows)).toEqual(rows);
		const hunk = ["@@ -1,2 +1,2 @@", "-const before = 'a long line that would wrap here';", "+const after = 'a long line that would wrap here';"];
		expect(texts([...hunk, "done with the diff, and this prose wraps again"]).slice(0, 3)).toEqual(hunk);
		expect(texts([...hunk, "done with the diff, and this prose wraps again"])).toHaveLength(5);
	});

	test("a diff's blank context line keeps the hunk, and tables drawn in ASCII", () => {
		const long = "const after = 'a long line that would wrap here';";
		const hunk = ["@@ -1,3 +1,3 @@", " kept", "", `+${long}`];
		expect(texts(hunk)).toEqual(hunk);
		const table = ["+----+-------------------------------------+", "| id | name                                |", "+----+-------------------------------------+"];
		expect(texts(table)).toEqual(table);
	});

	test("every row at the desktop's width", () => {
		const rows = ["one ".repeat(19), "two"];
		expect(texts(rows, { width: 80 })).toEqual([rows[0]!.trimEnd(), "two"]);
	});

	test("a rule is shortened, with its title", () => {
		expect(texts(["─".repeat(80)])).toEqual(["─".repeat(30)]);
		expect(texts([`── Proposal ${"─".repeat(68)}`])).toEqual([`── Proposal ${"─".repeat(18)}`]);
	});

	test("padding in a color is cut at the width", () => {
		const row: ReflowRow = { cells: [...`> hi${" ".repeat(76)}`].map(chars => ({ chars, width: 1, style: "48;5;237" })), wrapped: false };
		expect(drawn([row])).toEqual([`> hi${" ".repeat(26)}`]);
	});
});

describe("the maps", () => {
	test("say which cell a column shows, and where a cell is shown", () => {
		const rows = [rowOf("alpha beta gamma delta epsilon zeta")];
		const { lines } = reflowBlock(at => rows[at], 0, 1, { width: 12, cols: 80, agent: false }, { hunk: false });
		expect(sourceOf(lines[1]!, 0)).toEqual({ row: 0, col: 11 });
		expect(shownAt(lines.length, at => lines[at]!, { row: 0, col: 13 })).toEqual({ line: 1, col: 2 });
		// The blank the line was broken at shows after the text before it.
		expect(shownAt(lines.length, at => lines[at]!, { row: 0, col: 10 })).toEqual({ line: 0, col: 10 });
		expect(shownAt(lines.length, at => lines[at]!, { row: 3, col: 0 })).toBeNull();
	});

	test("keeps the cursor's blank cells", () => {
		const rows = [rowOf("> ab      ")];
		const { lines } = reflowBlock(at => rows[at], 0, 1, { width: 30, cols: 80, agent: false }, { hunk: false }, { row: 0, col: 6 });
		expect(lines[0]!.cells).toHaveLength(7);
	});
});

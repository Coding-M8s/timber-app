import { describe, expect, test } from "bun:test";
import { FAR_MATCH, LEAD, bringMatchIn, describeMatches, groupMatches } from "../src/phone/text-results";
import type { TextMatch } from "../src/shared/worktree-text-search";

const match = (path: string, line: number, text: string, extra: Partial<TextMatch> = {}): TextMatch => ({ path, line, column: 1, text, cutBefore: false, cutAfter: false, ...extra });

describe("matches grouped by file", () => {
	const matches = [match("src/b.ts", 3, "  needle one"), match("a.md", 1, "a Needle"), match("src/b.ts", 9, "needle two"), match("src/deep/c.ts", 2, "x")];

	test("files come in the order each first appears, with their lines in order", () => {
		const groups = groupMatches(matches, "needle", false);
		expect(groups.map(group => group.path)).toEqual(["src/b.ts", "a.md", "src/deep/c.ts"]);
		expect(groups[0]!.lines.map(line => line.line)).toEqual([3, 9]);
	});

	test("a group names the file and its folder, with an empty folder at the top", () => {
		const groups = groupMatches(matches, "needle", false);
		expect(groups.map(({ name, folder }) => [name, folder])).toEqual([["b.ts", "src"], ["a.md", ""], ["c.ts", "src/deep"]]);
	});

	test("each line is the desktop's row, the query marked, and the keys are unique", () => {
		const groups = groupMatches(matches, "needle", false);
		const first = groups[0]!.lines[0]!;
		expect(first.text).toBe("needle one");
		expect(first.runs).toEqual([{ text: "needle", marked: true }, { text: " one", marked: false }]);
		expect(groups[1]!.lines[0]!.runs[1]).toEqual({ text: "Needle", marked: true });
		const keys = groups.flatMap(group => group.lines.map(line => line.key));
		expect(new Set(keys).size).toBe(keys.length);
	});

	test("whole word marks only whole words", () => {
		const groups = groupMatches([match("a.ts", 1, "get getUser")], "get", true);
		expect(groups[0]!.lines[0]!.positions).toEqual([0, 1, 2]);
		expect(groupMatches([match("a.ts", 1, "get getUser")], "get", false)[0]!.lines[0]!.positions).toEqual([0, 1, 2, 4, 5, 6]);
	});

	test("a cut line keeps its marks of a cut", () => {
		const [group] = groupMatches([match("a.ts", 1, "needle", { cutBefore: true, cutAfter: true })], "needle", false);
		expect(group!.lines[0]!.text).toBe("...needle...");
		expect(group!.lines[0]!.positions).toEqual([3, 4, 5, 6, 7, 8]);
	});

	test("no matches are no groups", () => {
		expect(groupMatches([], "needle", false)).toEqual([]);
	});
});

describe("describing the matches", () => {
	test("counts the lines and the files, with the right singulars", () => {
		const groups = (...paths: string[]) => groupMatches(paths.map((path, index) => match(path, index + 1, "needle")), "needle", false);
		expect(describeMatches(groups("a", "a", "b"))).toBe("3 matches in 2 files");
		expect(describeMatches(groups("a"))).toBe("1 match in 1 file");
		expect(describeMatches(groups("a", "a"))).toBe("2 matches in 1 file");
		expect(describeMatches(groups("a", "b"))).toBe("2 matches in 2 files");
		expect(describeMatches([])).toBe("No matches");
	});

	test("big counts have separators", () => {
		const many = Array.from({ length: 1000 }, (_, index) => match(`f${index}.ts`, 1, "needle"));
		expect(describeMatches(groupMatches(many, "needle", false))).toBe("1,000 matches in 1,000 files");
	});
});

describe("a match far into its line", () => {
	const far = `${"a".repeat(40)}needle${"b".repeat(10)}`;

	test("a near match, or none, leaves the runs as they are", () => {
		const near = [{ text: "a".repeat(FAR_MATCH), marked: false }, { text: "needle", marked: true }];
		expect(bringMatchIn(near)).toBe(near);
		const none = [{ text: "x".repeat(100), marked: false }];
		expect(bringMatchIn(none)).toBe(none);
		expect(bringMatchIn([])).toEqual([]);
	});

	test("a far match cuts the front, keeps some text before it, and starts with an ellipsis", () => {
		const row = groupMatches([match("a.ts", 1, far)], "needle", false)[0]!.lines[0]!;
		expect(row.runs).toEqual([{ text: `\u2026${"a".repeat(LEAD)}`, marked: false }, { text: "needle", marked: true }, { text: "b".repeat(10), marked: false }]);
		// The line's own text is not changed.
		expect(row.text).toBe(far);
	});

	test("a match one character past the limit is cut, and one at the limit is not", () => {
		const at = (lead: number) => bringMatchIn([{ text: "a".repeat(lead), marked: false }, { text: "n", marked: true }]);
		expect(at(FAR_MATCH).length).toBe(2);
		expect(at(FAR_MATCH)[0]!.text).toBe("a".repeat(FAR_MATCH));
		expect(at(FAR_MATCH + 1)[0]!.text).toBe(`\u2026${"a".repeat(LEAD)}`);
	});

	test("text with surrogate pairs is counted and cut by whole characters", () => {
		const pair = "\u{1F600}";
		const runs = bringMatchIn([{ text: pair.repeat(30), marked: false }, { text: "x", marked: true }]);
		expect(runs[0]!.text).toBe(`\u2026${pair.repeat(LEAD)}`);
		for (const run of runs) expect(run.text.isWellFormed()).toBe(true);
		expect(runs[1]).toEqual({ text: "x", marked: true });
	});

	test("the cut falls inside an earlier run when several come before the match", () => {
		const runs = bringMatchIn([{ text: "a".repeat(10), marked: false }, { text: "b".repeat(10), marked: false }, { text: "c".repeat(10), marked: false }, { text: "m", marked: true }]);
		expect(runs.map(run => run.text)).toEqual(["\u2026bb", "c".repeat(10), "m"]);
	});
});

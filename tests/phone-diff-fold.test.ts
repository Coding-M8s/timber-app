import { describe, expect, test } from "bun:test";
import { MAX_DIFF_LINES, type DiffHunk, type DiffLine, type DiffSection, type FileDiff } from "../src/shared/file-changes";
import { FILE_CHANGED, OPEN_AT_A_TIME, SHOW_REST_OF_FILE, TOO_MANY_LINES, checkText, foldGaps, gapRowText, gapSlice, openedAfterTap, opensNow, roomLeft, trailingContext } from "../src/phone/diff-fold";

const line = (kind: DiffLine["kind"], text: string, oldLine: number | null, newLine: number | null): DiffLine => ({ kind, text, oldLine, newLine });

/** A 20-line file whose line 10 changed: hunk 7..13 of both sides, context 3 before and after. */
const file = Array.from({ length: 20 }, (_, at) => `line ${at + 1}`);
const middle: DiffHunk = {
	header: "@@ -7,7 +7,7 @@",
	lines: [
		line("context", "line 7", 7, 7), line("context", "line 8", 8, 8), line("context", "line 9", 9, 9),
		line("removed", "old 10", 10, null), line("added", "line 10", null, 10),
		line("context", "line 11", 11, 11), line("context", "line 12", 12, 12), line("context", "line 13", 13, 13),
	],
};
const section: DiffSection = { header: [], hunks: [middle] };
const diff: FileDiff = { kind: "text", sections: [section] };

describe("the gaps of a diff", () => {
	test("counts the lines before a hunk from its header alone, and does not know the rest of the file", () => {
		const gaps = foldGaps(section, null);
		expect(gaps).toEqual([
			{ id: 0, from: 1, to: 6, offset: 0, count: 6 },
			{ id: 1, from: 14, to: 0, offset: 0, count: null },
		]);
	});

	test("knows the rest of the file once its lines are read", () => {
		expect(foldGaps(section, 20)[1]).toMatchObject({ id: 1, from: 14, to: 20, count: 7 });
	});

	test("has no rest after a last hunk with fewer than 3 context lines, which is where the file ends", () => {
		const ends: DiffHunk = { header: "@@ -18,3 +18,3 @@", lines: [line("context", "line 18", 18, 18), line("context", "line 19", 19, 19), line("added", "line 20", null, 20)] };
		expect(trailingContext(ends)).toBe(0);
		expect(foldGaps({ header: [], hunks: [ends] }, null)[1]).toMatchObject({ count: 0 });
		const twoLines: DiffHunk = { header: "@@ -1,3 +1,3 @@", lines: [line("added", "a", null, 1), line("context", "b", 1, 2), line("context", "c", 2, 3)] };
		expect(foldGaps({ header: [], hunks: [twoLines] }, null)[1]).toMatchObject({ count: 0 });
	});

	test("does not count Git's note as a line that ends the context", () => {
		const noted: DiffHunk = { header: "@@ -1,4 +1,4 @@", lines: [line("removed", "x", 1, null), line("context", "a", 2, 1), line("context", "b", 3, 2), line("context", "c", 4, 3), line("note", "No newline at end of file", null, null)] };
		expect(trailingContext(noted)).toBe(3);
	});

	test("has the rest of the file empty when its text shows nothing after the hunk", () => {
		expect(foldGaps(section, 13)[1]).toMatchObject({ count: 0 });
	});

	test("has no gap for a hunk Git did not number, as in a combined diff", () => {
		const combined: DiffSection = { header: [], hunks: [{ header: "@@@ -1,3 -1,3 +1,3 @@@", lines: [] }] };
		expect(foldGaps(combined, 5)).toEqual([null, null]);
	});

	test("numbers a gap between two hunks on both sides", () => {
		const second: DiffHunk = { header: "@@ -30,2 +31,2 @@", lines: [] };
		const first: DiffHunk = { header: "@@ -1,3 +1,4 @@", lines: [] };
		const gaps = foldGaps({ header: [], hunks: [first, second] }, null);
		expect(gaps[1]).toEqual({ id: 1, from: 5, to: 30, offset: -1, count: 26 });
	});
});

describe("opening gaps", () => {
	const gap = foldGaps(section, 20)[0]!;

	test("says how many lines a row shows, and what is left after a tap", () => {
		expect(gapRowText(gap, 0, 100)).toEqual({ text: "Show 6 unchanged lines", disabled: false });
		expect(gapRowText(gap, 4, 100)).toEqual({ text: "Show 2 more unchanged lines", disabled: false });
		expect(gapRowText(gap, 5, 100)).toEqual({ text: "Show 1 more unchanged line", disabled: false });
		expect(gapRowText(gap, 6, 100)).toBeNull();
	});

	test("says Show the rest of the file for a count not yet known, and goes once the count is none", () => {
		const unknown = foldGaps(section, null)[1]!;
		expect(gapRowText(unknown, 0, 100)).toEqual({ text: SHOW_REST_OF_FILE, disabled: false });
		expect(gapRowText({ ...unknown, count: 0 }, 0, 100)).toBeNull();
	});

	test("opens at most 500 lines at a time, and no more than is left or than there is room for", () => {
		const big = { id: 0, from: 1, to: 1200, offset: 0, count: 1200 };
		expect(opensNow(big, 0, 5000)).toBe(OPEN_AT_A_TIME);
		expect(opensNow(big, 1000, 5000)).toBe(200);
		expect(opensNow(big, 0, 120)).toBe(120);
		expect(opensNow({ ...big, count: null }, 0, 5000)).toBe(OPEN_AT_A_TIME);
		expect(opensNow(big, 0, 0)).toBe(0);
	});

	test("counts the room by the hunks' lines and every opened line, up to the diff's limit", () => {
		expect(roomLeft(section, {})).toBe(MAX_DIFF_LINES - 8);
		expect(roomLeft(section, { 0: 500, 1: 500 })).toBe(MAX_DIFF_LINES - 8 - 1000);
		expect(roomLeft(section, { 0: MAX_DIFF_LINES })).toBe(0);
	});

	test("disables the rows and says why once there is no room", () => {
		expect(gapRowText(gap, 0, 0)).toEqual({ text: TOO_MANY_LINES, disabled: true });
		expect(gapRowText({ ...gap, count: null }, 0, 0)).toEqual({ text: TOO_MANY_LINES, disabled: true });
	});

	test("fills a gap from its first line with both numbers right", () => {
		const before = gapSlice(gap, file, 0, 3);
		expect(before.map(each => [each.text, each.oldLine, each.newLine, each.kind])).toEqual([["line 1", 1, 1, "context"], ["line 2", 2, 2, "context"], ["line 3", 3, 3, "context"]]);
		expect(gapSlice(gap, file, 3, 500).map(each => each.newLine)).toEqual([4, 5, 6]);
		// After a hunk that removed a line and added two, old numbers sit one below new ones.
		const after = { id: 1, from: 15, to: 17, offset: -1, count: 3 };
		expect(gapSlice(after, file, 0, 9).map(each => [each.oldLine, each.newLine])).toEqual([[14, 15], [15, 16], [16, 17]]);
	});
});

describe("the text read for a diff", () => {
	test("is the file's lines when they are the diff's new side", () => {
		expect(checkText(diff, { outcome: "read", text: `${file.join("\n")}\n` })).toEqual({ lines: file.map((each, at) => at === 9 ? "line 10" : each) });
	});

	test("says the file changed, and asks for the diff again, when a line of the diff is not there", () => {
		const edited = [...file];
		edited[9] = "something else";
		expect(checkText(diff, { outcome: "read", text: edited.join("\n") })).toEqual({ problem: FILE_CHANGED, again: true });
	});

	test("says the desktop's message, and keeps the diff, when the file was not read", () => {
		expect(checkText(diff, { outcome: "unavailable", message: "Not a changed file." })).toEqual({ problem: "Not a changed file.", again: false });
		expect(checkText(diff, { outcome: "failed", message: "Git stopped." })).toEqual({ problem: "Git stopped.", again: false });
	});
});

describe("what a tap on a row opens", () => {
	test("adds the gap's lines to what is open, and leaves the other gaps as they are", () => {
		expect(openedAfterTap(section, 0, {}, 20)).toEqual({ 0: 6 });
		expect(openedAfterTap(section, 1, { 0: 6 }, 20)).toEqual({ 0: 6, 1: 7 });
	});

	test("opens a large gap a piece at a time", () => {
		const first = openedAfterTap(section, 1, {}, 13 + OPEN_AT_A_TIME + 1);
		expect(first).toEqual({ 1: OPEN_AT_A_TIME });
		expect(openedAfterTap(section, 1, first, 13 + OPEN_AT_A_TIME + 1)).toEqual({ 1: OPEN_AT_A_TIME + 1 });
	});

	test("opens nothing for a gap that is not there", () => {
		expect(openedAfterTap(section, 9, { 0: 6 }, 20)).toEqual({ 0: 6, 9: 0 });
	});
});

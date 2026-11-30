import { describe, expect, test } from "bun:test";
import { placeTokens, sideMembers } from "../src/mainview/diff-highlight";
import type { DiffLine, DiffLineKind } from "../src/shared/file-changes";

const line = (kind: DiffLineKind, text: string): DiffLine => ({ kind, text, oldLine: null, newLine: null });

describe("the lines a hunk's side holds", () => {
	const lines = [line("context", "a"), line("removed", "b"), line("added", "c"), line("note", "No newline at end of file")];

	test("are its own and the context, never Git's notes", () => {
		expect(sideMembers(lines, "removed")).toEqual([0, 1]);
		expect(sideMembers(lines, "added")).toEqual([0, 2]);
	});

	test("are none for an old side without a removed line, while the new side keeps its context", () => {
		const added = [line("context", "a"), line("added", "c")];
		expect(sideMembers(added, "removed")).toBeNull();
		expect(sideMembers([line("context", "a")], "added")).toEqual([0]);
	});
});

describe("placing a side's tokens", () => {
	test("cuts a token at each line's end, and colors context only from the new side", () => {
		const lines = [line("context", "ab"), line("removed", "cd")];
		const side = { lines, members: [0, 1], starts: [0, 3], side: "removed" as const };
		const spans = lines.map(() => [] as { from: number; to: number; className: string }[]);
		placeTokens([{ from: 1, to: 5, className: "t" }], side, spans);
		expect(spans).toEqual([[], [{ from: 0, to: 2, className: "t" }]]);

		const added = [line("context", "ab"), line("added", "cd")];
		const newSpans = added.map(() => [] as { from: number; to: number; className: string }[]);
		placeTokens([{ from: 1, to: 5, className: "t" }], { lines: added, members: [0, 1], starts: [0, 3], side: "added" }, newSpans);
		expect(newSpans).toEqual([[{ from: 1, to: 2, className: "t" }], [{ from: 0, to: 2, className: "t" }]]);
	});

	test("skips the empty piece a token leaves on a newline", () => {
		const lines = [line("added", "ab"), line("added", "cd")];
		const spans = lines.map(() => [] as { from: number; to: number; className: string }[]);
		placeTokens([{ from: 2, to: 3, className: "t" }], { lines, members: [0, 1], starts: [0, 3], side: "added" }, spans);
		expect(spans).toEqual([[], []]);
	});
});

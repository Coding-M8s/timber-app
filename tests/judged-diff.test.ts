import { describe, expect, test } from "bun:test";
import type { FileChange, FileDiff, FileDiffResult } from "../src/shared/file-changes";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import { judgeDiff, mayReadUnchanged } from "../src/mainview/store/judged-diff";

function change(area: FileChange["area"], kind: FileChange["kind"] = "modified", path = "a.txt"): FileChange {
	return { area, kind, path, previousPath: null } as FileChange;
}

const diff: FileDiff = {
	kind: "text",
	sections: [{ header: [], hunks: [{ header: "@@ -3,1 +3,1 @@", lines: [{ kind: "added", text: "three", oldLine: null, newLine: 3 }] }] }],
};

const readText = (text: string): WorktreeFileResult => ({ outcome: "read", path: "a.txt", content: { kind: "text", text, lines: text.split("\n").length } });

describe("mayReadUnchanged", () => {
	test("follows the listed entry of the file", () => {
		expect(mayReadUnchanged(change("unstaged"), [change("unstaged")])).toBe(true);
		expect(mayReadUnchanged(change("unstaged"), [change("unstaged", "deleted")])).toBe(false);
	});

	test("without a list, reads only a diff that compares with the disk", () => {
		expect(mayReadUnchanged(change("unstaged"), null)).toBe(true);
		expect(mayReadUnchanged(change("base"), null)).toBe(true);
		expect(mayReadUnchanged(change("staged"), null)).toBe(false);
	});

	test("with a list that does not hold the file, reads nothing", () => {
		expect(mayReadUnchanged(change("unstaged"), [change("unstaged", "modified", "b.txt")])).toBe(false);
	});
});

describe("judgeDiff", () => {
	const answer: FileDiffResult = { outcome: "read", file: change("unstaged"), diff };

	test("an answer that is not a diff judges nothing", () => {
		const failed: FileDiffResult = { outcome: "failed", message: "no" };
		expect(judgeDiff(failed, null, true, null)).toEqual({ answer: failed, unchanged: null, judged: null });
	});

	test("lines that match the diff fill in its unchanged lines", () => {
		const judged = judgeDiff(answer, readText("one\ntwo\nthree\n"), true, null);
		expect(judged.unchanged).toEqual(["one", "two", "three"]);
		expect(judged.judged?.kind).toBe("text");
	});

	test("a file that should have been read and was not judges nothing", () => {
		expect(judgeDiff(answer, null, true, null)).toEqual({ answer, unchanged: null, judged: null });
	});

	test("a file read as binary judges the diff as it is", () => {
		const binary: WorktreeFileResult = { outcome: "read", path: "a.txt", content: { kind: "binary" } };
		expect(judgeDiff(answer, binary, true, null)).toEqual({ answer, unchanged: null, judged: diff });
	});

	test("a file not to be read judges the diff as it is", () => {
		expect(judgeDiff(answer, null, false, null)).toEqual({ answer, unchanged: null, judged: diff });
	});

	test("text that no longer matches the diff judges nothing", () => {
		expect(judgeDiff(answer, readText("one\ntwo\nchanged\n"), true, null).judged).toBeNull();
	});
});

import { describe, expect, test } from "bun:test";
import type { ChangeArea, FileChange, FileDiffResult } from "../src/shared/file-changes";
import { describePosition, fileNeighbors, targetOf } from "../src/phone/diff-neighbors";
import { sameDiff, steadyResult } from "../src/phone/diff-same";

const change = (path: string, area: ChangeArea = "unstaged", previousPath: string | null = null): FileChange => ({ area, kind: "modified", path, previousPath, added: 1, removed: 0, version: "v" });
const target = (file: FileChange) => targetOf(file);

describe("the neighbors of a diff's file in the list", () => {
	// Listed as drawn: staged first, then unstaged, whatever order Git answered in.
	const files = [change("c.txt"), change("a.txt", "staged"), change("b.txt"), change("d.txt", "untracked")];

	test("has no previous file at the start of the list, and the next as drawn", () => {
		const neighbors = fileNeighbors(files, target(files[1]!));
		expect(neighbors).toMatchObject({ position: 1, total: 4, previous: null });
		expect(neighbors!.next).toMatchObject({ path: "c.txt", area: "unstaged" });
		expect(describePosition(neighbors!)).toBe("1 of 4");
	});

	test("has both in the middle", () => {
		const neighbors = fileNeighbors(files, target(files[2]!));
		expect(neighbors!.previous!.path).toBe("c.txt");
		expect(neighbors!.next!.path).toBe("d.txt");
		expect(describePosition(neighbors!)).toBe("3 of 4");
	});

	test("has no next file at the end", () => {
		const neighbors = fileNeighbors(files, target(files[3]!));
		expect(neighbors).toMatchObject({ position: 4, total: 4, next: null });
		expect(neighbors!.previous!.path).toBe("b.txt");
	});

	test("has none for a list of one file, a file no longer in it, or a list not read", () => {
		expect(fileNeighbors([change("a.txt")], { area: "unstaged", path: "a.txt", previousPath: null })).toBeNull();
		expect(fileNeighbors(files, { area: "unstaged", path: "gone.txt", previousPath: null })).toBeNull();
		expect(fileNeighbors(files, { area: "staged", path: "b.txt", previousPath: null })).toBeNull();
		expect(fileNeighbors(null, { area: "unstaged", path: "a.txt", previousPath: null })).toBeNull();
		expect(fileNeighbors([], { area: "unstaged", path: "a.txt", previousPath: null })).toBeNull();
	});

	test("tells a path staged and unstaged apart: each is its own entry", () => {
		const both = [change("same.txt", "unstaged"), change("same.txt", "staged"), change("z.txt", "unstaged")];
		const staged = fileNeighbors(both, { area: "staged", path: "same.txt", previousPath: null })!;
		expect([staged.position, staged.previous, staged.next!.path, staged.next!.area]).toEqual([1, null, "same.txt", "unstaged"]);
		const unstaged = fileNeighbors(both, { area: "unstaged", path: "same.txt", previousPath: null })!;
		expect([unstaged.position, unstaged.previous!.area, unstaged.next!.path]).toEqual([2, "staged", "z.txt"]);
	});

	test("tells a renamed file by where it came from", () => {
		const renamed = [change("new.txt", "staged", "old.txt"), change("new.txt", "staged", "other.txt")];
		expect(fileNeighbors(renamed, { area: "staged", path: "new.txt", previousPath: "other.txt" })!.position).toBe(2);
	});

	test("names the target a step opens with, with the path it came from", () => {
		expect(targetOf(change("n.txt", "staged", "o.txt"))).toEqual({ area: "staged", path: "n.txt", previousPath: "o.txt" });
	});
});

describe("a diff read again", () => {
	const answer = (text: string, version = "1"): FileDiffResult => ({
		outcome: "read",
		file: { ...change("a.txt"), version },
		diff: { kind: "text", sections: [{ header: [], hunks: [{ header: "@@ -1 +1 @@", lines: [{ kind: "added", text, oldLine: null, newLine: 1 }] }] }] },
	});

	test("keeps the object on screen when nothing changed, even if the file's version did", () => {
		const first = answer("one");
		expect(steadyResult(first, answer("one", "2"))).toBe(first);
	});

	test("takes the new answer when a line differs", () => {
		const first = answer("one");
		const next = answer("two");
		expect(steadyResult(first, next)).toBe(next);
		if (first.outcome === "read" && next.outcome === "read") expect(sameDiff(first.diff, next.diff)).toBe(false);
	});

	test("takes a new answer that is not a read, or follows one that was not", () => {
		const gone: FileDiffResult = { outcome: "failed", message: "x" };
		expect(steadyResult(answer("one"), gone)).toBe(gone);
		expect(steadyResult(gone, answer("one"))).not.toBe(gone);
		expect(steadyResult(null, null)).toBeNull();
	});
});

import { describe, expect, test } from "bun:test";
import { discardProblem, indexWriteProblem, listedChanges, requestedFilesProblem } from "../src/bun/file-changes";
import type { FileChange, FileChangeTarget } from "../src/shared/file-changes";

const target = (area: FileChange["area"], path: string, previousPath: string | null = null): FileChangeTarget => ({ area, path, previousPath });
const change = (area: FileChange["area"], path: string, previousPath: string | null = null): FileChange => ({
	area, kind: area === "untracked" ? "untracked" : "modified", path, previousPath, added: null, removed: null, version: "",
});

describe("requestedFilesProblem", () => {
	test("needs at least one file", () => {
		expect(requestedFilesProblem([])).toBe("No file was named.");
	});

	test("refuses a file without a text path or previous path", () => {
		expect(requestedFilesProblem([{ area: "unstaged", path: 3, previousPath: null } as unknown as FileChangeTarget])).toBe("A file in the request is not complete.");
		expect(requestedFilesProblem([{ area: "unstaged", path: "a.txt", previousPath: 3 } as unknown as FileChangeTarget])).toBe("A file in the request is not complete.");
		expect(requestedFilesProblem([null as unknown as FileChangeTarget])).toBe("A file in the request is not complete.");
	});

	test("refuses a path or previous path outside the worktree, the first one found", () => {
		expect(requestedFilesProblem([target("unstaged", "../out.txt")])).toBe("../out.txt is not a path inside the worktree.");
		expect(requestedFilesProblem([target("staged", "new.txt", "/etc/passwd")])).toBe("/etc/passwd is not a path inside the worktree.");
		expect(requestedFilesProblem([target("unstaged", "ok.txt"), target("unstaged", ""), target("unstaged", "/b")])).toBe("The file path is empty.");
	});

	test("accepts complete relative files", () => {
		expect(requestedFilesProblem([target("unstaged", "a.txt"), target("staged", "b/new.txt", "b/old.txt")])).toBeNull();
	});
});

describe("listedChanges", () => {
	const listed = [change("unstaged", "a.txt"), change("staged", "a.txt"), change("untracked", "b.txt")];

	test("finds each file's listed change, in the request's order", () => {
		const found = listedChanges([target("untracked", "b.txt"), target("staged", "a.txt")], listed, () => null);
		expect(found).toEqual({ ok: true, files: [listed[2]!, listed[1]!] });
	});

	test("matches on area, path, and previous path, and passes undefined for a file not listed", () => {
		const seen: (FileChange | undefined)[] = [];
		const found = listedChanges([target("staged", "a.txt", "old.txt")], listed, (_, current) => {
			seen.push(current);
			return "not listed";
		});
		expect(seen).toEqual([undefined]);
		expect(found).toEqual({ ok: false, message: "not listed" });
	});

	test("a file not listed is refused even when the check finds no problem with it", () => {
		expect(listedChanges([target("staged", "gone.txt")], listed, () => null)).toEqual({ ok: false, message: "gone.txt is not listed in this worktree." });
	});

	test("stops at the first problem", () => {
		const asked: string[] = [];
		const found = listedChanges([target("unstaged", "a.txt"), target("untracked", "b.txt"), target("staged", "a.txt")], listed, file => {
			asked.push(file.path);
			return file.area === "untracked" ? `${file.path} is wrong` : null;
		});
		expect(found).toEqual({ ok: false, message: "b.txt is wrong" });
		expect(asked).toEqual(["a.txt", "b.txt"]);
	});
});

describe("indexWriteProblem", () => {
	test("refuses a file that is not listed, or not in a group the action takes", () => {
		expect(indexWriteProblem("stage", target("unstaged", "a.txt"), undefined)).toBe("a.txt is no longer a change that can be staged in this worktree.");
		expect(indexWriteProblem("stage", target("staged", "a.txt"), change("staged", "a.txt"))).toBe("a.txt is no longer a change that can be staged in this worktree.");
		expect(indexWriteProblem("unstage", target("unstaged", "a.txt"), change("unstaged", "a.txt"))).toBe("a.txt is no longer staged in this worktree.");
	});

	test("accepts a file the action takes", () => {
		expect(indexWriteProblem("stage", target("unstaged", "a.txt"), change("unstaged", "a.txt"))).toBeNull();
		expect(indexWriteProblem("stage", target("untracked", "a.txt"), change("untracked", "a.txt"))).toBeNull();
		expect(indexWriteProblem("unstage", target("staged", "a.txt"), change("staged", "a.txt"))).toBeNull();
	});
});

describe("discardProblem", () => {
	test("refuses a file that is not listed, or cannot be discarded", () => {
		expect(discardProblem(target("unstaged", "a.txt"), undefined, true)).toBe("a.txt is no longer a change that can be discarded in this worktree.");
		expect(discardProblem(target("staged", "a.txt"), change("staged", "a.txt"), false)).toBe("a.txt is no longer a change that can be discarded in this worktree.");
	});

	test("never deletes an untracked folder", () => {
		expect(discardProblem(target("untracked", "nested/"), change("untracked", "nested/"), true)).toBe("nested/ is a folder, which is never deleted from here.");
	});

	test("accepts a file that can be discarded", () => {
		expect(discardProblem(target("unstaged", "a.txt"), change("unstaged", "a.txt"), false)).toBeNull();
		expect(discardProblem(target("staged", "a.txt"), change("staged", "a.txt"), true)).toBeNull();
		expect(discardProblem(target("untracked", "a.txt"), change("untracked", "a.txt"), false)).toBeNull();
	});
});

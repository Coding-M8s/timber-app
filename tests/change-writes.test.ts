import { describe, expect, test } from "bun:test";
import { type ChangeListing, discardProblem, writeRequestReadable, indexWriteProblem, listedChanges, planDiscard, planIndexWrite, requestedFilesProblem } from "../src/shared/change-writes";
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
		expect(discardProblem(target("untracked", "nested/"), change("untracked", "nested/"), true)).toBe("nested is a Git checkout of its own inside this worktree, such as a clone or another worktree. Its folder is never deleted from here.");
	});

	test("accepts a file that can be discarded", () => {
		expect(discardProblem(target("unstaged", "a.txt"), change("unstaged", "a.txt"), false)).toBeNull();
		expect(discardProblem(target("staged", "a.txt"), change("staged", "a.txt"), true)).toBeNull();
		expect(discardProblem(target("untracked", "a.txt"), change("untracked", "a.txt"), false)).toBeNull();
	});
});

const listing = (files: FileChange[], more: Partial<ChangeListing> = {}): ChangeListing => ({ files, truncated: false, hasCommit: true, ...more });
const renamed = (area: FileChange["area"]): FileChange => ({ ...change(area, "new.txt", "old.txt"), kind: "renamed" });

describe("planIndexWrite", () => {
	test("unstages with git restore once there is a commit, and with git rm --cached before the first", () => {
		const staged = listing([change("staged", "a.txt")]);
		expect(planIndexWrite("unstage", { files: [target("staged", "a.txt")] }, staged)).toEqual({ ok: true, command: { args: ["restore", "--staged", "--", "a.txt"], input: null }, files: [change("staged", "a.txt")] });
		expect(planIndexWrite("unstage", { files: [target("staged", "a.txt")] }, { ...staged, hasCommit: false })).toMatchObject({ ok: true, command: { args: ["rm", "--cached", "-f", "--", "a.txt"] } });
	});

	test("finds a rename by its old path too, and unstages both paths", () => {
		const listed = listing([renamed("staged")]);
		expect(planIndexWrite("unstage", { files: [target("staged", "new.txt", "old.txt")] }, listed)).toMatchObject({ ok: true, command: { args: ["restore", "--staged", "--", "old.txt", "new.txt"] } });
		// The same new path from another old one is another change, no longer listed.
		expect(planIndexWrite("unstage", { files: [target("staged", "new.txt", "other.txt")] }, listed)).toEqual({ ok: false, message: "new.txt is no longer staged in this worktree. Nothing was unstaged." });
		expect(planIndexWrite("unstage", { files: [target("staged", "new.txt", "../out.txt")] }, listed)).toEqual({ ok: false, message: "../out.txt is not a path inside the worktree. Nothing was unstaged." });
	});

	test("refuses a request that is not a list, and a listing not read whole", () => {
		expect(planIndexWrite("stage", { files: "a.txt" } as unknown as { files: FileChangeTarget[] }, listing([]))).toEqual({ ok: false, message: "No file was named. Nothing was staged." });
		expect(planIndexWrite("stage", { files: [target("unstaged", "a.txt")] }, listing([change("unstaged", "a.txt")], { truncated: true })))
			.toEqual({ ok: false, message: "The status of this worktree is too long to read whole. Nothing was staged." });
	});

	test("takes the paths from the listing, in the request's order", () => {
		const listed = listing([change("unstaged", "b.txt"), change("untracked", "a.txt")]);
		expect(planIndexWrite("stage", { files: [target("untracked", "a.txt"), target("unstaged", "b.txt")] }, listed)).toMatchObject({ ok: true, command: { args: ["add", "--", "a.txt", "b.txt"] } });
	});
});

describe("planDiscard", () => {
	test("puts a staged file back only once there is a commit", () => {
		const staged = listing([change("staged", "a.txt")]);
		expect(planDiscard({ files: [target("staged", "a.txt")] }, staged)).toMatchObject({ ok: true, command: { args: ["restore", "--staged", "--worktree", "--source=HEAD", "--", "a.txt"] } });
		expect(planDiscard({ files: [target("staged", "a.txt")] }, { ...staged, hasCommit: false }))
			.toEqual({ ok: false, message: "a.txt is no longer a change that can be discarded in this worktree. Nothing was discarded." });
	});

	test("brings a staged rename's old path back with it, and checks the old path as the new", () => {
		const listed = listing([renamed("staged")]);
		expect(planDiscard({ files: [target("staged", "new.txt", "old.txt")] }, listed)).toMatchObject({ ok: true, command: { args: ["restore", "--staged", "--worktree", "--source=HEAD", "--", "old.txt", "new.txt"] } });
		expect(planDiscard({ files: [target("staged", "new.txt", "/etc/passwd")] }, listed)).toEqual({ ok: false, message: "/etc/passwd is not a path inside the worktree. Nothing was discarded." });
	});

	test("refuses a conflict, a folder, and files of two groups", () => {
		expect(planDiscard({ files: [target("conflicted", "a.txt")] }, listing([change("conflicted", "a.txt")]))).toMatchObject({ ok: false });
		// A folder's path, as Git lists a nested repository, is never deleted, and the refusal says what it is (issue 1586).
		expect(planDiscard({ files: [target("untracked", "nested/")] }, listing([change("untracked", "nested/")]))).toEqual({ ok: false, message: "nested is a Git checkout of its own inside this worktree, such as a clone or another worktree. Its folder is never deleted from here. Nothing was discarded." });
		expect(planDiscard({ files: [target("unstaged", "a.txt"), target("untracked", "b.txt")] }, listing([change("unstaged", "a.txt"), change("untracked", "b.txt")])))
			.toEqual({ ok: false, message: "Files of different groups are discarded apart. Nothing was discarded." });
	});
});

describe("writeRequestReadable", () => {
	test("text for the repository and the worktree, and words for the command shown", () => {
		expect(writeRequestReadable({ repository: "/r", worktree: "/r/w", shown: ["add", "--", "a"] })).toBe(true);
		for (const odd of [null, undefined, "x", { repository: 1, worktree: "/w", shown: [] }, { repository: "/r", worktree: null, shown: [] }, { repository: "/r", worktree: "/w", shown: "add" }, { repository: "/r", worktree: "/w", shown: ["add", 3] }]) {
			expect(writeRequestReadable(odd)).toBe(false);
		}
	});
});

import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import type { FileChangeTarget } from "../src/shared/file-changes";
import type { Repository } from "../src/shared/model";
import { fingerprint, git } from "./support/timber";

/**
 * A staged file with its unstaged edits as one diff, and an edit saved from
 * it, on real repositories (issue 1213): the save never touches the index.
 */
let root: string;
let folder: string;
let made = 0;

const listed = (path: string): Repository => ({
	path, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{
		id: path, path, canonicalPath: path, branch: "main", head: null, primary: true, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}],
});
const find = async (path: string) => (path === folder ? listed(folder) : null);
const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
const index = () => readFileSync(join(folder, ".git", "index")).toString("hex");

async function diff(file: Partial<FileChangeTarget> & { path: string }, withUnstaged = true) {
	const before = fingerprint(folder);
	const answer = await createFileChanges({ findRepository: find }).diff({ repository: folder, worktree: folder, compare: "uncommitted", file: { area: "staged", previousPath: null, ...file }, withUnstaged });
	expect(fingerprint(folder)).toEqual(before);
	if (answer.outcome !== "read" || answer.diff.kind !== "text") throw new Error(JSON.stringify(answer));
	return { lines: answer.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind} ${line.text}`))), sections: answer.diff.sections.length, notStaged: answer.notStaged };
}

const entries = async () => {
	const answer = await createFileChanges({ findRepository: find }).read({ repository: folder, worktree: folder, compare: "uncommitted" });
	return answer.outcome === "read" ? answer.files.map(file => `${file.area} ${file.kind} ${file.path}`) : null;
};

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-with-unstaged-")));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
	folder = join(root, `sample-${++made}`);
	mkdirSync(folder);
	git(root, "init", "--initial-branch=main", folder);
});

describe("a staged file with its unstaged edits", () => {
	test("an edit saved over a staged file leaves the index as it was, lists it as unstaged, and shows in the staged diff", async () => {
		write("a.txt", "one\r\ntwo\r\nthree\r\n");
		git(folder, "add", "--all");
		git(folder, "commit", "-m", "Files");
		write("a.txt", "one\r\nTWO\r\nthree\r\n");
		git(folder, "add", "a.txt");
		expect(await diff({ path: "a.txt" })).toEqual({ lines: ["context one\r", "removed two\r", "added TWO\r", "context three\r"], sections: 1, notStaged: undefined });
		const before = index();
		const files = createWorktreeFiles({ findRepository: find });
		const saved = await files.write({ repository: folder, worktree: folder, path: "a.txt", text: "one\r\nTWO, edited\r\nthree\r\nfour\r\n", expected: "one\r\nTWO\r\nthree\r\n" });
		expect(saved.outcome).toBe("saved");
		expect(index()).toBe(before);
		expect(git(folder, "show", ":a.txt")).toContain("TWO");
		expect(await entries()).toEqual(["staged modified a.txt", "unstaged modified a.txt"]);
		expect(await diff({ path: "a.txt" })).toEqual({ lines: ["context one\r", "removed two\r", "added TWO, edited\r", "context three\r", "added four\r"], sections: 1, notStaged: [2, 4] });
		expect((await diff({ path: "a.txt" }, false)).lines).toEqual(["context one\r", "removed two\r", "added TWO\r", "context three\r"]);
	});

	test("before the first commit, and for a file added since, every line is an addition", async () => {
		write("new.txt", "one\n");
		git(folder, "add", "new.txt");
		write("new.txt", "one\ntwo\n");
		expect(await diff({ path: "new.txt" })).toEqual({ lines: ["added one", "added two"], sections: 1, notStaged: [2] });
		git(folder, "commit", "-m", "First");
		write("later.txt", "one\n");
		git(folder, "add", "later.txt");
		write("later.txt", "ONE\n");
		expect(await diff({ path: "later.txt" })).toEqual({ lines: ["added ONE"], sections: 1, notStaged: [1] });
	});

	test("a staged rename stays one file, compared with its old name, however much of it was edited since", async () => {
		write("old.txt", Array.from({ length: 12 }, (_, line) => `line ${line}`).join("\n") + "\n");
		git(folder, "add", "--all");
		git(folder, "commit", "-m", "Files");
		git(folder, "mv", "old.txt", "new.txt");
		write("new.txt", ["line 0", ...Array.from({ length: 11 }, (_, line) => `other ${line}`)].join("\n") + "\n");
		const shown = await diff({ path: "new.txt", previousPath: "old.txt" });
		expect(shown.sections).toBe(1);
		expect(shown.lines.filter(line => line.startsWith("removed"))).toHaveLength(11);
		expect(shown.notStaged).toHaveLength(11);
	});
});

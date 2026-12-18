import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConflicts } from "../src/bun/git-engine";
import { createRepositoryReader, readEveryConflict } from "../src/bun/repository-reader";
import { browserSampleRepositories, createMockEngine, sampleStatesRepository } from "../src/mainview/engine/mock";
import { countUnmergedFiles } from "../src/shared/git-parse";
import type { WorktreeChanges } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, makeRepository, ready, realTimber } from "./support/timber";

/**
 * The files in conflict in each worktree, read from Git for its row's "merge
 * conflicts" flag (issue 839): on real repositories stopped part way through
 * a rebase and a merge, and left as they were.
 */

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

let root: string;
let primary: string;
const tree = (name: string) => join(root, "sample-worktrees", name);

/** Run Git where it is expected to stop on a conflict, which it ends with an error for. */
function stopsOnConflict(cwd: string, ...args: string[]): void {
	try {
		git(cwd, ...args);
	} catch {
		return;
	}
	throw new Error(`git ${args.join(" ")} did not stop on a conflict.`);
}

/** A worktree on a new branch from `from`, whose commits write each file with its own text. */
function branchWriting(name: string, files: Record<string, string>, from = "main"): string {
	git(primary, "worktree", "add", "-b", name, tree(name), from);
	for (const [file, text] of Object.entries(files)) writeFileSync(join(tree(name), file), text);
	git(tree(name), "add", ".");
	git(tree(name), "commit", "-m", `Write ${name}`);
	return tree(name);
}

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-conflicts-")));
	primary = makeRepository(root, "sample", { "a.txt": "one\n", "b.txt": "one\n" });
	const branches = ["rebasing", "merging", "resolved", "clean"].map(name => branchWriting(name, { "a.txt": `${name} a\n`, "b.txt": `${name} b\n` }));
	writeFileSync(join(primary, "a.txt"), "main a\n");
	writeFileSync(join(primary, "b.txt"), "main b\n");
	git(primary, "commit", "-am", "Write main");
	const [rebasing, merging, resolved] = branches as [string, string, string, string];
	stopsOnConflict(rebasing, "rebase", "main");
	stopsOnConflict(merging, "merge", "main");
	// A rebase still in progress, with every conflict marked resolved.
	stopsOnConflict(resolved, "rebase", "main");
	git(resolved, "checkout", "--theirs", "--", "a.txt", "b.txt");
	git(resolved, "add", "a.txt", "b.txt");
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("countUnmergedFiles", () => {
	test("counts each file once, whatever stages Git lists for it", () => {
		const output = ["100644 aaa 1\ta.txt", "100644 bbb 2\ta.txt", "100644 ccc 3\ta.txt", "100644 ddd 2\tdir/b c.txt", ""].join("\0");
		expect(countUnmergedFiles(output)).toBe(2);
		expect(countUnmergedFiles("")).toBe(0);
		expect(countUnmergedFiles("100644 aaa 1\ttab\there.txt\0")).toBe(1);
	});
});

describe("readConflicts, on a real repository", () => {
	test("a rebase stopped on conflicts in two files", async () => {
		expect(await readConflicts(tree("rebasing"))).toEqual({ files: 2, operation: "rebase" });
	});

	test("a merge stopped on conflicts", async () => {
		expect(await readConflicts(tree("merging"))).toEqual({ files: 2, operation: "merge" });
	});

	test("none once every file is marked resolved, though the rebase goes on, and none in a clean worktree or the primary checkout", async () => {
		expect(await readConflicts(tree("resolved"))).toBeNull();
		expect(await readConflicts(tree("clean"))).toBeNull();
		expect(await readConflicts(primary)).toBeNull();
	});

	test("none once the rebase is aborted", async () => {
		const aborted = branchWriting("aborted", { "a.txt": "aborted a\n" }, "main~1");
		stopsOnConflict(aborted, "rebase", "main");
		expect(await readConflicts(aborted)).toEqual({ files: 1, operation: "rebase" });
		git(aborted, "rebase", "--abort");
		expect(await readConflicts(aborted)).toBeNull();
	});

	test("a cherry-pick stopped on a conflict", async () => {
		const picking = branchWriting("picking", { "a.txt": "picking a\n" }, "main~1");
		stopsOnConflict(picking, "cherry-pick", "main");
		expect(await readConflicts(picking)).toEqual({ files: 1, operation: "cherry-pick" });
	});

	test("files in conflict with nothing in progress, as after a conflicting stash pop", async () => {
		const stashed = branchWriting("stashed", { "a.txt": "stashed a\n" }, "main~1");
		writeFileSync(join(stashed, "a.txt"), "kept aside\n");
		git(stashed, "stash", "push", "-m", "issue 839 test");
		git(stashed, "reset", "--hard", "main");
		stopsOnConflict(stashed, "stash", "pop");
		expect(await readConflicts(stashed)).toEqual({ files: 1, operation: null });
	});

	test("none for a folder that is gone or not in a repository, as when Git cannot say", async () => {
		expect(await readConflicts(join(root, "no such folder"))).toBeNull();
		const outside = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-not-a-repository-")));
		try {
			expect(await readConflicts(outside)).toBeNull();
		} finally {
			rmSync(outside, { recursive: true, force: true });
		}
	});

	test("leaves every file, ref, and index untouched", async () => {
		const folders = [primary, tree("rebasing"), tree("merging"), tree("resolved")];
		const before = folders.map(fingerprint);
		for (const folder of folders) await readConflicts(folder);
		expect(folders.map(fingerprint)).toEqual(before);
	});
});

describe("readEveryConflict", () => {
	const known = (modified: string[]): WorktreeChanges => ({ kind: "known", modified, untracked: [] });

	test("asks Git only about a folder that is there with a modified file, and answers in the order listed", async () => {
		const asked: string[] = [];
		const read = async (path: string) => {
			asked.push(path);
			return path === "/b" ? { files: 1, operation: "merge" as const } : null;
		};
		const answers = await readEveryConflict([
			{ path: "/a", pathExists: true, changes: known([]) },
			{ path: "/b", pathExists: true, changes: known(["x"]) },
			{ path: "/c", pathExists: false, changes: known(["x"]) },
			{ path: "/d", pathExists: true, changes: { kind: "unknown", reason: "unreadable" } },
			{ path: "/e", pathExists: true, changes: known(["y"]) },
		], read);
		expect(asked.sort()).toEqual(["/b", "/e"]);
		expect(answers).toEqual([null, { files: 1, operation: "merge" }, null, null, null]);
	});
});

describe.skipIf(realTimber === null)("with the installed Timber", () => {
	test("the listed worktrees carry their files in conflict, and the others none, and every file, ref, and index is left as it was", async () => {
		const folders = [primary, tree("rebasing"), tree("merging"), tree("resolved"), tree("clean")];
		const before = folders.map(fingerprint);
		const repository = (await createRepositoryReader(async () => ready(realTimber!)).reload(primary))!;
		expect(folders.map(fingerprint)).toEqual(before);
		const conflictsAt = (path: string) => repository.worktrees.find(worktree => worktree.path === path)?.conflicts;
		expect(conflictsAt(tree("rebasing"))).toEqual({ files: 2, operation: "rebase" });
		expect(conflictsAt(tree("merging"))).toEqual({ files: 2, operation: "merge" });
		expect(conflictsAt(tree("resolved"))).toBeUndefined();
		expect(conflictsAt(tree("clean"))).toBeUndefined();
		expect(conflictsAt(primary)).toBeUndefined();
	});
});

describe("the mock engine", () => {
	test("the sample's stopped rebase lists its files in conflict, which Changes shows in the rebase", async () => {
		const engine = createMockEngine(browserSampleRepositories);
		const billing = (await engine.listRepositories()).find(repository => repository.path === sampleStatesRepository.path)!;
		const rebasing = billing.worktrees.find(worktree => worktree.conflicts !== undefined)!;
		expect(rebasing.conflicts).toEqual({ files: 2, operation: "rebase" });
		const changes = await engine.readFileChanges({ repository: billing.path, worktree: rebasing.path, compare: "uncommitted" });
		expect(changes.outcome === "read" && changes.operation).toBe("rebase");
		expect(changes.outcome === "read" && changes.files.filter(file => file.area === "conflicted").length).toBe(2);
	});
});

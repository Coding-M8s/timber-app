import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import { createGitWrites } from "../src/bun/git-writes";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { listStageAll } from "../src/mainview/changes-format";
import { planDiscard, planIndexWrite, requestedFilesProblem } from "../src/shared/change-writes";
import { discardCommand } from "../src/shared/discard-files";
import type { FileChange, FileChangeTarget } from "../src/shared/file-changes";
import { indexCommand } from "../src/shared/index-writes";
import type { Repository } from "../src/shared/model";
import { isNestedRepository, requestedPathProblem } from "../src/shared/nested-repository";
import { git } from "./support/timber";

const target = (area: FileChange["area"], path: string, previousPath: string | null = null): FileChangeTarget => ({ area, path, previousPath });
const change = (area: FileChange["area"], path: string): FileChange => ({ area, kind: area === "untracked" ? "untracked" : "modified", path, previousPath: null, added: null, removed: null, version: "" });
const listing = (files: FileChange[]) => ({ files, truncated: false, hasCommit: true });

const ABOUT = "clone is a Git checkout of its own inside this worktree, such as a clone or another worktree.";

describe("what counts as a nested repository", () => {
	test("an untracked entry with a trailing slash, and nothing else", () => {
		expect(isNestedRepository(target("untracked", "vendor/lib/"))).toBe(true);
		expect(isNestedRepository(target("untracked", "vendor/lib.ts"))).toBe(false);
		expect(isNestedRepository(target("unstaged", "vendor/lib/"))).toBe(false);
	});

	test("its trailing slash is allowed in a request, and the rest of its path is checked as strictly as any", () => {
		expect(requestedPathProblem(target("untracked", "vendor/lib/"))).toBeNull();
		for (const path of ["../outside/", "/etc/", "a//", "./a/", "C:/a/", "a\\b/", "/"]) {
			expect(requestedPathProblem(target("untracked", path))).toBe(`${path} is not a path inside the worktree.`);
		}
		// Only Untracked lists a folder: anywhere else a trailing slash is still refused.
		expect(requestedPathProblem(target("unstaged", "vendor/lib/"))).toBe("vendor/lib/ is not a path inside the worktree.");
		expect(requestedFilesProblem([target("untracked", "a/", "../b")])).toBe("../b is not a path inside the worktree.");
	});

	test("a request to stage or discard it is refused with what it is, never as a path outside the worktree", () => {
		const listed = listing([change("untracked", "clone/"), change("untracked", "notes.md")]);
		expect(planIndexWrite("stage", { files: [target("untracked", "clone/")] }, listed)).toEqual({
			ok: false, message: `${ABOUT} Staging it would add it as a gitlink, not its files, so it is not staged from here. Nothing was staged.`,
		});
		expect(planIndexWrite("stage", { files: [target("untracked", "notes.md"), target("untracked", "clone/")] }, listed)).toMatchObject({ ok: false });
		expect(planDiscard({ files: [target("untracked", "clone/")] }, listed)).toEqual({ ok: false, message: `${ABOUT} Its folder is never deleted from here. Nothing was discarded.` });
		expect(planIndexWrite("stage", { files: [target("untracked", "notes.md")] }, listed)).toMatchObject({ ok: true, command: { args: ["add", "--", "notes.md"] } });
	});
});

let root: string;

/** Everything under `folder` but `.git` folders and files, with its bytes, so a test sees that nothing on disk changed. */
function filesOf(folder: string): string {
	return git(folder, "ls-files", "--others", "--cached", "--directory").split("\n").map(path => {
		const full = join(folder, path);
		return path === "" || path.endsWith("/") || !existsSync(full) ? path : `${path} ${readFileSync(full).toString("base64")}`;
	}).join("\n");
}

/** The refs, HEAD, and index of the repository, as Git reports them. */
const gitState = (worktree: string) => [git(worktree, "for-each-ref"), git(worktree, "rev-parse", "HEAD"), git(worktree, "ls-files", "--stage")].join("\n");

/** A repository with a linked worktree that holds a plain untracked folder, a nested clone, and a worktree of the same repository, and the Changes side over it. */
function sample() {
	const primary = join(root, "repo");
	const linked = join(root, "repo-worktrees", "feat");
	git(root, "init", "--initial-branch=main", primary);
	writeFileSync(join(primary, "keep.txt"), "one\n");
	git(primary, "add", "--all");
	git(primary, "commit", "-m", "Files");
	git(primary, "worktree", "add", "-b", "feat", linked);
	mkdirSync(join(linked, "plain"));
	writeFileSync(join(linked, "plain", "a.txt"), "a\n");
	git(linked, "init", "-q", "clone");
	writeFileSync(join(linked, "clone", "inside.txt"), "inside\n");
	// A worktree inside a worktree: its `.git` is a file, and Git lists it as a folder too.
	git(primary, "worktree", "add", "-b", "side", join(linked, "inner"));
	const listed: Repository = {
		path: primary, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [primary, linked].map(path => ({
			id: path, path, canonicalPath: path, branch: "feat", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	};
	const findRepository = async (path: string) => (path === primary ? listed : null);
	const writes = createGitWrites({ findRepository, turns: createRepositoryTurns(), onWritten: () => {} });
	return { primary, linked, changes: createFileChanges({ findRepository, writes }) };
}

describe("a nested repository in a real worktree", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-nested-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("is listed once as a folder, is never staged, discarded, or diffed, and the rest of Untracked still stages", async () => {
		const { primary, linked, changes } = sample();
		const ask = { repository: primary, worktree: linked };
		const read = await changes.read({ ...ask, compare: "uncommitted" });
		if (read.outcome !== "read") throw new Error(read.message);
		const untracked = read.files.filter(file => file.area === "untracked");
		// A plain folder lists its files; a clone and a worktree list as one folder each.
		expect(untracked.map(file => file.path).sort()).toEqual(["clone/", "inner/", "plain/a.txt"]);
		expect(untracked.filter(isNestedRepository).map(file => file.path).sort()).toEqual(["clone/", "inner/"]);

		const before = { files: filesOf(linked), git: gitState(linked), nested: gitState(join(linked, "inner")) };
		const nested = target("untracked", "clone/");
		const stage = await changes.stage({ ...ask, files: [nested], shown: indexCommand("stage", [nested], true).args });
		expect(stage).toEqual({ outcome: "refused", message: `${ABOUT} Staging it would add it as a gitlink, not its files, so it is not staged from here. Nothing was staged.` });
		const planned = discardCommand([nested], true);
		const discard = await changes.discard({ ...ask, files: [nested], shown: planned.ok ? planned.command.args : [] });
		expect(discard).toEqual({ outcome: "refused", message: `${ABOUT} Its folder is never deleted from here. Nothing was discarded.` });
		const diff = await changes.diff({ ...ask, compare: "uncommitted", file: nested });
		expect(diff).toEqual({ outcome: "failed", message: `${ABOUT} It has no diff here: open it on its own to see its changes.` });
		// Refused and read only: the files, refs, HEAD, and index are as they were, in the worktree and the one inside it.
		expect({ files: filesOf(linked), git: gitState(linked), nested: gitState(join(linked, "inner")) }).toEqual(before);
		expect(existsSync(join(linked, "clone", "inside.txt"))).toBe(true);

		// The list's Stage all takes the plain file alone, and Git adds no gitlink.
		const all = listStageAll(read.files)!;
		expect(all.files.map(file => file.path)).toEqual(["plain/a.txt"]);
		const staged = await changes.stage({ ...ask, files: all.files, shown: indexCommand("stage", all.files, true).args });
		expect(staged).toEqual({ outcome: "written", command: "git add -- plain/a.txt" });
		const index = git(linked, "ls-files", "--stage");
		expect(index).toContain("plain/a.txt");
		expect(index).not.toContain("160000");
		const after = await changes.read({ ...ask, compare: "uncommitted" });
		if (after.outcome !== "read") throw new Error(after.message);
		expect(after.files.filter(file => file.area === "untracked").map(file => file.path).sort()).toEqual(["clone/", "inner/"]);
	});
});

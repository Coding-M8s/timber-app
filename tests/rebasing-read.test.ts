import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRebasingBranch } from "../src/bun/git-engine";
import { createRepositoryReader, readEveryRebase } from "../src/bun/repository-reader";
import { createMockEngine, sampleStatesRepository } from "../src/mainview/engine/mock";
import { finishArguments, resolveCommands } from "../src/shared/conflicts";
import { parseRebaseHeadName } from "../src/shared/git-parse";
import type { WorktreeChanges } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, makeRepository, ready, realTimber } from "./support/timber";

/**
 * The branch being rebased in each worktree, read from Git so that its row
 * keeps the branch's name (issue 1544): on real repositories stopped part way
 * through a rebase with either of Git's backends, and left as they were.
 */

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

let root: string;
let primary: string;
const tree = (name: string) => join(root, "sample-worktrees", name.replaceAll("/", "-"));

/** Run Git where it is expected to stop on a conflict, which it ends with an error for. */
function stopsOnConflict(cwd: string, ...args: string[]): void {
	try {
		git(cwd, ...args);
	} catch {
		return;
	}
	throw new Error(`git ${args.join(" ")} did not stop on a conflict.`);
}

/** A worktree on a new branch from the first commit, whose one commit writes `file`. */
function branchWriting(name: string, file = "a.txt"): string {
	git(primary, "worktree", "add", "-b", name, tree(name), "main~1");
	writeFileSync(join(tree(name), file), `${name}\n`);
	git(tree(name), "add", ".");
	git(tree(name), "commit", "-m", `Write ${name}`);
	return tree(name);
}

/** The worktrees mid-rebase, with the branch each is rebasing. */
const REBASING = ["feat/merge", "feat/apply", "feat/resolved", "feat/edit", "feat/aborted", "feat/finished"];
/** The worktrees that are not rebasing a branch. */
const NOT_REBASING = ["detached-rebase", "detached-apply", "detached", "clean"];

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-rebasing-")));
	primary = makeRepository(root, "sample", { "a.txt": "one\n" });
	writeFileSync(join(primary, "a.txt"), "main\n");
	git(primary, "commit", "-am", "Write main");
	for (const name of [...REBASING, ...NOT_REBASING]) branchWriting(name, name === "feat/edit" ? "c.txt" : "a.txt");
	for (const name of ["feat/merge", "feat/resolved", "feat/aborted", "feat/finished"]) stopsOnConflict(tree(name), "rebase", "--merge", "main");
	stopsOnConflict(tree("feat/apply"), "rebase", "--apply", "main");
	// Every conflict marked resolved, with the rebase still to be continued.
	writeFileSync(join(tree("feat/resolved"), "a.txt"), "both\n");
	git(tree("feat/resolved"), "add", "a.txt");
	// Paused at an `edit` step, with nothing in conflict.
	git(tree("feat/edit"), "-c", "sequence.editor=sed -i.bak s/^pick/edit/", "rebase", "-i", "main");
	for (const [name, backend] of [["detached-rebase", "--merge"], ["detached-apply", "--apply"]] as const) {
		git(tree(name), "checkout", "--detach");
		stopsOnConflict(tree(name), "rebase", backend, "main");
	}
	git(tree("detached"), "checkout", "--detach");
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("parseRebaseHeadName", () => {
	test("names the branch of a full ref, and nothing else", () => {
		expect(parseRebaseHeadName("refs/heads/feat/x\n")).toBe("feat/x");
		expect(parseRebaseHeadName("refs/heads/feat\r\n")).toBe("feat");
		for (const text of ["detached HEAD\n", "refs/heads/\n", "refs/tags/v1\n", ""]) expect(parseRebaseHeadName(text)).toBeNull();
	});
});

describe("readRebasingBranch, on a real repository", () => {
	test("names the branch with either backend, and with no file in conflict", async () => {
		for (const name of REBASING) expect(await readRebasingBranch(tree(name))).toBe(name);
	});

	test("names none for a detached HEAD, rebasing or not, for a branch, or for a folder Git cannot read", async () => {
		for (const name of NOT_REBASING) expect(await readRebasingBranch(tree(name))).toBeNull();
		expect(await readRebasingBranch(primary)).toBeNull();
		expect(await readRebasingBranch(join(root, "no such folder"))).toBeNull();
	});

	test("leaves every file, ref, and index untouched", async () => {
		const folders = [primary, ...[...REBASING, ...NOT_REBASING].map(tree)];
		const before = folders.map(fingerprint);
		for (const folder of folders) await readRebasingBranch(folder);
		expect(folders.map(fingerprint)).toEqual(before);
	});
});

describe("readEveryRebase", () => {
	const known: WorktreeChanges = { kind: "known", modified: [], untracked: [] };

	test("asks Git only about a worktree with no branch whose folder was verified, and answers in the order listed", async () => {
		const asked: string[] = [];
		const read = async (path: string) => {
			asked.push(path);
			return path === "/b" ? "feat/b" : null;
		};
		const answers = await readEveryRebase([
			{ path: "/a", branch: "main", pathExists: true, changes: known },
			{ path: "/b", branch: null, pathExists: true, changes: known },
			{ path: "/c", branch: null, pathExists: false, changes: known },
			{ path: "/d", branch: null, pathExists: true, changes: { kind: "unknown", reason: "unreadable" } },
			{ path: "/e", branch: null, pathExists: true, changes: known },
		], read);
		expect(asked.sort()).toEqual(["/b", "/e"]);
		expect(answers).toEqual([null, "feat/b", null, null, null]);
	});
});

describe.skipIf(realTimber === null)("with the installed Timber", () => {
	const list = async () => (await createRepositoryReader(async () => ready(realTimber!)).reload(primary))!;
	const at = (repository: Awaited<ReturnType<typeof list>>, name: string) => repository.worktrees.find(worktree => worktree.path === tree(name))!;

	test("a worktree mid-rebase carries its branch and stays detached, until the rebase is aborted or finished", async () => {
		const folders = [primary, ...[...REBASING, ...NOT_REBASING].map(tree)];
		const before = folders.map(fingerprint);
		const repository = await list();
		expect(folders.map(fingerprint)).toEqual(before);
		for (const name of REBASING) expect(at(repository, name)).toMatchObject({ branch: null, detached: true, rebasing: name, sync: null });
		for (const name of NOT_REBASING.filter(name => name !== "clean")) expect(at(repository, name).rebasing).toBeUndefined();
		expect(at(repository, "clean")).toMatchObject({ branch: "clean", detached: false });
		expect(at(repository, "clean").rebasing).toBeUndefined();

		git(tree("feat/aborted"), "rebase", "--abort");
		writeFileSync(join(tree("feat/finished"), "a.txt"), "both\n");
		git(tree("feat/finished"), "add", "a.txt");
		git(tree("feat/finished"), "-c", "core.editor=true", "rebase", "--continue");
		const after = await list();
		for (const name of ["feat/aborted", "feat/finished"]) {
			expect(at(after, name)).toMatchObject({ branch: name, detached: false });
			expect(at(after, name).rebasing).toBeUndefined();
		}
	});
});

describe("the mock engine", () => {
	const setup = async () => {
		const engine = createMockEngine([sampleStatesRepository]);
		const find = async () => (await engine.listRepositories())[0]!.worktrees.find(worktree => worktree.path.endsWith("/review-build"))!;
		const sample = await find();
		const place = { repository: sampleStatesRepository.path, worktree: sample.path };
		const resolveAll = async () => {
			const changes = await engine.readFileChanges({ ...place, compare: "uncommitted" });
			if (changes.outcome !== "read") throw new Error(changes.message);
			for (const file of changes.files.filter(file => file.area === "conflicted")) {
				const plan = resolveCommands(file, "ours");
				if (!plan.ok) throw new Error(plan.message);
				expect((await engine.resolveConflict({ ...place, path: file.path, side: "ours", version: file.version, shown: plan.commands.map(command => [...command.args]) })).outcome).toBe("written");
			}
		};
		return { engine, find, place, sample, resolveAll };
	};

	test("has a sample worktree mid-rebase, which stays so while every file is resolved", async () => {
		const { find, sample, resolveAll } = await setup();
		expect(sample).toMatchObject({ branch: null, detached: true, rebasing: "review-build" });
		await resolveAll();
		const resolved = await find();
		expect(resolved.conflicts).toBeUndefined();
		expect(resolved).toMatchObject({ branch: null, rebasing: "review-build" });
	});

	test.each(["abort", "continue"] as const)("%s puts the worktree back on its branch", async action => {
		const { engine, find, place, resolveAll } = await setup();
		if (action === "continue") await resolveAll();
		expect((await engine.finishOperation({ ...place, operation: "rebase", action, shown: [...finishArguments("rebase", action)] })).outcome).toBe("finished");
		const after = await find();
		expect(after).toMatchObject({ branch: "review-build", detached: false, sync: { kind: "tracking", ahead: 0, behind: 0 } });
		expect(after.rebasing).toBeUndefined();
	});
});

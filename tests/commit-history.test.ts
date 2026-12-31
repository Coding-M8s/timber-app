import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCommitHistory } from "../src/bun/commit-history";
import { createRepositoryFacts } from "../src/bun/repository-facts";
import {
	type CommitHistoryRequest, HISTORY_PAGE, commitFileDiffArguments, commitFileProblem, historyArguments, historyRequestProblem, parseHistory,
	parseRefTips, parseRefs, parseWorktreeHeads, readCommitMessage,
} from "../src/shared/commit-history";
import type { Repository } from "../src/shared/model";
import { branchesWithoutWorktree, localBranches, parseRefDates, parseStashes } from "../src/shared/repository-facts";
import { windows } from "./support/runtime";
import { fingerprint, git, gitWith } from "./support/timber";

/**
 * The commit graph's history (issue 836): the pure rules for asking Git and
 * reading its answer, and the main process's reads over a real repository,
 * which must leave files, refs, worktrees, and the index as they were.
 */

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const record = (hash: string, parents: string, decoration: string, subject: string) => `\x1e${hash}\0${parents}\0Ada Example\x001700000000\0${decoration}\0${subject}\n`;

describe("the rules for a page of history", () => {
	test("reads each commit's parents, author, time, subject, and refs, and tells whether there are more", () => {
		const output = record(A, `${B} ${C}`, "HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1", "Merge it") + record(B, "", "", "Start ✓");
		expect(parseHistory(output)).toEqual({
			commits: [
				{ hash: A, parents: [B, C], author: "Ada Example", at: 1_700_000_000_000, subject: "Merge it", refs: [{ kind: "branch", name: "main", current: true }, { kind: "remote", name: "origin/main" }, { kind: "tag", name: "v1" }] },
				{ hash: B, parents: [], author: "Ada Example", at: 1_700_000_000_000, subject: "Start ✓", refs: [] },
			],
			more: false,
		});
		const many = Array.from({ length: HISTORY_PAGE + 1 }, (_, index) => record(index.toString(16).padStart(40, "0"), "", "", `c${index}`)).join("");
		const page = parseHistory(many);
		expect(page.commits).toHaveLength(HISTORY_PAGE);
		expect(page.more).toBe(true);
	});

	test("a detached HEAD is a head ref, and a stash or a remote's HEAD is left out", () => {
		expect(parseRefs("HEAD, refs/heads/feat/x, refs/stash, refs/remotes/upstream/HEAD")).toEqual([{ kind: "head" }, { kind: "branch", name: "feat/x", current: false }]);
		expect(parseRefs("")).toEqual([]);
	});

	test("a record cut short or not of Git's form is left out", () => {
		expect(parseHistory(`${record(A, "", "", "Kept")}\x1e${B}\0`).commits.map(commit => commit.subject)).toEqual(["Kept"]);
		expect(parseHistory(record("nothash", "", "", "x")).commits).toEqual([]);
		// A subject may hold the separator; only one at the start of a line splits commits.
		expect(parseHistory(`${record(A, "", "", "a\x1eb")}${record(B, "", "", "Next")}`).commits.map(commit => commit.subject)).toEqual(["a\x1eb", "Next"]);
	});

	test("asks for one more than a page, from the tips on standard input, never from an argument", () => {
		const args = historyArguments(100);
		expect(args).toContain(`--max-count=${HISTORY_PAGE + 1}`);
		expect(args).toContain("--skip=100");
		expect(args.slice(-2)).toEqual(["--stdin", "--"]);
		expect(args).not.toContain("--topo-order");
	});

	test("a request needs a known history, a branch name that is not an option, a page within the limit, and the first page's tips after it", () => {
		const base: Pick<CommitHistoryRequest, "scope" | "ref" | "tips" | "skip"> = { scope: "branch", ref: null, tips: null, skip: 0 };
		expect(historyRequestProblem(base)).toBeNull();
		expect(historyRequestProblem({ ...base, scope: "ref", ref: "feat/x" })).toBeNull();
		expect(historyRequestProblem({ ...base, skip: 50, tips: [A] })).toBeNull();
		for (const bad of [
			{ ...base, scope: "every" as never },
			{ ...base, scope: "ref" as const, ref: "--all" },
			{ ...base, scope: "ref" as const, ref: "main..feat" },
			{ ...base, scope: "ref" as const, ref: null },
			{ ...base, skip: -1 },
			{ ...base, skip: 50 },
			{ ...base, skip: 5000, tips: [A] },
			{ ...base, tips: ["HEAD"] },
			{ ...base, tips: [] },
		]) expect(historyRequestProblem(bad)).not.toBeNull();
	});

	test("the tips of every ref are commits, an annotated tag's commit included, each once", () => {
		expect(parseRefTips(`commit ${A}  \ntag ${B} commit ${C}\ncommit ${A}  \ntag ${B} tree ${B}\nblob ${B}  \n`)).toEqual([A, C]);
		expect(parseWorktreeHeads(`worktree /a\nHEAD ${A}\nbranch refs/heads/main\n\nworktree /b\nHEAD ${B}\ndetached\n`)).toEqual([A, B]);
	});

	test("a commit's file is relative, inside the repository, and of a kind a commit has", () => {
		expect(commitFileProblem({ kind: "modified", path: "src/a.ts", previousPath: null })).toBeNull();
		for (const file of [null, { kind: "modified", path: "../x", previousPath: null }, { kind: "untracked", path: "a", previousPath: null }, { kind: "renamed", path: "a", previousPath: "/etc/passwd" }]) {
			expect(commitFileProblem(file)).not.toBeNull();
		}
		expect(commitFileDiffArguments(A, { kind: "renamed", path: "b.ts", previousPath: "a.ts" }).slice(-4)).toEqual([`${A}^{commit}`, "--", "a.ts", "b.ts"]);
		expect(() => commitFileDiffArguments("HEAD", { kind: "modified", path: "a", previousPath: null })).toThrow();
	});

	test("a very long message is cut", () => {
		expect(readCommitMessage("Subject\n\nBody\n\n")).toBe("Subject\n\nBody");
		expect(readCommitMessage("x".repeat(30_000))).toHaveLength(20_001);
	});
});

describe("the rules for Branches and Stashes", () => {
	test("reads each local branch's commit time", () => {
		const parsed = parseRefDates("refs/heads/main\x001700000000\nrefs/heads/spare\x001700000100\nrefs/tags/v1\x001\nbroken\n");
		expect(parsed).toEqual(new Map([["main", 1_700_000_000_000], ["spare", 1_700_000_100_000]]));
	});

	test("lists the newest 500 branches and says when there are more (issue 1622)", () => {
		const dates = (count: number) => new Map(Array.from({ length: count }, (_, index) => [`b${index}`, index] as const));
		expect(localBranches(dates(500), new Map())).toMatchObject({ more: false, branches: { length: 500 } });
		const cut = localBranches(dates(501), new Map());
		expect(cut).toMatchObject({ more: true, branches: { length: 500 } });
		expect(cut.branches.at(-1)!.name).toBe("b1");
	});

	test("Branches lists those no worktree has checked out", () => {
		const branches = ["main", "spare"].map(name => ({ name, sync: null, at: 0 }));
		expect(branchesWithoutWorktree(branches, [{ branch: "main" }, { branch: null }]).map(branch => branch.name)).toEqual(["spare"]);
	});

	test("reads the stashes", () => {
		expect(parseStashes("stash@{0}\x001700000000\x00a1\x00h1 i1 u1\x00On main: try\nstash@{1}\x001600000000\x00b2\x00h2 i2\x00WIP on main: abc x\nbroken\n")).toEqual([
			{ index: 0, hash: "a1", message: "On main: try", at: 1_700_000_000_000, untracked: "u1" },
			{ index: 1, hash: "b2", message: "WIP on main: abc x", at: 1_600_000_000_000, untracked: null },
		]);
	});
});

let root: string;
let primary: string;
let linked: string;
const hashes: Record<string, string> = {};

const listedRepository = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: path === primary ? "main" : "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});
const findRepository = async (path: string) => path === primary ? listedRepository() : null;
const history = () => createCommitHistory({ findRepository });
const request = (change: Partial<CommitHistoryRequest> = {}): CommitHistoryRequest => ({ repository: primary, worktree: linked, scope: "branch", ref: null, tips: null, skip: 0, ...change });
const commitAll = (checkout: string, message: string, date: string) => {
	git(checkout, "add", "--all");
	gitWith({ GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, checkout, "commit", "-m", message);
	return git(checkout, "rev-parse", "HEAD").trim();
};
const subjects = (result: Awaited<ReturnType<ReturnType<typeof history>["read"]>>) => result.outcome === "read" ? result.commits.map(commit => commit.subject) : result.outcome;

describe.skipIf(windows)("the history of a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-history-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat-x");
		git(root, "init", "--initial-branch=main", primary);
		writeFileSync(join(primary, "a.txt"), "one\n");
		hashes.root = commitAll(primary, "Start", "2025-11-30T00:00:00Z");
		for (let index = 1; index <= 60; index++) {
			writeFileSync(join(primary, "a.txt"), `line ${index}\n`);
			hashes[`main${index}`] = commitAll(primary, `Main ${index}`, `2025-12-01T${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:00Z`);
		}
		git(primary, "tag", "-a", "v1", "-m", "One", hashes.main10!);
		git(primary, "worktree", "add", "-b", "feat/x", linked, hashes.main58!);
		writeFileSync(join(linked, "b.txt"), "new\n");
		git(linked, "mv", "a.txt", "renamed.txt");
		hashes.feat = commitAll(linked, "Feat: add b and rename a", "2026-01-03T00:00:00Z");
		git(linked, "merge", "--no-ff", "-m", "Merge main into feat", "main");
		hashes.merge = git(linked, "rev-parse", "HEAD").trim();
		git(primary, "branch", "spare", hashes.main5!);
		writeFileSync(join(primary, "a.txt"), "stashed\n");
		git(primary, "stash", "push", "-m", "try it");
		git(primary, "remote", "add", "origin", "https://user:secret@example.invalid/sample.git");
	});

	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("reads this branch a page at a time from the same tips, so a commit between pages moves nothing", async () => {
		const before = fingerprint(primary) + fingerprint(linked);
		const first = await history().read(request());
		expect(first.outcome).toBe("read");
		if (first.outcome !== "read") return;
		expect(first.tips).toEqual([hashes.merge!]);
		expect(first.commits[0]).toMatchObject({ hash: hashes.merge, subject: "Merge main into feat", parents: [hashes.feat, hashes.main60], refs: [{ kind: "branch", name: "feat/x", current: true }] });
		expect(first.commits).toHaveLength(HISTORY_PAGE);
		expect(first.more).toBe(true);
		expect(fingerprint(primary) + fingerprint(linked)).toBe(before);

		// A new commit on the branch: the next page still goes on from the first page's tips.
		writeFileSync(join(linked, "c.txt"), "later\n");
		const later = commitAll(linked, "Later", "2026-01-04T00:00:00Z");
		const second = await history().read(request({ tips: first.tips, skip: HISTORY_PAGE }));
		expect(second.outcome === "read" && second.commits.every(commit => commit.hash !== later)).toBe(true);
		const seen = new Set([...first.commits, ...(second.outcome === "read" ? second.commits : [])].map(commit => commit.hash));
		expect(seen.size).toBe(first.commits.length + (second.outcome === "read" ? second.commits.length : 0));
		expect(second.outcome === "read" && second.more).toBe(false);
		expect(subjects(second).at(-1)).toBe("Start");
		git(linked, "reset", "--hard", hashes.merge!);
	});

	test("all branches holds the spare branch, the tag's commit, and the other worktree's HEAD", async () => {
		const page = await history().read(request({ scope: "all" }));
		if (page.outcome !== "read") throw new Error(page.outcome);
		expect(page.tips).toEqual(expect.arrayContaining([hashes.merge, hashes.main60, hashes.main5, hashes.main10]));
		const main60 = page.commits.find(commit => commit.hash === hashes.main60);
		expect(main60?.refs).toEqual([{ kind: "branch", name: "main", current: false }]);
	});

	test("one branch by name, and nothing for a branch that is not there", async () => {
		expect(subjects(await history().read(request({ scope: "ref", ref: "spare" }))).slice(0, 2)).toEqual(["Main 5", "Main 4"]);
		expect(await history().read(request({ scope: "ref", ref: "gone" }))).toEqual({ outcome: "empty" });
	});

	test("a worktree Timber does not list is not read", async () => {
		expect((await history().read(request({ worktree: root }))).outcome).toBe("not-listed");
		expect((await history().read(request({ repository: root }))).outcome).toBe("not-listed");
	});

	test("a commit's files against its first parent, renames found, and a merge's against the branch it was made on", async () => {
		const own = await history().files({ repository: primary, worktree: linked, commit: hashes.feat! });
		expect(own).toEqual({
			outcome: "read", message: "Feat: add b and rename a", more: false,
			files: [
				{ kind: "added", path: "b.txt", previousPath: null, added: 1, removed: 0 },
				{ kind: "renamed", path: "renamed.txt", previousPath: "a.txt", added: 0, removed: 0 },
			],
		});
		const merge = await history().files({ repository: primary, worktree: linked, commit: hashes.merge! });
		// Main changed a.txt, which the branch had renamed: against the branch, the merge changed renamed.txt.
		expect(merge.outcome === "read" && merge.files.map(file => file.path)).toEqual(["renamed.txt"]);
		const first = await history().files({ repository: primary, worktree: linked, commit: hashes.root! });
		expect(first.outcome === "read" && first.files).toEqual([{ kind: "added", path: "a.txt", previousPath: null, added: 1, removed: 0 }]);
		expect((await history().files({ repository: primary, worktree: linked, commit: "HEAD" })).outcome).toBe("failed");
		// A blob's or a tree's hash is the form of a commit's, but it is refused, so its content is never read out.
		const blob = git(primary, "rev-parse", `${hashes.root}:a.txt`).trim();
		const tree = git(primary, "rev-parse", `${hashes.root}^{tree}`).trim();
		for (const commit of [blob, tree]) expect((await history().files({ repository: primary, worktree: linked, commit })).outcome).toBe("failed");
		expect((await history().fileDiff({ repository: primary, worktree: linked, commit: blob, file: { kind: "modified", path: "a.txt", previousPath: null } })).outcome).toBe("failed");
	});

	test("one file's diff in a commit", async () => {
		const diff = await history().fileDiff({ repository: primary, worktree: linked, commit: hashes.main2!, file: { kind: "modified", path: "a.txt", previousPath: null } });
		expect(diff).toMatchObject({ outcome: "read", diff: { kind: "text" } });
		const lines = diff.outcome === "read" && diff.diff.kind === "text" ? diff.diff.sections[0]!.hunks[0]!.lines.map(line => `${line.kind} ${line.text}`) : [];
		expect(lines).toEqual(["removed line 1", "added line 2"]);
	});

	test("Branches and Stashes: every branch with its time, the stash, the last fetch, and nothing written", async () => {
		const before = fingerprint(primary) + fingerprint(linked);
		const facts = createRepositoryFacts({ findRepository });
		const place = { repository: primary, worktree: linked };
		const [branches, stashes] = await Promise.all([facts.branches(place), facts.stashes(place)]);
		expect(fingerprint(primary) + fingerprint(linked)).toBe(before);
		if (branches.outcome !== "read") throw new Error("The sections were not read");
		expect(branches.more).toBe(false);
		expect(branches.branches.map(branch => branch.name).sort()).toEqual(["feat/x", "main", "spare"]);
		expect(branches.branches.find(branch => branch.name === "main")?.sync).toEqual({ kind: "unpublished" });
		expect(stashes).toEqual({ outcome: "read", stashes: [expect.objectContaining({ index: 0, message: "On main: try it" })] });
		expect(await facts.remoteBranches(place)).toMatchObject({ outcome: "read", fetchedAt: null });
		// A fetch in a linked worktree writes its own FETCH_HEAD, which counts as the last fetch.
		const own = git(linked, "rev-parse", "--path-format=absolute", "--git-path", "FETCH_HEAD").trim();
		await Bun.write(own, "");
		const after = await facts.remoteBranches({ repository: primary, worktree: primary });
		expect(after.outcome === "read" && after.fetchedAt).toBeGreaterThan(0);
		rmSync(own);
	});

	// What a stash holds (issue 1609): the reads the window makes, over Git's own stash.
	test("a stash's tracked and staged changes read from its commit, its untracked files from the third parent, and nothing is written", async () => {
		writeFileSync(join(linked, "renamed.txt"), "changed\n");
		writeFileSync(join(linked, "staged.txt"), "staged\n");
		git(linked, "add", "staged.txt");
		// One path both ways: taken out of the index, and edited, so the stash has it as a change and as untracked.
		git(linked, "rm", "--cached", "b.txt");
		writeFileSync(join(linked, "b.txt"), "kept\n");
		writeFileSync(join(linked, "untracked.txt"), "new file\n");
		git(linked, "stash", "push", "--include-untracked", "-m", "everything");
		const state = () => fingerprint(primary) + fingerprint(linked) + git(linked, "stash", "list", "--format=%H %gs");
		const before = state();

		const place = { repository: primary, worktree: linked };
		const stashes = await createRepositoryFacts({ findRepository }).stashes(place);
		if (stashes.outcome !== "read") throw new Error(stashes.message);
		const { hash, untracked } = stashes.stashes[0]!;
		expect(untracked).toBe(git(linked, "rev-parse", "stash@{0}^3").trim());
		const listed = async (commit: string) => {
			const read = await history().files({ ...place, commit });
			return read.outcome === "read" ? read.files.map(file => `${file.kind} ${file.path}`) : read.message;
		};
		expect(await listed(hash)).toEqual(["modified b.txt", "modified renamed.txt", "added staged.txt"]);
		expect(await listed(untracked!)).toEqual(["added b.txt", "added untracked.txt"]);
		const lines = async (commit: string, kind: "added" | "modified", path: string) => {
			const read = await history().fileDiff({ ...place, commit, file: { kind, path, previousPath: null } });
			return read.outcome === "read" && read.diff.kind === "text" ? read.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind} ${line.text}`))) : read;
		};
		expect(await lines(untracked!, "added", "untracked.txt")).toEqual(["added new file"]);
		expect(await lines(hash, "added", "staged.txt")).toEqual(["added staged"]);
		expect(await lines(hash, "modified", "b.txt")).toEqual(["removed new", "added kept"]);
		expect(state()).toBe(before);
		git(linked, "stash", "drop");
	});

	// A shell script stands in for Git, so it does not run on Windows.
	test.skipIf(process.platform === "win32")("each section runs only its own Git, and a Git that fails is its problem to show (issue 1215)", async () => {
		const log = join(root, "asked.txt");
		const spy = join(root, "git-spy");
		await Bun.write(spy, `#!/bin/sh\necho "$*" >> '${log}'\nexec git "$@"\n`);
		chmodSync(spy, 0o755);
		const facts = createRepositoryFacts({ findRepository, git: spy });
		const place = { repository: primary, worktree: linked };
		const asked = async (read: Promise<{ outcome: string }>) => {
			expect((await read).outcome).toBe("read");
			const lines = (await Bun.file(log).text()).trim().split("\n");
			rmSync(log);
			return lines.map(line => /for-each-ref|stash list|remote -v|rev-parse/.exec(line)?.[0]).sort();
		};
		expect(await asked(facts.stashes(place))).toEqual(["stash list"]);
		expect(await asked(facts.branches(place))).toEqual(["for-each-ref", "for-each-ref"]);
		expect(await asked(facts.remoteBranches(place))).toEqual(["for-each-ref", "remote -v", "rev-parse"]);
		const missing = createRepositoryFacts({ findRepository, git: join(root, "no-git") });
		for (const read of [missing.branches(place), missing.stashes(place), missing.remoteBranches(place)]) expect((await read).outcome).toBe("failed");
	});
});

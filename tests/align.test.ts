import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAlignReader } from "../src/bun/align";
import { createBaseRefs } from "../src/bun/base-refs";
import { createGitRunner } from "../src/bun/fetch-git";
import { createFetcher } from "../src/bun/fetcher";
import { readBranchSync } from "../src/bun/git-engine";
import { findRewritten } from "../src/bun/repository-reader";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { createSyncActions } from "../src/bun/sync-actions";
import { undoOfAlign } from "../src/mainview/components/sync-action-dialog-parts";
import { type AlignRead, alignTargetOf } from "../src/shared/align";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import { suggestsAlign } from "../src/shared/sync-actions";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

const testEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_COMMAND: undefined, GIT_SSH: undefined };
const UPSTREAM = "refs/remotes/origin/feature";

// Real repositories with a local bare remote: an author's clone and a reviewer's worktree. Skipped on Windows, where no platform is verified yet.
describe.skipIf(windows)("Align against real repositories", () => {
	let root: string;
	let remote: string;
	/** The author, who rewrites the branch. */
	let theirs: string;
	/** The reviewer's primary checkout, and their worktree on the branch. */
	let mine: string;
	let feature: string;

	const commit = (cwd: string, file: string, text = `${file}\n`) => {
		writeFileSync(join(cwd, file), text);
		git(cwd, "add", file);
		git(cwd, "commit", "-q", "-m", `Change ${file}`);
	};
	const head = (cwd: string, ref = "HEAD") => git(cwd, "rev-parse", ref).trim();
	const refs = (cwd: string) => git(cwd, "for-each-ref", "--format=%(refname) %(objectname)");
	const backups = () => git(mine, "for-each-ref", "--format=%(refname:short)", "refs/heads/backup").trim();
	const forcePush = (cwd: string) => git(cwd, "push", "-q", "--force", "origin", "feature");
	/** The author amends the last commit and force-pushes. */
	const rewrite = (text: string) => {
		writeFileSync(join(theirs, "work.md"), text);
		git(theirs, "commit", "-q", "-a", "--amend", "-m", `Work, ${text.trim()}`);
		forcePush(theirs);
	};

	/** The list, with the sync states the sidebar reads. */
	async function findRepository(path: string): Promise<Repository | null> {
		if (path !== mine) return null;
		const branches = await readBranchSync(join(mine, ".git"));
		const worktree = (folder: string, branch: string, primary: boolean): Worktree => ({
			id: folder, path: folder, canonicalPath: folder, branch, head: head(folder), primary, detached: false, locked: false, prunable: false, pathExists: true,
			changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: branches?.get(branch) ?? null, baseCounts: null,
		});
		const worktrees = [worktree(mine, "main", true), worktree(feature, "feature", false)];
		const syncs = await findRewritten(join(mine, ".git"), worktrees);
		return { path: mine, name: "mine", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: worktrees.map((listed, index) => ({ ...listed, sync: syncs[index] ?? null })) };
	}

	const syncNow = async () => (await findRepository(mine))!.worktrees[1]!.sync as Extract<SyncState, { kind: "tracking" }>;

	function setUp() {
		const runGit = createGitRunner("git", testEnvironment);
		const fetcher = createFetcher({ runGit, onChanged: () => {}, onStatus: () => {}, environment: testEnvironment });
		fetcher.sync([{ path: mine, commonDir: join(mine, ".git") }]);
		const turns = createRepositoryTurns();
		const fetch = (repository: string, args: readonly string[], cwd: string) => fetcher.fetchWith(repository, args, cwd);
		const actions = createSyncActions({
			findRepository, turns, runGit, fetch,
			whileNotFetching: (repository, task) => fetcher.whileNotFetching(repository, task), timber: async () => ({ state: "not-found", source: "path", path: null }),
		});
		const read = createAlignReader({ findRepository, runGit });
		const baseRefs = createBaseRefs({ includes: async path => path === mine, runGit, turns, fetch });
		return { fetcher, actions, read: () => read({ repository: mine, worktree: feature }), baseRefs };
	}

	/** What the dialog shows and then runs, with anything done `between`. */
	async function align({ actions, read }: ReturnType<typeof setUp>, between: () => void = () => {}) {
		const shown = await read() as Extract<AlignRead, { outcome: "read" }>;
		expect(shown.outcome).toBe("read");
		const target = alignTargetOf(shown, new Date());
		between();
		return { shown, target, result: await actions.run({ action: "align", repository: mine, worktree: feature, target }) };
	}

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-align-")));
		remote = join(root, "remote.git");
		theirs = join(root, "theirs");
		mine = join(root, "mine");
		feature = join(root, "mine-feature");
		git(root, "init", "-q", "--bare", "-b", "main", remote);
		git(root, "clone", "-q", remote, theirs);
		git(theirs, "checkout", "-q", "-b", "main");
		commit(theirs, "readme.md");
		git(theirs, "push", "-q", "origin", "main");
		git(theirs, "checkout", "-q", "-b", "feature");
		commit(theirs, "first.md");
		commit(theirs, "work.md");
		git(theirs, "push", "-q", "-u", "origin", "feature");
		git(root, "clone", "-q", remote, mine);
		git(mine, "worktree", "add", "-q", "--track", "-b", "feature", feature, "origin/feature");
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	describe("who rewrote the branch", () => {
		test("they did: the row offers Align after a background fetch, also once the force-pushed mark is gone, and reading it changes nothing", async () => {
			const { fetcher } = setUp();
			rewrite("two\n");
			await fetcher.fetchNow(mine);
			const before = refs(mine);
			const sync = await syncNow();
			expect(sync).toMatchObject({ ahead: 1, behind: 1, rewrittenBy: "them" });
			expect(sync.forcePushed).toBeUndefined();
			expect(suggestsAlign(sync)).toBe(true);
			expect(refs(mine)).toBe(before);
			expect(git(feature, "status", "--porcelain")).toBe("");
		});

		test("they did, several rewrites and fetches ago", async () => {
			const { fetcher } = setUp();
			for (const text of ["two\n", "three\n", "four\n"]) {
				rewrite(text);
				await fetcher.fetchNow(mine);
			}
			expect((await syncNow()).rewrittenBy).toBe("them");
		});

		test("they did, when they only dropped the last commit: Align, since a push would bring it back", async () => {
			const { fetcher } = setUp();
			git(theirs, "reset", "-q", "--hard", "HEAD~1");
			forcePush(theirs);
			await fetcher.fetchNow(mine);
			expect(await syncNow()).toMatchObject({ ahead: 1, behind: 0, rewrittenBy: "them" });
		});

		test("you did, with an amend or a rebase: never Align on the row", async () => {
			git(feature, "commit", "-q", "--amend", "-m", "Reworded");
			expect(await syncNow()).toMatchObject({ ahead: 1, behind: 1, rewrittenBy: "you" });
			expect(suggestsAlign(await syncNow())).toBe(false);
			git(feature, "reset", "-q", "--hard", UPSTREAM);
			commit(theirs, "later.md");
			commit(mine, "main.md");
			git(feature, "rebase", "-q", "main");
			expect(await syncNow()).toMatchObject({ rewrittenBy: "you" });
		});

		test("nobody did: commits of your own, level, behind, or both sides with new commits", async () => {
			const { fetcher } = setUp();
			expect((await syncNow()).rewrittenBy).toBeUndefined();
			commit(feature, "mine.md");
			expect(await syncNow()).toMatchObject({ ahead: 1, behind: 0 });
			expect((await syncNow()).rewrittenBy).toBeUndefined();
			commit(theirs, "theirs.md");
			git(theirs, "push", "-q");
			await fetcher.fetchNow(mine);
			const sync = await syncNow();
			expect(sync).toMatchObject({ ahead: 1, behind: 1 });
			// The upstream moved on from where the branch was, so neither tip was the other's.
			expect(sync.rewrittenBy).toBeUndefined();
		});

		test("can't tell: a commit of your own on top of theirs, or both reflogs saying so", async () => {
			const { fetcher } = setUp();
			const first = head(feature);
			rewrite("two\n");
			await fetcher.fetchNow(mine);
			// You move to the rewritten branch, and they put the old one back: each was where the other is.
			git(feature, "reset", "-q", "--hard", UPSTREAM);
			git(theirs, "push", "-q", "--force", "origin", `${first}:feature`);
			await fetcher.fetchNow(mine);
			expect(await syncNow()).toMatchObject({ ahead: 1, behind: 1 });
			expect((await syncNow()).rewrittenBy).toBeUndefined();
			git(feature, "reset", "-q", "--hard", first);
			commit(feature, "mine.md");
			rewrite("three\n");
			await fetcher.fetchNow(mine);
			expect((await syncNow()).rewrittenBy).toBeUndefined();
		});

		test("can't tell once the reflogs expired or are gone", async () => {
			const { fetcher } = setUp();
			rewrite("two\n");
			await fetcher.fetchNow(mine);
			git(mine, "reflog", "expire", "--expire=now", "--all");
			expect(await syncNow()).toMatchObject({ ahead: 1, behind: 1 });
			expect((await syncNow()).rewrittenBy).toBeUndefined();
			rmSync(join(mine, ".git", "logs"), { recursive: true, force: true });
			expect((await syncNow()).rewrittenBy).toBeUndefined();
		});
	});

	test("moves the branch to the upstream as it is now, past what the last fetch had, with no backup when nothing is only yours", async () => {
		const parts = setUp();
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		rewrite("three\n");
		const { shown, target, result } = await align(parts);
		expect(shown).toMatchObject({ own: { count: 0, listed: [] }, changed: false });
		expect(target.backup).toBeNull();
		expect(result).toMatchObject({ outcome: "done", action: "align", moved: true, aligned: { branch: "feature", commit: head(theirs), backup: null } });
		expect(head(feature)).toBe(head(theirs));
		expect(git(feature, "symbolic-ref", "HEAD").trim()).toBe("refs/heads/feature");
		expect(readFileSync(join(feature, "work.md"), "utf8")).toBe("three\n");
		expect(await syncNow()).toMatchObject({ ahead: 0, behind: 0 });
		expect(backups()).toBe("");
	});

	test("lists only the commits that were never on the upstream, keeps them on a backup branch, and Undo restores them and suggests nothing", async () => {
		const parts = setUp();
		commit(feature, "mine.md");
		const own = head(feature);
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		// Two commits ahead, and only one of them is yours: the other was on the upstream.
		expect(await syncNow()).toMatchObject({ ahead: 2, behind: 1 });
		const { shown, target, result } = await align(parts);
		expect(shown.own).toEqual({ count: 1, listed: [{ commit: own, subject: "Change mine.md" }] });
		expect(target.backup).toMatch(/^backup\/feature-\d{8}-\d{6}$/);
		expect(result).toMatchObject({ outcome: "done", aligned: { backup: { branch: target.backup!, commit: own } } });
		expect(head(feature)).toBe(head(theirs));
		expect(head(mine, target.backup!)).toBe(own);
		expect(existsSync(join(feature, "mine.md"))).toBe(false);
		const undone = await parts.baseRefs.undo(undoOfAlign(mine, feature, result)!);
		expect(undone).toEqual({ outcome: "undone", branch: "feature" });
		expect(head(feature)).toBe(own);
		expect(readFileSync(join(feature, "mine.md"), "utf8")).toBe("mine.md\n");
		expect(backups()).toBe("");
		// Put back, not rewritten by you: Force push must not be suggested for it.
		expect((await syncNow()).rewrittenBy).toBeUndefined();
	});

	test("with no reflog to ask, every commit the upstream does not have is listed and kept", async () => {
		const parts = setUp();
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		rmSync(join(mine, ".git", "logs"), { recursive: true, force: true });
		const { shown, result } = await align(parts);
		expect(shown.own.count).toBe(1);
		expect(result.outcome).toBe("done");
		expect(backups()).not.toBe("");
	});

	test("nothing moves when the fetch fails, and Git's words are given", async () => {
		const parts = setUp();
		commit(feature, "mine.md");
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		const before = refs(mine);
		rmSync(remote, { recursive: true, force: true });
		const { result } = await align(parts);
		expect(result).toMatchObject({ outcome: "failed", ran: true, failure: { command: "git fetch origin" } });
		const failure = (result as Extract<typeof result, { outcome: "failed" }>).failure;
		expect(failure.diagnostic).toContain("fatal:");
		expect(failure.diagnostic).toEndWith("feature did not move.");
		expect(refs(mine)).toBe(before);
	});

	test("uncommitted changes stop it before anything runs, staged or not, and the files stay", async () => {
		const parts = setUp();
		rewrite("two\n");
		const before = refs(mine);
		writeFileSync(join(feature, "first.md"), "my edit\n");
		const { shown, result } = await align(parts);
		expect(shown.changed).toBe(true);
		expect(result).toMatchObject({ outcome: "refused", reason: "local-changes", failure: { command: null } });
		git(feature, "add", "first.md");
		expect((await align(parts)).result).toMatchObject({ outcome: "refused", reason: "local-changes" });
		expect(readFileSync(join(feature, "first.md"), "utf8")).toBe("my edit\n");
		// Not even a fetch ran.
		expect(refs(mine)).toBe(before);
	});

	test("an untracked file in the way is refused by Git and kept, and the backup made first is deleted again", async () => {
		const parts = setUp();
		commit(feature, "mine.md");
		const own = head(feature);
		commit(theirs, "notes.md", "theirs\n");
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		writeFileSync(join(feature, "notes.md"), "my notes\n");
		const { target, result } = await align(parts);
		expect(target.backup).not.toBeNull();
		expect(result).toMatchObject({ outcome: "refused", reason: "local-changes", failure: { command: `git reset --keep ${UPSTREAM}` } });
		expect(readFileSync(join(feature, "notes.md"), "utf8")).toBe("my notes\n");
		expect(head(feature)).toBe(own);
		expect(backups()).toBe("");
	});

	test("a commit made after the commands were shown stops it, so it is never lost", async () => {
		const parts = setUp();
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		const { result } = await align(parts, () => commit(feature, "late.md"));
		expect(result).toMatchObject({ outcome: "failed", ran: false });
		expect(existsSync(join(feature, "late.md"))).toBe(true);
	});

	test("commands that keep nothing are not run on a branch with commits of its own, nor with a backup name of another branch", async () => {
		const { actions, fetcher } = setUp();
		commit(feature, "mine.md");
		rewrite("two\n");
		await fetcher.fetchNow(mine);
		const before = refs(mine);
		const target = { remote: "origin", upstreamRef: UPSTREAM, branch: "feature", commit: head(feature) };
		const run = (backup: string | null) => actions.run({ action: "align", repository: mine, worktree: feature, target: { ...target, backup } });
		expect(await run(null)).toMatchObject({ outcome: "failed", failure: { diagnostic: expect.stringContaining("the commands shown do not keep them") } });
		expect(await run("main")).toMatchObject({ outcome: "failed", ran: false });
		expect(await actions.run({ action: "align", repository: mine, worktree: feature, target: { remote: "origin", upstreamRef: UPSTREAM } })).toMatchObject({ outcome: "failed", ran: false });
		expect(refs(mine)).toBe(before);
	});

	test("a branch that is already at its upstream after the fetch is left alone", async () => {
		const parts = setUp();
		const old = head(feature);
		rewrite("two\n");
		await parts.fetcher.fetchNow(mine);
		git(theirs, "push", "-q", "--force", "origin", `${old}:feature`);
		const { result } = await align(parts);
		expect(result).toMatchObject({ outcome: "done", moved: false });
		expect(head(feature)).toBe(old);
	});
});

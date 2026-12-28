import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBaseRefs } from "../src/bun/base-refs";
import { createGitRunner } from "../src/bun/fetch-git";
import { createFetcher } from "../src/bun/fetcher";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import type { BaseRead } from "../src/shared/base-ref";
import { syncBaseOffer } from "../src/mainview/base-read-format";
import { windows } from "./support/runtime";
import { fingerprint, git, makeRepository } from "./support/timber";

/** Git with no configuration from the machine, as the `git` helper of the tests uses. */
const testEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_COMMAND: undefined, GIT_SSH: undefined };

// On Windows too, where Git prints the folder with forward slashes and the rest of the app has backslashes (issue 1386).
test("where a local branch is checked out is spelled as this system spells paths", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-base-checkout-")));
	try {
		const primary = makeRepository(root, "my sample");
		const refs = createBaseRefs({ includes: async path => path === primary, runGit: createGitRunner("git", testEnvironment), turns: createRepositoryTurns(), fetch: async () => null });
		const before = fingerprint(primary);
		expect(await refs.read({ repository: primary, base: "main" })).toMatchObject({ kind: "local", branch: "main", checkout: { path: primary, changed: false } });
		expect(fingerprint(primary)).toBe(before);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

/*
 * Real repositories with a local bare remote (issue 847): `mine` is a clone on
 * `main`, with a local branch `side` that tracks `origin/side` and that no
 * worktree has checked out; `theirs` is another clone that pushes. Skipped on
 * Windows, where no platform is verified yet.
 */
describe.skipIf(windows)("Start from any ref, and Sync base, against real repositories", () => {
	let root: string;
	let mine: string;
	let theirs: string;

	const head = (cwd: string, ref = "HEAD") => git(cwd, "rev-parse", ref).trim();
	const commit = (cwd: string, file: string, text: string) => {
		writeFileSync(join(cwd, file), text);
		git(cwd, "add", file);
		git(cwd, "commit", "-q", "-m", `Change ${file}`);
	};
	/** Push a new commit of `branch` from `theirs`, then fetch it in `mine`, so `mine` knows its branch is behind. */
	const pushAndFetch = (branch: string, file: string) => {
		git(theirs, "checkout", "-q", branch);
		commit(theirs, file, `${file}\n`);
		git(theirs, "push", "-q", "origin", branch);
		git(mine, "fetch", "-q", "origin");
	};
	/** Give `side` a commit of its own, made in a worktree that is then removed. */
	const commitOnSide = () => {
		const folder = join(root, "side-work");
		git(mine, "worktree", "add", "-q", folder, "side");
		commit(folder, "own.txt", "own\n");
		git(mine, "worktree", "remove", folder);
	};

	function setUp() {
		const runGit = createGitRunner("git", testEnvironment);
		const fetcher = createFetcher({ runGit, onChanged: () => {}, onStatus: () => {}, environment: testEnvironment });
		fetcher.sync([{ path: mine, commonDir: join(mine, ".git") }]);
		return createBaseRefs({ includes: async path => path === mine, runGit, turns: createRepositoryTurns(), fetch: (repository, args, cwd) => fetcher.fetchWith(repository, args, cwd) });
	}
	const read = async (base: string) => (await setUp().read({ repository: mine, base }))!;
	const offerOf = (found: BaseRead) => syncBaseOffer(mine, found, new Date(2026, 11, 20, 9, 30, 5))!;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-base-refs-")));
		const remote = join(root, "remote.git");
		git(root, "init", "-q", "--bare", "--initial-branch=main", remote);
		const seed = join(root, "seed");
		git(root, "clone", "-q", remote, seed);
		commit(seed, "tracked.txt", "one\n");
		git(seed, "branch", "side");
		git(seed, "branch", "never");
		git(seed, "tag", "-a", "v1.0", "-m", "First release");
		git(seed, "push", "-q", "origin", "main", "side", "never", "v1.0");
		mine = join(root, "mine");
		git(root, "clone", "-q", "--no-tags", remote, mine);
		// `never` is on the remote and was never fetched here.
		git(mine, "update-ref", "-d", "refs/remotes/origin/never");
		git(mine, "fetch", "-q", "origin", "+refs/tags/v1.0:refs/tags/v1.0");
		git(mine, "branch", "--track", "side", "origin/side");
		theirs = join(root, "theirs");
		git(root, "clone", "-q", remote, theirs);
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("a local branch, a remote branch, a tag, and a commit are each read, and reading changes nothing", async () => {
		const before = fingerprint(mine);
		const initial = head(mine);
		expect(await read("main")).toMatchObject({ kind: "local", branch: "main", argument: "refs/heads/main", commit: initial, checkout: { path: mine, changed: false } });
		expect(await read("refs/heads/side")).toMatchObject({ kind: "local", branch: "side", checkout: null, sync: { kind: "tracking", ahead: 0, behind: 0 } });
		expect(await read("origin/side")).toEqual({ kind: "remote", remote: "origin", branch: "side", argument: "refs/remotes/origin/side", commit: initial });
		// Never fetched into `mine`, so it has no commit yet: it is fetched before the worktree is made.
		expect(await read("origin/never")).toEqual({ kind: "remote", remote: "origin", branch: "never", argument: "refs/remotes/origin/never", commit: null });
		// An annotated tag's own object is not a commit: the base is the commit it points to.
		expect(await read("v1.0")).toEqual({ kind: "tag", tag: "v1.0", argument: initial, commit: initial });
		expect(await read(initial.slice(0, 7))).toEqual({ kind: "commit", argument: initial, commit: initial });
		expect(await read(initial.toUpperCase())).toEqual({ kind: "commit", argument: initial, commit: initial });
		expect(await read("nope")).toEqual({ kind: "unknown", message: "This repository has no branch, tag, or commit named nope." });
		expect(await read("0000000")).toEqual({ kind: "unknown", message: "This repository has no commit 0000000." });
		expect(await read("--output=x")).toMatchObject({ kind: "unknown" });
		// A remote branch never fetched must at least be a branch name, or the error shows before anything runs.
		expect(await read("origin/a..b")).toEqual({ kind: "unknown", message: "a..b is not a branch name." });
		expect(fingerprint(mine)).toBe(before);
	});

	test("a repository not in the list, or empty text, is not read", async () => {
		const refs = setUp();
		expect(await refs.read({ repository: theirs, base: "main" })).toBeNull();
		expect(await refs.read({ repository: mine, base: "  " })).toBeNull();
	});

	test("the fetch of a remote base fetches that one branch, and says when the remote has no such branch", async () => {
		const refs = setUp();
		expect(await refs.fetchRemote({ repository: mine, remote: "origin", branch: "never" })).toEqual({ outcome: "fetched", commit: head(theirs, "origin/never") });
		expect(head(mine, "refs/remotes/origin/never")).toBe(head(theirs, "origin/never"));
		expect(await refs.fetchRemote({ repository: mine, remote: "origin", branch: "gone" })).toEqual({ outcome: "failed", message: "origin has no branch gone." });
		expect(await refs.fetchRemote({ repository: mine, remote: "elsewhere", branch: "never" })).toEqual({ outcome: "failed", message: "This repository has no remote elsewhere. Nothing was run." });
	});

	// Issue 1370: Git finds a remote given as a relative path from the folder it runs in, the primary checkout here.
	test("the fetch of a remote base finds a remote given as a relative path, and moves no other ref", async () => {
		git(mine, "remote", "set-url", "origin", "../remote.git");
		const others = git(mine, "for-each-ref", "refs/heads", "refs/tags");
		const refs = setUp();
		expect(await refs.fetchRemote({ repository: mine, remote: "origin", branch: "never" })).toEqual({ outcome: "fetched", commit: head(theirs, "origin/never") });
		expect(head(mine, "refs/remotes/origin/never")).toBe(head(theirs, "origin/never"));
		expect(git(mine, "for-each-ref", "refs/heads", "refs/tags")).toBe(others);
		expect(git(mine, "status", "--porcelain")).toBe("");
	});

	test("Sync base fast-forwards a branch no worktree has checked out", async () => {
		pushAndFetch("side", "side.txt");
		const found = await read("side");
		expect(found).toMatchObject({ kind: "local", sync: { kind: "tracking", ahead: 0, behind: 1 } });
		const offer = offerOf(found);
		expect(offer.request.backup).toBeNull();
		expect(offer.commands).toEqual(["git fetch origin", "git fetch . refs/remotes/origin/side:refs/heads/side"]);
		const result = await setUp().sync(offer.request);
		expect(result).toMatchObject({ outcome: "synced", branch: "side", backup: null, commit: head(theirs, "side") });
		expect(head(mine, "refs/heads/side")).toBe(head(theirs, "side"));
	});

	test("Sync base fast-forwards a branch in the worktree that has it checked out", async () => {
		pushAndFetch("main", "main.txt");
		const offer = offerOf(await read("main"));
		expect(offer.commands.at(-1)).toBe("git merge --ff-only --no-autostash refs/remotes/origin/main");
		expect(await setUp().sync(offer.request)).toMatchObject({ outcome: "synced", branch: "main" });
		expect(head(mine)).toBe(head(theirs, "main"));
		expect(git(mine, "status", "--porcelain")).toBe("");
	});

	test("Sync base keeps a diverged branch's own commits on a backup branch first, and Undo puts the branch back", async () => {
		commitOnSide();
		const own = head(mine, "refs/heads/side");
		pushAndFetch("side", "side.txt");
		const found = await read("side");
		expect(found).toMatchObject({ kind: "local", sync: { kind: "tracking", ahead: 1, behind: 1 } });
		const offer = offerOf(found);
		expect(offer.request.backup).toBe("backup/side-20261220-093005");
		expect(offer.commands).toEqual([
			"git fetch origin",
			"git branch --no-track backup/side-20261220-093005 refs/heads/side",
			"git branch --force side refs/remotes/origin/side",
		]);
		const refs = setUp();
		const result = await refs.sync(offer.request);
		expect(result).toEqual({
			outcome: "synced", branch: "side", upstream: "refs/remotes/origin/side", previous: own, commit: head(theirs, "side"),
			backup: { branch: "backup/side-20261220-093005", commit: own }, fetchFailure: null,
		});
		expect(head(mine, "refs/heads/side")).toBe(head(theirs, "side"));
		expect(head(mine, "refs/heads/backup/side-20261220-093005")).toBe(own);

		const undone = await refs.undo({ repository: mine, branch: "side", commit: head(theirs, "side"), backup: "backup/side-20261220-093005", backupCommit: own, checkout: null });
		expect(undone).toEqual({ outcome: "undone", branch: "side" });
		expect(head(mine, "refs/heads/side")).toBe(own);
		expect(git(mine, "branch", "--list", "backup/*")).toBe("");
	});

	test("Sync base of a diverged branch that is checked out resets it there, keeping nothing uncommitted at risk", async () => {
		commit(mine, "own.txt", "own\n");
		const own = head(mine);
		pushAndFetch("main", "main.txt");
		const offer = offerOf(await read("main"));
		expect(offer.commands.at(-1)).toBe("git reset --keep refs/remotes/origin/main");
		expect(await setUp().sync(offer.request)).toMatchObject({ outcome: "synced", backup: { commit: own } });
		expect(head(mine)).toBe(head(theirs, "main"));
		expect(head(mine, `refs/heads/${offer.request.backup}`)).toBe(own);
	});

	test("Sync base never runs while the checkout of the base has uncommitted changes, and says why", async () => {
		pushAndFetch("main", "main.txt");
		writeFileSync(join(mine, "tracked.txt"), "changed\n");
		const found = await read("main");
		expect(found).toMatchObject({ kind: "local", checkout: { path: mine, changed: true } });
		const offer = offerOf(found);
		expect(offer.blocked).toBe(`Sync base does not run while ${mine}, which has main checked out, has uncommitted changes. Commit or stash them first.`);
		const before = git(mine, "for-each-ref", "--format=%(refname) %(objectname)");
		expect(await setUp().sync(offer.request)).toEqual({ outcome: "refused", message: `${mine}, which has main checked out, has uncommitted changes. Commit or stash them, then sync again. Nothing was changed.` });
		expect(git(mine, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(before);
	});

	test("a move that fails after the backup was made deletes the backup again, and says so", async () => {
		commit(mine, "own.txt", "own\n");
		const own = head(mine);
		// The upstream adds a file the checkout has untracked, so `reset --keep` refuses.
		pushAndFetch("main", "u.txt");
		writeFileSync(join(mine, "u.txt"), "mine\n");
		const offer = offerOf(await read("main"));
		const result = await setUp().sync(offer.request);
		expect(result).toMatchObject({ outcome: "failed", ran: true, command: "git reset --keep refs/remotes/origin/main" });
		expect(result.outcome === "failed" && result.message).toContain(`${offer.request.backup} was deleted again, and main did not move.`);
		expect(head(mine)).toBe(own);
		expect(git(mine, "branch", "--list", "backup/*")).toBe("");
	});

	test("Undo refuses once the branch moved since Sync base", async () => {
		commitOnSide();
		const own = head(mine, "refs/heads/side");
		pushAndFetch("side", "side.txt");
		const refs = setUp();
		const offer = offerOf(await read("side"));
		await refs.sync(offer.request);
		commitOnSide();
		const undone = await refs.undo({ repository: mine, branch: "side", commit: head(theirs, "side"), backup: offer.request.backup!, backupCommit: own, checkout: null });
		expect(undone).toEqual({ outcome: "refused", message: "side moved since Sync base. Nothing was changed." });
		expect(head(mine, `refs/heads/${offer.request.backup}`)).toBe(own);
	});

	test("Sync base goes on from the last fetch when the fetch fails, and says so", async () => {
		pushAndFetch("side", "side.txt");
		const offer = offerOf(await read("side"));
		git(mine, "remote", "set-url", "origin", join(root, "gone.git"));
		const result = await setUp().sync(offer.request);
		expect(result).toMatchObject({ outcome: "synced", commit: head(theirs, "side"), fetchFailure: { kind: "failed" } });
	});

	test("Sync base refuses when the branch moved since its commands were shown", async () => {
		pushAndFetch("side", "side.txt");
		const offer = offerOf(await read("side"));
		commitOnSide();
		expect(await setUp().sync(offer.request)).toEqual({ outcome: "refused", message: "side moved since the commands were shown. Look at them again. Nothing was changed." });
	});
});

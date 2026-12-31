import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { createCommitHistory } from "../src/bun/commit-history";
import { createRepositoryFacts } from "../src/bun/repository-facts";
import { openRemoteBranch } from "../src/mainview/remote-menu-format";
import type { DialogRequest } from "../src/mainview/store/state";
import type { Repository, Worktree } from "../src/shared/model";
import { type RemoteBranch, type RemoteWithBranches, findRemoteBranch, hasWorktree, parseRemoteBranches } from "../src/shared/remote-branches";
import { remoteWebPage } from "../src/shared/review-link";
import { fingerprint, git, gitWith, makeRepository } from "./support/timber";

/**
 * The Changes view's Remotes section (issue 1618): each remote's branches as
 * the main process reads them in real repositories, and what Open in worktree
 * does with one.
 */

let root: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-remote-branches-")));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

/** The worktrees Git has, as Timber lists them: in this system's path form, which on Windows has backslashes where Git has slashes. */
function worktreesOf(primary: string): Worktree[] {
	return git(primary, "worktree", "list", "--porcelain").trim().split("\n\n").map((block, index) => {
		const value = (key: string) => block.split("\n").find(line => line.startsWith(`${key} `))?.slice(key.length + 1);
		const path = normalize(value("worktree")!);
		return { id: path, path, branch: value("branch")?.replace("refs/heads/", "") ?? null, primary: index === 0 } as Worktree;
	});
}

/** A new repository, by its path as Timber lists it, which on Windows may differ from the one the folder was made with. */
const made = (name: string) => worktreesOf(makeRepository(root, name))[0]!.path;

/**
 * A repository with a remote `origin` that has `main` and `foo`, fetched, and
 * `main` following it. `list` is the app's list of it, which `reload` reads
 * again; everything else is Git's, read when asked.
 */
function place(name: string) {
	const primary = made(name);
	git(primary, "remote", "add", "origin", "https://bob:ghp_secret@example.invalid/acme/app.git");
	git(primary, "update-ref", "refs/remotes/origin/main", "HEAD");
	git(primary, "update-ref", "refs/remotes/origin/foo", "HEAD");
	git(primary, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
	follow(primary, "main", "origin", "main");
	let list = worktreesOf(primary);
	const repository = () => ({ path: primary, available: true, failure: null, worktrees: list }) as unknown as Repository;
	const facts = createRepositoryFacts({ findRepository: async path => (path === primary ? { ...repository(), worktrees: worktreesOf(primary) } : null) });
	const opened: string[] = [];
	const dialogs: DialogRequest[] = [];
	const toasts: string[] = [];
	const store = {
		readRemoteBranches: () => facts.remoteBranches({ repository: primary, worktree: primary }),
		reloadRepository: async () => {
			list = worktreesOf(primary);
		},
		revealWorktree: (id: string) => void opened.push(id),
		openDialog: (dialog: DialogRequest) => void dialogs.push(dialog),
		showToast: (text: string) => void toasts.push(text),
		getState: () => ({ repositories: [repository()] }) as never,
	};
	const read = async () => {
		const found = await store.readRemoteBranches();
		if (found.outcome !== "read") throw new Error(found.message);
		return found.remotes;
	};
	return {
		primary, opened, dialogs, toasts, read, store,
		reload: store.reloadRepository,
		list: () => list,
		open: (branch: string, remote = "origin", wanted = () => true) => openRemoteBranch(store, { repository: primary, worktree: primary }, remote, branch, wanted),
		/** A linked worktree on a new branch `branch`, made behind the list's back. */
		worktree(branch: string, ...from: string[]) {
			const path = join(root, `${name}-${branch.replaceAll("/", "-")}`);
			git(primary, "worktree", "add", "-b", branch, path, ...from);
			return worktreesOf(primary).find(worktree => worktree.branch === branch)!.path;
		},
	};
}

function follow(primary: string, branch: string, remote: string, upstream: string) {
	git(primary, "config", `branch.${branch}.remote`, remote);
	git(primary, "config", `branch.${branch}.merge`, `refs/heads/${upstream}`);
}

const branchOf = (remotes: readonly RemoteWithBranches[], name: string, remote = "origin"): RemoteBranch => findRemoteBranch(remotes, remote, name)!;

describe("the read of each remote's branches", () => {
	test("lists them newest first with their time, without origin/HEAD or credentials, and changes nothing", async () => {
		const repo = place("list");
		gitWith({ GIT_COMMITTER_DATE: "2001-02-03T04:05:06Z" }, repo.primary, "commit", "--allow-empty", "-m", "old");
		git(repo.primary, "update-ref", "refs/remotes/origin/old", "HEAD");
		const before = fingerprint(repo.primary);
		const remotes = await repo.read();
		expect(remotes.map(remote => [remote.name, remote.url, remote.followed])).toEqual([["origin", "https://example.invalid/acme/app.git", true]]);
		expect(remotes[0]!.branches.map(branch => branch.name)).toEqual(["foo", "main", "old"]);
		expect(branchOf(remotes, "old").at).toBe(Date.parse("2001-02-03T04:05:06Z"));
		expect(JSON.stringify(remotes)).not.toContain("ghp_secret");
		expect(fingerprint(repo.primary)).toBe(before);
	});

	test("says which remotes no branch follows, and keeps one with a slash in its name apart", async () => {
		const repo = place("two-remotes");
		git(repo.primary, "remote", "add", "team/fork", "git@example.invalid:fork/app.git");
		git(repo.primary, "update-ref", "refs/remotes/team/fork/bar", "HEAD");
		git(repo.primary, "remote", "add", "empty", "git@example.invalid:empty/app.git");
		const remotes = await repo.read();
		expect(remotes.map(remote => [remote.name, remote.followed, remote.branches.map(branch => branch.name)])).toEqual([["empty", false, []], ["origin", true, ["foo", "main"]], ["team/fork", false, ["bar"]]]);
	});

	test("a repository with no remote has none, and one not in the list is not read", async () => {
		const primary = made("no-remote");
		const facts = createRepositoryFacts({ findRepository: async path => (path === primary ? { path: primary, available: true, failure: null, worktrees: worktreesOf(primary) } as unknown as Repository : null) });
		expect(await facts.remoteBranches({ repository: primary, worktree: primary })).toMatchObject({ outcome: "read", remotes: [], fetchedAt: null });
		expect(await facts.remoteBranches({ repository: `${primary}-other`, worktree: primary })).toMatchObject({ outcome: "not-listed" });
	});

	test("a Git that fails is a failure with why, never a repository with no remote", async () => {
		const primary = made("broken");
		const facts = createRepositoryFacts({ git: join(root, "no-such-git"), findRepository: async () => ({ path: primary, available: true, failure: null, worktrees: worktreesOf(primary) }) as unknown as Repository });
		expect(await facts.remoteBranches({ repository: primary, worktree: primary })).toMatchObject({ outcome: "failed", message: expect.stringContaining("Could not run Git") });
	});

	test("a line that does not fit is skipped", () => {
		const remotes = parseRemoteBranches("junk\nrefs/remotes/origin/a\0x\0\0\0\nrefs/remotes/origin/b\x001\0\0\0\nrefs/remotes/gone/c\x001\0\0\0", [{ name: "origin", url: "u" }]);
		expect(remotes[0]!.branches.map(branch => branch.name)).toEqual(["b"]);
	});
});

describe("Open in worktree on a remote branch", () => {
	test("with a worktree, switches to it and opens no dialog, though its local branch has another name", async () => {
		const repo = place("has-worktree");
		const path = repo.worktree("mine", "refs/remotes/origin/foo");
		follow(repo.primary, "mine", "origin", "foo");
		await repo.reload();
		const branch = branchOf(await repo.read(), "foo");
		expect(hasWorktree(branch, repo.list())).toBe(true);
		await repo.open("foo");
		expect(repo.opened).toEqual([path]);
		expect(repo.dialogs).toEqual([]);
	});

	test("with a local branch and no worktree, fills in the local name", async () => {
		const repo = place("local-only");
		git(repo.primary, "branch", "renamed");
		follow(repo.primary, "renamed", "origin", "foo");
		expect(hasWorktree(branchOf(await repo.read(), "foo"), repo.list())).toBe(false);
		await repo.open("foo");
		expect(repo.dialogs).toEqual([{ kind: "new-worktree", repository: repo.primary, mode: "existing", selector: "renamed" }]);
		expect(repo.opened).toEqual([]);
	});

	test("with neither, fills in the remote's name, and creates nothing", async () => {
		const repo = place("neither");
		const before = fingerprint(repo.primary);
		await repo.open("foo");
		expect(repo.dialogs).toEqual([{ kind: "new-worktree", repository: repo.primary, mode: "existing", selector: "origin/foo" }]);
		expect(fingerprint(repo.primary)).toBe(before);
	});

	test("the main checkout counts as a worktree", async () => {
		const repo = place("primary");
		await repo.open("main");
		expect(repo.opened).toEqual([repo.primary]);
		expect(repo.dialogs).toEqual([]);
	});

	test("a same-named branch that follows another remote is not its worktree, and its name is filled in with a note", async () => {
		const repo = place("other-remote");
		git(repo.primary, "remote", "add", "upstream", "git@example.invalid:up/app.git");
		git(repo.primary, "update-ref", "refs/remotes/upstream/foo", "HEAD");
		repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "upstream", "foo");
		await repo.reload();
		const remotes = await repo.read();
		expect(hasWorktree(branchOf(remotes, "foo"), repo.list())).toBe(false);
		expect(hasWorktree(branchOf(remotes, "foo", "upstream"), repo.list())).toBe(true);
		await repo.open("foo");
		expect(repo.opened).toEqual([]);
		expect(repo.dialogs).toEqual([{ kind: "new-worktree", repository: repo.primary, mode: "existing", selector: "foo", note: "Local branch foo follows upstream/foo, not origin/foo." }]);
	});

	test("with several worktrees, answers them to pick from", async () => {
		const repo = place("several");
		const one = repo.worktree("one", "refs/remotes/origin/foo");
		const two = repo.worktree("two", "refs/remotes/origin/foo");
		follow(repo.primary, "one", "origin", "foo");
		follow(repo.primary, "two", "origin", "foo");
		await repo.reload();
		const answer = await repo.open("foo");
		expect(answer?.pick.map(worktree => worktree.path)).toEqual([one, two]);
		expect(repo.opened).toEqual([]);
		expect(repo.dialogs).toEqual([]);
	});

	test("a worktree made since the list was read is opened, not duplicated", async () => {
		const repo = place("made-since");
		await repo.read();
		const path = repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "origin", "foo");
		expect(repo.list().map(worktree => worktree.path)).not.toContain(path);
		await repo.open("foo");
		expect(repo.opened).toEqual([path]);
		expect(repo.dialogs).toEqual([]);
	});

	test("a branch being rebased in its worktree still has that worktree", async () => {
		const repo = place("rebasing");
		const path = repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "origin", "foo");
		git(path, "commit", "--allow-empty", "-m", "Mine");
		// Stop the rebase before its first commit: Git then has the worktree detached.
		gitWith({ GIT_SEQUENCE_EDITOR: "sed -i 1s/^pick/edit/" }, path, "rebase", "-i", "HEAD~1");
		await repo.reload();
		// As Timber lists it: no branch, and the one being rebased.
		repo.list().find(worktree => worktree.path === path)!.rebasing = "foo";
		const branch = branchOf(await repo.read(), "foo");
		expect(branch.followers).toEqual([{ branch: "foo", worktree: null }]);
		expect(hasWorktree(branch, repo.list())).toBe(true);
		await repo.open("foo");
		expect(repo.opened).toEqual([path]);
		expect(repo.dialogs).toEqual([]);
	});

	test("a worktree Git has and the list still lacks after reading again is said, and no dialog opens", async () => {
		const repo = place("still-unlisted");
		const path = repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "origin", "foo");
		repo.store.reloadRepository = async () => {};
		await repo.open("foo");
		expect(repo.toasts).toEqual([`origin/foo has a worktree at ${path}, which is not in the list. Nothing was opened.`]);
		expect([repo.opened, repo.dialogs]).toEqual([[], []]);
	});

	test("nothing happens when the person moves on while the repository is read again", async () => {
		const repo = place("moved-on");
		repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "origin", "foo");
		let waited = true;
		const reload = repo.store.reloadRepository;
		repo.store.reloadRepository = async () => {
			waited = false;
			await reload();
		};
		await repo.open("foo", "origin", () => waited);
		expect(waited).toBe(false);
		expect([repo.opened, repo.dialogs, repo.toasts]).toEqual([[], [], []]);
	});

	test("a worktree made since the list was read and already mid-rebase is found by reading the repository again", async () => {
		const repo = place("rebasing-since");
		await repo.read();
		const path = repo.worktree("foo", "refs/remotes/origin/foo");
		follow(repo.primary, "foo", "origin", "foo");
		git(path, "commit", "--allow-empty", "-m", "Mine");
		gitWith({ GIT_SEQUENCE_EDITOR: "sed -i 1s/^pick/edit/" }, path, "rebase", "-i", "HEAD~1");
		const reload = repo.store.reloadRepository;
		repo.store.reloadRepository = async () => {
			await reload();
			repo.list().find(worktree => worktree.path === path)!.rebasing = "foo";
		};
		await repo.open("foo");
		expect(repo.opened).toEqual([path]);
		expect(repo.dialogs).toEqual([]);
	});

	test("nothing happens once the person moved on, and a branch that is gone says so", async () => {
		const repo = place("late");
		await repo.open("foo", "origin", () => false);
		expect([repo.opened, repo.dialogs, repo.toasts]).toEqual([[], [], []]);
		await repo.open("pruned");
		expect(repo.toasts).toEqual(["origin/pruned is no longer there."]);
		expect(repo.dialogs).toEqual([]);
	});
});

describe("Show in graph of a remote branch", () => {
	test("reads the remote's commit, not that of a local branch with the same full name", async () => {
		const primary = made("graph");
		git(primary, "update-ref", "refs/remotes/origin/foo", "HEAD");
		git(primary, "commit", "--allow-empty", "-m", "Local only");
		git(primary, "branch", "origin/foo");
		const history = createCommitHistory({ findRepository: async () => ({ path: primary, available: true, failure: null, worktrees: worktreesOf(primary) }) as unknown as Repository });
		const subjects = async (scope: "ref" | "remote") => {
			const page = await history.read({ repository: primary, worktree: primary, scope, ref: "origin/foo", tips: null, skip: 0 });
			return page.outcome === "read" ? page.commits[0]?.subject : page.outcome;
		};
		expect(await subjects("remote")).toBe("Initial commit");
		expect(await subjects("ref")).toBe("Local only");
		expect(await history.read({ repository: primary, worktree: primary, scope: "remote", ref: "--all", tips: null, skip: 0 })).toMatchObject({ outcome: "failed" });
	});
});

describe("a remote's web page", () => {
	test.each([
		["https://github.com/acme/App.git", "https://github.com/acme/App"],
		["https://bob:secret@git.example.com:8443/a/b.git/?token=x#y", "https://git.example.com:8443/a/b"],
		["http://git.example.com/a/b", "http://git.example.com/a/b"],
		["git@github.com:acme/app.git", "https://github.com/acme/app"],
		["ssh://git@GitHub.com:22/acme/app", "https://github.com/acme/app"],
		["git@bitbucket.org:acme/app.git", "https://bitbucket.org/acme/app"],
		["git@gitlab.com:group/sub/app.git", "https://gitlab.com/group/sub/app"],
	])("of %s is %s", (remote, page) => {
		expect(remoteWebPage(remote)).toBe(page);
	});

	test.each(["git@example.com:acme/app.git", "git@work-alias:acme/app.git", "/srv/git/app.git", "file:///srv/app.git", "C:\\repos\\app", ""])("there is none for %p", remote => {
		expect(remoteWebPage(remote)).toBeNull();
	});
});

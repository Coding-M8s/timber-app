import { describe, expect, test } from "bun:test";
import { createReviewLinkInbox } from "../src/bun/review-link-inbox";
import type { Repository, Worktree } from "../src/shared/model";
import { parseRemoteList, remoteListArguments } from "../src/shared/remotes";
import { branchProblem, buildReviewLink, parseReviewLink, remoteKey, sameRemote, withoutCredentials } from "../src/shared/review-link";
import { copyLinkProblem, noRepositoryText, openedText, resolveReviewLink } from "../src/mainview/review-link-format";

/**
 * Review links (issue 676) as pure functions: building one, reading one as
 * pasted or clicked, refusing anything else, matching a remote whichever way
 * it is written, and where a link leads among the listed repositories.
 */

const GITHUB = "git@github.com:coding-m8s/timber.git";
const link = (remote: string, branch: string, round: string) =>
	`timber://review?${new URLSearchParams({ remote, branch, round }).toString()}`;

describe("building and reading a review link", () => {
	test("a link round-trips its remote, branch, and round, branches with + # & % included", () => {
		for (const branch of ["main", "feat/login", "fix/a+b", "fix/50%-off", "c#-port", "x&y"]) {
			const built = buildReviewLink({ remote: GITHUB, branch, round: 3 });
			expect(built.startsWith("timber://review?")).toBe(true);
			expect(parseReviewLink(built)).toEqual({ ok: true, link: { remote: GITHUB, branch, round: 3 } });
		}
	});

	test("building takes the credentials out of the remote", () => {
		const built = buildReviewLink({ remote: "https://bob:ghp_secret@github.com/coding-m8s/timber.git", branch: "main", round: 1 });
		expect(built).not.toContain("ghp_secret");
		expect(built).not.toContain("bob");
		expect(parseReviewLink(built)).toEqual({ ok: true, link: { remote: "https://github.com/coding-m8s/timber.git", branch: "main", round: 1 } });
	});

	test("credentials: https loses its user and password, ssh only its password, scp-like and plain URLs stay", () => {
		expect(withoutCredentials("https://x-access-token:abc@github.com/a/b.git")).toBe("https://github.com/a/b.git");
		expect(withoutCredentials("https://abc@github.com/a/b.git")).toBe("https://github.com/a/b.git");
		expect(withoutCredentials("http://u:p@host.example/a/b")).toBe("http://host.example/a/b");
		expect(withoutCredentials("ssh://git:pw@host.example/a/b")).toBe("ssh://git@host.example/a/b");
		expect(withoutCredentials("ssh://git@host.example/a/b")).toBe("ssh://git@host.example/a/b");
		expect(withoutCredentials(GITHUB)).toBe(GITHUB);
		expect(withoutCredentials("https://github.com/a/b.git")).toBe("https://github.com/a/b.git");
		expect(withoutCredentials("https://tok@github.com/o/n.git?x=1#y")).toBe("https://github.com/o/n.git");
		expect(withoutCredentials("https://github.com/o/n.git?token=abc")).toBe("https://github.com/o/n.git");
	});

	test("spaces around a pasted link are dropped, and timber://review/? is the same link", () => {
		expect(parseReviewLink(`  ${link(GITHUB, "main", "2")}\n`).ok).toBe(true);
		expect(parseReviewLink(`timber://review/?${new URLSearchParams({ remote: GITHUB, branch: "main", round: "2" })}`).ok).toBe(true);
	});

	test("any other scheme, place, or part is refused, with why", () => {
		const query = new URLSearchParams({ remote: GITHUB, branch: "main", round: "1" }).toString();
		const refused = (text: string) => {
			const read = parseReviewLink(text);
			expect(read.ok).toBe(false);
			return read.ok ? "" : read.message;
		};
		expect(refused("")).toBe("Paste a review link.");
		expect(refused(`https://review?${query}`)).toContain("starts with timber://review");
		expect(refused(`timber://other?${query}`)).toContain("starts with timber://review");
		expect(refused(`timber://review/open?${query}`)).toContain("starts with timber://review");
		expect(refused(`timber://user@review?${query}`)).toContain("starts with timber://review");
		expect(refused(`timber://review:80?${query}`)).toContain("starts with timber://review");
		expect(refused("timber://review")).toContain("starts with timber://review");
		expect(refused(`timber://review?${query}#top`)).toContain("after #");
		expect(refused(`timber://review?${query}&run=rm`)).toBe('This review link has "run", which review links never have.');
		expect(refused(`timber://review?${query}&branch=other`)).toBe("This review link names its branch more than once.");
		expect(refused(`timber://review?${new URLSearchParams({ remote: GITHUB, branch: "main" })}`)).toBe("This review link has no round.");
		expect(refused(`timber://review?${"a".repeat(5000)}`)).toContain("too long");
	});

	test("each part is checked: the remote, the branch, and the round", () => {
		const message = (remote: string, branch: string, round: string) => {
			const read = parseReviewLink(link(remote, branch, round));
			return read.ok ? null : read.message;
		};
		expect(message("/home/me/repo", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("file:///home/me/repo", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("ext::sh -c touch% /tmp/x", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("ext::sh", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("https://u:p@github.com/a/b", "main", "1")).toContain("carries a login or a password");
		expect(message("https://token@github.com/a/b", "main", "1")).toContain("carries a login or a password");
		expect(message("https://github.com/a/b?token=abc", "main", "1")).toContain("part after ? or #");
		expect(message("-oProxyCommand=x:y/z", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("--upload-pack=x:foo", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message("git@github.com:a/b\u202e.git", "main", "1")).toBe("This review link's remote is not a remote URL.");
		expect(message(GITHUB, "feat\u202ex", "1")).toBe("This review link's branch is not a branch name.");
		expect(message(GITHUB, "feat\u200bx", "1")).toBe("This review link's branch is not a branch name.");
		// An ssh URL keeps its user, whatever its path holds.
		expect(message("ssh://git@host.example/o/\u00f1", "main", "1")).toBeNull();
		expect(message("ssh://git@host.example/o/{x}", "main", "1")).toBeNull();
		expect(message(GITHUB, "-rf", "1")).toBe("This review link's branch is not a branch name.");
		expect(message(GITHUB, "a..b", "1")).toBe("This review link's branch is not a branch name.");
		expect(message(GITHUB, "main", "0")).toBe("This review link's round is not a round number.");
		expect(message(GITHUB, "main", "01")).toBe("This review link's round is not a round number.");
		expect(message(GITHUB, "main", "1.5")).toBe("This review link's round is not a round number.");
		expect(message(GITHUB, "main", "999999")).toBe("This review link's round is not a round number.");
	});

	test("branch names follow Git's rules", () => {
		for (const good of ["main", "feat/login", "GH-676-review-link", "release/1.2", "a+b"]) expect(branchProblem(good)).toBeNull();
		for (const bad of ["", "-x", "/x", "x/", "x.", "a..b", "a//b", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[", "a\\b", "a@{1}", "@", ".hidden", "x/.y", "x.lock", "a\u0007"]) {
			expect(branchProblem(bad)).not.toBeNull();
		}
	});
});

describe("matching remotes", () => {
	test("ssh, scp-like, and https forms of one host and path are one remote", () => {
		const forms = [
			"git@github.com:coding-m8s/timber.git",
			"ssh://git@github.com/coding-m8s/timber.git",
			"ssh://git@GitHub.com:22/coding-m8s/timber",
			"https://github.com/coding-m8s/timber.git",
			"https://github.com/coding-m8s/timber/",
			"https://github.com/coding-m8s/timber.git/",
			"git://github.com/coding-m8s/timber",
		];
		for (const form of forms) expect(remoteKey(form)).toBe("github.com/coding-m8s/timber");
		expect(sameRemote(forms[0]!, forms[3]!)).toBe(true);
	});

	test("another host or path is another remote; the path's case counts except on hosts that ignore it", () => {
		expect(sameRemote(GITHUB, "https://gitlab.com/coding-m8s/timber.git")).toBe(false);
		expect(sameRemote(GITHUB, "https://github.com/coding-m8s/timber-app.git")).toBe(false);
		expect(sameRemote(GITHUB, "https://github.com/Coding-M8s/Timber.git")).toBe(true);
		expect(sameRemote("git@git.example.com:Team/App.git", "https://git.example.com/team/app.git")).toBe(false);
		expect(sameRemote("git@git.example.com:Team/App.git", "https://git.example.com/Team/App")).toBe(true);
	});

	test("an scp-like remote with an absolute path is a remote too", () => {
		expect(remoteKey("git@git.example.com:/srv/git/app.git")).toBe("git.example.com/srv/git/app");
		expect(sameRemote("git@git.example.com:/srv/git/app.git", "ssh://git@git.example.com/srv/git/app.git")).toBe(true);
	});

	test("a folder or a file URL names no shared repository, so it matches nothing, not even itself", () => {
		for (const local of ["/home/me/repo", "../repo", "file:///home/me/repo", "C:\\repos\\app", "C:/repos/app"]) {
			expect(remoteKey(local)).toBeNull();
			expect(sameRemote(local, local)).toBe(false);
		}
	});
});

describe("the remotes of a repository", () => {
	test("git remote -v is read as one fetch URL per name, without credentials", () => {
		expect(remoteListArguments("/r")).toEqual(["-C", "/r", "remote", "-v"]);
		const output = [
			"origin\thttps://bob:secret@github.com/a/b.git (fetch)",
			"origin\thttps://bob:secret@github.com/a/b.git (push)",
			"upstream\tgit@github.com:c/b.git (fetch)",
			"upstream\tgit@github.com:c/b.git (push)",
			"origin\thttps://github.com/other/b.git (fetch)",
			"not a remote line",
			"",
		].join("\n");
		expect(parseRemoteList(output)).toEqual([
			{ name: "origin", url: "https://github.com/a/b.git" },
			{ name: "upstream", url: "git@github.com:c/b.git" },
		]);
	});

	test("Copy link names the review's remote by its URL, and says why when it cannot", () => {
		const remotes = [{ name: "origin", url: GITHUB }, { name: "mine", url: "/srv/git/timber" }];
		expect(copyLinkProblem("origin", remotes)).toEqual({ url: GITHUB });
		expect(copyLinkProblem(null, remotes)).toHaveProperty("problem");
		expect(copyLinkProblem("upstream", remotes)).toEqual({ problem: "The remote upstream was not found in this repository, so there is no link to copy." });
		expect(copyLinkProblem("mine", remotes)).toEqual({ problem: "The remote mine is a folder on this machine, so a link to it would lead nowhere for anyone else." });
	});
});

function worktree(id: string, path: string, branch: string | null): Worktree {
	return { id, path, branch } as unknown as Worktree;
}
function repository(path: string, name: string, worktrees: Worktree[], available = true): Repository {
	return { path, name, available, worktrees } as unknown as Repository;
}

describe("where a link leads", () => {
	const repositories = [
		repository("/work/timber", "timber", [worktree("t1", "/work/timber", "main"), worktree("t2", "/work/timber-worktrees/login", "feat/login")]),
		repository("/work/timber-copy", "timber copy", [worktree("c1", "/work/timber-copy", "feat/login")]),
		repository("/work/other", "other", [worktree("o1", "/work/other", "feat/login")]),
		repository("/work/gone", "gone", [], false),
	];
	const remotes = {
		"/work/timber": [{ name: "origin", url: GITHUB }],
		"/work/timber-copy": [{ name: "upstream", url: "https://github.com/coding-m8s/timber" }],
		"/work/other": [{ name: "origin", url: "https://github.com/acme/other.git" }],
		"/work/gone": [{ name: "origin", url: GITHUB }],
	};

	test("a link's remote finds every listed repository with it, under any remote name, and their worktrees on the branch", () => {
		const resolution = resolveReviewLink(link("https://github.com/coding-m8s/timber.git", "feat/login", "2"), repositories, remotes);
		expect(resolution).toEqual({
			kind: "found",
			link: { remote: "https://github.com/coding-m8s/timber.git", branch: "feat/login", round: 2 },
			places: [
				{ repository: "/work/timber", repositoryName: "timber", worktree: "t2", path: "/work/timber-worktrees/login", remotes: ["origin"] },
				{ repository: "/work/timber-copy", repositoryName: "timber copy", worktree: "c1", path: "/work/timber-copy", remotes: ["upstream"] },
			],
		});
	});

	test("no repository with the remote names the remote", () => {
		const resolution = resolveReviewLink(link("https://github.com/acme/unknown.git", "main", "1"), repositories, remotes);
		expect(resolution.kind).toBe("no-repository");
		if (resolution.kind === "no-repository") expect(noRepositoryText(resolution.link)).toContain("https://github.com/acme/unknown.git");
	});

	test("no worktree on the branch offers the repositories with the remote", () => {
		expect(resolveReviewLink(link(GITHUB, "feat/new", "1"), repositories, remotes)).toEqual({
			kind: "no-worktree",
			link: { remote: GITHUB, branch: "feat/new", round: 1 },
			repositories: [{ path: "/work/timber", name: "timber" }, { path: "/work/timber-copy", name: "timber copy" }],
		});
	});

	test("a malformed link says why, and reads no remote", () => {
		expect(resolveReviewLink("timber://review?remote=x", repositories, remotes)).toEqual({ kind: "bad", message: "This review link has no branch." });
	});

	test("after opening: no review, a read that failed, another remote, or a round the review lacks, is said", () => {
		const read = { remote: GITHUB, branch: "feat/login", round: 3 };
		const place = { remotes: ["origin"] };
		const opened = (rounds: number[] | null, more: Partial<{ problem: string; syncFailed: boolean; remote: string }> = {}) =>
			openedText(read, place, { rounds, problem: more.problem ?? null, syncFailed: more.syncFailed ?? false, remote: more.remote ?? "origin" });
		expect(opened(null)).toEqual({ text: "There is no review on feat/login yet, so the Review tab does not show.", problem: false });
		expect(opened(null, { problem: "Timber failed." })).toEqual({ text: "The review could not be read: Timber failed.", problem: true });
		// The failed sync said why in its own toast.
		expect(opened(null, { syncFailed: true })).toBeNull();
		expect(opened([1, 2])).toEqual({ text: "The review of feat/login has no round 3. The latest round, 2, shows.", problem: false });
		expect(opened([1, 2, 3])).toBeNull();
		expect(opened([1, 2, 3], { remote: "fork" })).toEqual({
			text: "Timber shares this worktree's reviews through fork, not origin, which the link names: the review shown may not be the link's.",
			problem: true,
		});
	});
});

describe("links handed over by the operating system", () => {
	test("only a review link is kept, the newest, and taken once; a nudge goes once the window can hear one", () => {
		const inbox = createReviewLinkInbox();
		const good = buildReviewLink({ remote: GITHUB, branch: "main", round: 1 });
		expect(inbox.receive("file:///Users/me/notes.txt")).toBe(false);
		expect(inbox.receive(good)).toBe(true);
		let nudges = 0;
		inbox.connect(() => nudges++);
		expect(nudges).toBe(1);
		const newer = buildReviewLink({ remote: GITHUB, branch: "feat/login", round: 2 });
		expect(inbox.receive(newer)).toBe(true);
		expect(nudges).toBe(2);
		expect(inbox.take()).toBe(newer);
		expect(inbox.take()).toBeNull();
		expect(inbox.receive(42 as unknown as string)).toBe(false);
	});
});

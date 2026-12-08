import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Repository, Worktree } from "../src/shared/model";
import {
	describeNewReview, latestRound, parseReviewRefs, readSeenReviews, reviewRefPatterns, reviewRefspec, reviewRemoteOf, roundAuthor, withNewReviews,
} from "../src/shared/review-rounds";
import { createReviewRoundsReader, readReviewRemote } from "../src/bun/review-rounds";
import { placeReview, reviewCommit } from "./support/reviews";
import { fingerprint, git } from "./support/timber";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

describe("the refspec of the review remote's reviews", () => {
	test("copies them, forced, into the app's own namespace, never into Timber's", () => {
		expect(reviewRefspec("origin")).toBe("+refs/timber/reviews/*:refs/timber/app-reviews/origin/*");
		expect(reviewRefspec("my-fork.2")).toBe("+refs/timber/reviews/*:refs/timber/app-reviews/my-fork.2/*");
	});

	test("is none for a remote whose name cannot be one part of a ref", () => {
		for (const name of ["", "a/b", "-x", ".hidden", "a..b", "x.lock", "end.", "with space", "star*", "a:b", "^neg"]) expect(reviewRefspec(name)).toBeNull();
	});
});

describe("reviewRemoteOf", () => {
	test("follows Timber: the configured remote, else origin, else the only remote", () => {
		expect(reviewRemoteOf("upstream", ["origin", "upstream"])).toBe("upstream");
		expect(reviewRemoteOf(null, ["upstream", "origin"])).toBe("origin");
		expect(reviewRemoteOf(null, ["fork"])).toBe("fork");
	});

	test("is none when none fits, or the configured one is not a remote", () => {
		expect(reviewRemoteOf(null, ["one", "two"])).toBeNull();
		expect(reviewRemoteOf(null, [])).toBeNull();
		expect(reviewRemoteOf("gone", ["origin"])).toBeNull();
	});
});

describe("parseReviewRefs", () => {
	test("groups the local and the review remote's copies by branch, each commit once, and leaves other remotes out", () => {
		const output = [
			`refs/timber/reviews/feat/login\0${A}`,
			`refs/timber/app-reviews/origin/feat/login\0${B}`,
			`refs/timber/app-reviews/origin/main\0${C}`,
			`refs/timber/app-reviews/upstream/main\0${A}`,
			`refs/timber/reviews/same\0${A}`,
			`refs/timber/app-reviews/origin/same\0${A}`,
			`refs/timber/reviews/\0${A}`,
			`refs/timber/reviews/bad\0not-a-commit`,
			"",
		].join("\n");
		expect(Object.fromEntries(parseReviewRefs(output, "origin"))).toEqual({ "feat/login": [A, B], main: [C], same: [A] });
		expect(Object.fromEntries(parseReviewRefs(output, null))).toEqual({ "feat/login": [A], same: [A] });
	});

	test("asks Git for the local reviews, and the review remote's copies only when it is known", () => {
		expect(reviewRefPatterns("origin")).toEqual(["refs/timber/reviews/", "refs/timber/app-reviews/origin/"]);
		expect(reviewRefPatterns(null)).toEqual(["refs/timber/reviews/"]);
		expect(reviewRefPatterns("a/b")).toEqual(["refs/timber/reviews/"]);
	});
});

describe("latestRound and roundAuthor", () => {
	test("take the highest round Timber can have written, and nothing else", () => {
		expect(latestRound("rounds/1\nrounds/2\nrounds/10\n")).toBe(10);
		expect(latestRound("rounds/01\nrounds/0\nrounds/1000000\nrounds/x\nother/9\n")).toBeNull();
		expect(latestRound("")).toBeNull();
	});

	test("read who ran a round as one safe, short line, or nothing", () => {
		expect(roundAuthor(JSON.stringify({ ranBy: "alice" }))).toBe("alice");
		expect(roundAuthor(JSON.stringify({ ranBy: "  claude\n(for bob)\u0007 " }))).toBe("claude (for bob)�");
		expect(roundAuthor(JSON.stringify({ ranBy: "x".repeat(200) }))!.length).toBe(80);
		expect(roundAuthor(JSON.stringify({ ranBy: 3 }))).toBeNull();
		expect(roundAuthor(JSON.stringify({ ranBy: "   " }))).toBeNull();
		expect(roundAuthor("not json")).toBeNull();
	});

	test("say a new round in one sentence, naming who ran it when known", () => {
		expect(describeNewReview({ round: 3, by: "alice" })).toBe("New review round 3 by alice");
		expect(describeNewReview({ round: 1, by: null })).toBe("New review round 1");
	});
});

describe("readSeenReviews", () => {
	test("keeps every entry it can read and drops the rest", () => {
		expect(readSeenReviews({ "/work/app": { main: 2, bad: 0, half: 1.5, word: "3", "": 4 }, "/work/empty": { x: -1 }, "": { a: 1 }, "/work/list": [1] })).toEqual({ "/work/app": { main: 2 } });
		expect(readSeenReviews(null)).toEqual({});
		expect(readSeenReviews([])).toEqual({});
	});
});

function worktree(branch: string | null, review?: Worktree["review"]): Worktree {
	return {
		id: `id-${branch}`, path: `/work/app-${branch}`, canonicalPath: null, branch, head: A, primary: false, detached: branch === null, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...(review === undefined ? {} : { review }),
	};
}

function repository(worktrees: Worktree[], failure: string | null = null): Repository {
	return { path: "/work/app", name: "app", available: true, failure, setup: "none", fallbackBase: null, worktrees };
}

describe("withNewReviews: the latest round against the last one seen", () => {
	test("marks a round newer than the one seen, or any round of a branch never seen", () => {
		const { repository: shown, seen } = withNewReviews(repository([
			worktree("seen", { round: 2, by: "alice" }),
			worktree("newer", { round: 3, by: "bob" }),
			worktree("never", { round: 1, by: null }),
		]), { seen: 2, newer: 2 });
		expect(shown.worktrees.map(item => item.newReview ?? null)).toEqual([null, { round: 3, by: "bob" }, { round: 1, by: null }]);
		expect(seen).toEqual({ seen: 2, newer: 2 });
	});

	test("forgets a branch whose review is gone, so its new rounds mark the row, and keeps one whose listing is older than what was seen", () => {
		const { repository: shown, seen } = withNewReviews(repository([
			worktree("gone", null),
			worktree("behind", { round: 3, by: "alice" }),
		]), { gone: 4, behind: 4, elsewhere: 2 });
		// A listing read before a sync brought round 4 never undoes having seen it.
		expect(shown.worktrees.map(item => item.newReview ?? null)).toEqual([null, null]);
		// A branch with no worktree keeps what was seen.
		expect(seen).toEqual({ behind: 4, elsewhere: 2 });
		const again = withNewReviews(repository([worktree("gone", { round: 1, by: "bob" })]), seen);
		expect(again.repository.worktrees[0]!.newReview).toEqual({ round: 1, by: "bob" });
	});

	test("a decision, a new commit on the review with the same round, marks nothing", () => {
		const { repository: shown } = withNewReviews(repository([worktree("decided", { round: 2, by: "alice" })]), { decided: 2 });
		expect(shown.worktrees[0]!.newReview).toBeUndefined();
	});

	test("a branch named as an object's own keys is judged like any other, and never reaches a prototype", () => {
		const { repository: shown } = withNewReviews(repository([worktree("constructor", { round: 1, by: null }), worktree("toString", { round: 1, by: null })]), {});
		expect(shown.worktrees.map(item => item.newReview?.round)).toEqual([1, 1]);
		const read = readSeenReviews(JSON.parse('{"/work/app": {"__proto__": 3, "main": 1}, "__proto__": {"x": 1}}'));
		expect(read).toEqual({ "/work/app": { main: 1 } });
		expect(Object.getPrototypeOf(read["/work/app"])).toBe(Object.prototype);
	});

	test("judges nothing when the review could not be read, or the listing failed", () => {
		const unread = withNewReviews(repository([worktree("unread"), worktree(null)]), { unread: 5 });
		expect(unread.repository.worktrees.every(item => item.newReview === undefined)).toBe(true);
		expect(unread.seen).toEqual({ unread: 5 });
		const failed = withNewReviews(repository([], "timber ls failed"), { kept: 1 });
		expect(failed.seen).toEqual({ kept: 1 });
	});
});

describe("reading review rounds from a real repository", () => {
	let root: string;
	let repo: string;
	let commonDir: string;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-review-rounds-")));
		repo = join(root, "repo");
		git(root, "init", "-q", "-b", "main", repo);
		git(repo, "commit", "-q", "--allow-empty", "-m", "Start");
		commonDir = join(repo, ".git");
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("a decision moves the review to a new commit with the same round, which stays the latest", async () => {
		placeReview(repo, reviewCommit(root, { 1: "alice" }), "refs/timber/reviews/decided");
		const reader = createReviewRoundsReader();
		expect((await reader.read(commonDir, ["decided"], null))?.get("decided")).toEqual({ round: 1, by: "alice" });
		placeReview(repo, reviewCommit(root, { 1: "alice" }, { sam: "{}" }), "refs/timber/reviews/decided");
		expect((await reader.read(commonDir, ["decided"], null))?.get("decided")).toEqual({ round: 1, by: "alice" });
	});

	test("takes the newer of the local review and the review remote's copy, and changes nothing", async () => {
		placeReview(repo, reviewCommit(root, { 1: "alice", 2: "alice" }, { sam: "{}" }), "refs/timber/reviews/feature");
		placeReview(repo, reviewCommit(root, { 1: "alice", 2: "alice", 3: "bob" }), "refs/timber/app-reviews/origin/feature");
		placeReview(repo, reviewCommit(root, { 4: "eve" }), "refs/timber/app-reviews/upstream/feature");
		placeReview(repo, reviewCommit(root, { 1: null }), "refs/timber/reviews/local-only");
		placeReview(repo, reviewCommit(root, { 9: "timber" }), "refs/timber/review-remotes/origin/plain");
		const before = fingerprint(repo);
		const reader = createReviewRoundsReader();
		const rounds = await reader.read(commonDir, ["feature", "local-only", "plain", "feature"], "origin");
		expect(rounds === null ? null : Object.fromEntries(rounds)).toEqual({
			feature: { round: 3, by: "bob" },
			"local-only": { round: 1, by: null },
			plain: null,
		});
		// Without the review remote, only the local review counts.
		expect((await reader.read(commonDir, ["feature"], null))?.get("feature")).toEqual({ round: 2, by: "alice" });
		expect(fingerprint(repo)).toBe(before);
	});

	test("a review with no rounds yet has none, and a folder that is not a repository answers nothing", async () => {
		placeReview(repo, reviewCommit(root, {}, { sam: "{}" }), "refs/timber/reviews/decided");
		const reader = createReviewRoundsReader();
		expect((await reader.read(commonDir, ["decided"], null))?.get("decided")).toBeNull();
		expect(await reader.read(join(root, "nothing"), ["decided"], null)).toBeNull();
	});

	test("the review remote is origin, else the only remote, while Timber has no settings file", async () => {
		const configuredBase = async () => {
			throw new Error("Timber's settings are not read without a settings file.");
		};
		const remote = () => readReviewRemote({ timber: null, commonGitDir: commonDir, primaryRoot: repo, setup: "none", configuredBase });
		expect(await remote()).toBeNull();
		git(repo, "remote", "add", "fork", "https://example.invalid/fork.git");
		expect(await remote()).toBe("fork");
		git(repo, "remote", "add", "origin", "https://example.invalid/app.git");
		expect(await remote()).toBe("origin");
	});

	test("with a settings file, Timber's configured remote counts, and nothing is chosen when it cannot be read", async () => {
		git(repo, "remote", "add", "origin", "https://example.invalid/app.git");
		git(repo, "remote", "add", "upstream", "https://example.invalid/up.git");
		const remote = (answer: { baseBranch: string | null; remote: string | null } | null, timber: string | null = "/usr/bin/timber") =>
			readReviewRemote({ timber, commonGitDir: commonDir, primaryRoot: repo, setup: "repository", configuredBase: async () => answer });
		expect(await remote({ baseBranch: null, remote: "upstream" })).toBe("upstream");
		expect(await remote({ baseBranch: null, remote: null })).toBe("origin");
		expect(await remote(null)).toBeNull();
		expect(await remote({ baseBranch: null, remote: "upstream" }, null)).toBeNull();
		expect(await readReviewRemote({ timber: null, commonGitDir: commonDir, primaryRoot: repo, setup: "unknown", configuredBase: async () => null })).toBeNull();
	});
});

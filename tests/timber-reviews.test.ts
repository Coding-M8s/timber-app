import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReviews } from "../src/bun/reviews";
import type { PullRequestState } from "../src/shared/pull-requests";
import { describeReviewDelete, readReviewDelete, readReviewList, reviewDeleteArguments } from "../src/shared/timber-reviews";
import { readyAt, standIn } from "./support/timber";

/**
 * `timber review list --json` and `timber review delete --json` (issue 688).
 * The `not-github` fixtures are what Timber 0.5.0 printed in a repository
 * whose review remote is a local bare repository, on neither GitHub nor
 * Bitbucket; `read` is a list as its contract describes it when the pull
 * request host answered.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-reviews", name), "utf8");

const pull = (number: number, state: PullRequestState, author: string | null) => ({ number, url: `https://github.com/example/app/pull/${number}`, state, author });
const READ = JSON.stringify({
	schemaVersion: 1, remote: "origin", pullRequests: { outcome: "read", reason: null, diagnostic: null },
	reviews: [
		{ branch: "feat/login", ref: "refs/timber/reviews/feat/login", commit: "a".repeat(40), rounds: 2, pullRequest: pull(12, "merged", "me"), viewerIsAuthor: true },
		{ branch: "feat/theirs", ref: "refs/timber/reviews/feat/theirs", commit: "b".repeat(40), rounds: 1, pullRequest: pull(13, "open", "alice"), viewerIsAuthor: false },
		{ branch: "spike", ref: "refs/timber/reviews/spike", commit: "c".repeat(40), rounds: 0, pullRequest: null, viewerIsAuthor: false },
	],
});

describe("readReviewList", () => {
	test("reads each review with its pull request, rounds, and whether the signed-in login opened it", () => {
		const list = readReviewList(READ, "", 0);
		expect(list).toEqual({
			ok: true, remote: "origin", authorship: null,
			reviews: [
				{ branch: "feat/login", name: "feat/login", ref: "refs/timber/reviews/feat/login", rounds: 2, pullRequest: pull(12, "merged", "me"), viewerIsAuthor: true },
				{ branch: "feat/theirs", name: "feat/theirs", ref: "refs/timber/reviews/feat/theirs", rounds: 1, pullRequest: pull(13, "open", "alice"), viewerIsAuthor: false },
				{ branch: "spike", name: "spike", ref: "refs/timber/reviews/spike", rounds: 0, pullRequest: null, viewerIsAuthor: false },
			],
		});
	});

	test("pull requests that could not be read leave every author unknown, with Timber's reason, as Timber 0.5.0 printed it", () => {
		const list = readReviewList(fixture("list-not-github.json"), "", 0);
		expect(list).toMatchObject({ ok: true, remote: "origin", authorship: { reason: "not-github" }, reviews: [{ branch: "feat/listed", rounds: 0, pullRequest: null, viewerIsAuthor: null }] });
	});

	test("a review remote Timber could not read is a failure in its words", () => {
		expect(readReviewList("", "error: Could not read origin: unable to access.\n", 1)).toEqual({ ok: false, message: "timber review list --json exited with code 1: Could not read origin: unable to access." });
	});

	test("a list that disagrees with itself is not used", () => {
		const record = JSON.parse(READ);
		const unread = (change: (record: { reviews: Record<string, unknown>[]; pullRequests: Record<string, unknown> }) => void) => {
			const copy = structuredClone(record);
			change(copy);
			return readReviewList(JSON.stringify(copy), "", 0).ok;
		};
		expect(unread(copy => { copy.reviews[0]!.viewerIsAuthor = null; })).toBe(false);
		expect(unread(copy => { copy.reviews[0]!.ref = "refs/heads/feat/login"; })).toBe(false);
		expect(unread(copy => { copy.reviews[0]!.rounds = -1; })).toBe(false);
		// Unread pull requests cannot say yes for anyone.
		expect(unread(copy => { copy.pullRequests = { outcome: "failed", reason: "offline", diagnostic: "x" }; })).toBe(false);
		expect(readReviewList(READ, "", 1).ok).toBe(false);
	});
});

describe("readReviewDelete", () => {
	const record = (outcome: string, reason: string | null = null, diagnostic: string | null = null, retainedRefs: unknown[] = []) => JSON.stringify({
		schemaVersion: 1, branch: "feat/login", remote: "origin", ref: "refs/timber/reviews/feat/login", outcome, reason,
		pullRequest: null, deletedRefs: [], retainedRefs, diagnostic,
	});

	test("the command deletes one branch's review without asking, since the app asked, and is shown as it runs", () => {
		expect(reviewDeleteArguments("feat/login")).toEqual(["review", "delete", "--branch", "feat/login", "--yes", "--json"]);
		expect(describeReviewDelete("feat/login")).toBe("timber review delete --branch feat/login --yes --json");
	});

	test("deleted and absent succeed; refused and failed carry Timber's reason", () => {
		expect(readReviewDelete(record("deleted"), "", 0, "feat/login")).toEqual({ ok: true, outcome: "deleted", branch: "feat/login", remote: "origin", ref: "refs/timber/reviews/feat/login", reason: null, diagnostic: null });
		expect(readReviewDelete(record("absent"), "", 0, "feat/login")).toMatchObject({ ok: true, outcome: "absent" });
		expect(readReviewDelete(record("refused", "not-author", "Only its author can delete it."), "", 1, "feat/login")).toMatchObject({ ok: true, outcome: "refused", reason: "not-author", diagnostic: "Only its author can delete it." });
		expect(readReviewDelete(record("failed", null, "declined by hook"), "", 1, "feat/login")).toMatchObject({ ok: true, outcome: "failed", diagnostic: "declined by hook" });
	});

	test("a refusal as Timber 0.5.0 printed it", () => {
		expect(readReviewDelete(fixture("delete-not-github.json"), "", 1, "feat/listed")).toMatchObject({ ok: true, outcome: "refused", reason: "not-github" });
	});

	test("a local ref left behind after the remote deletion exits with 1 and says so", () => {
		const result = readReviewDelete(record("deleted", null, null, [{ ref: "refs/timber/reviews/feat/login", diagnostic: "locked" }]), "", 1, "feat/login");
		expect(result).toMatchObject({ ok: true, outcome: "deleted" });
		expect(result.ok && result.diagnostic).toContain("could not be deleted: locked");
	});

	test("an exit code that does not match, or a record for another branch, is not used", () => {
		expect(readReviewDelete(record("deleted"), "", 1, "feat/login").ok).toBe(false);
		expect(readReviewDelete(record("refused", "not-author"), "", 0, "feat/login").ok).toBe(false);
		expect(readReviewDelete(record("deleted"), "", 0, "feat/other").ok).toBe(false);
	});
});

describe("createReviews with a stand-in Timber", () => {
	let root: string;
	let folder: string;
	const ready = readyAt("0.5.0");
	const listed = (paths: string[]) => async (path: string) => paths.includes(path);

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-reviews-")));
		folder = join(root, "my repo");
		mkdirSync(folder);
	});
	afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

	test("lists with timber review list --json in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "list", { stdout: READ });
		const reviews = createReviews({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await reviews.list({ repository: folder })).toMatchObject({ ok: true, reviews: [{ name: "feat/login" }, { name: "feat/theirs" }, { name: "spike" }] });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["review", "list", "--json"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("deletes with the branch as one argument and --yes, and reads a refusal printed with exit code 1", async () => {
		const timber = standIn(root, "delete", { stdout: fixture("delete-not-github.json"), exitCode: 1 });
		const reviews = createReviews({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await reviews.delete({ repository: folder, branch: "feat/listed" })).toMatchObject({ ok: true, outcome: "refused", reason: "not-github" });
		expect(timber.notes()!.arguments).toEqual(["review", "delete", "--branch", "feat/listed", "--yes", "--json"]);
	});

	test("refuses a repository not in the list, a branch that looks like an option, and a Timber that is not ready, running nothing", async () => {
		const timber = standIn(root, "refused", { stdout: READ });
		const reviews = createReviews({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await reviews.list({ repository: "/elsewhere" })).toEqual({ ok: false, message: "/elsewhere is not a repository in the app's list." });
		expect(await reviews.delete({ repository: folder, branch: "--all" })).toEqual({ ok: false, message: "The request to delete a review names no branch." });
		expect(await reviews.delete(null as never)).toEqual({ ok: false, message: "The request to delete a review names no repository." });
		const missing = createReviews({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: listed([folder]) });
		expect((await missing.list({ repository: folder })).ok).toBe(false);
		expect(timber.notes()).toBeNull();
	});

	test("a deletion stopped at the time limit may have landed, and says so", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("delete-not-github.json"), waitMs: 5_000 });
		const reviews = createReviews({ timber: async () => ready(timber.path), isListed: listed([folder]), timeoutMs: 300 });
		const result = await reviews.delete({ repository: folder, branch: "feat/listed" });
		expect(result.ok === false && result.message).toContain("The review may have been deleted");
	});
});

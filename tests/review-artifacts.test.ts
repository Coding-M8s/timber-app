import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReviewArtifacts } from "../src/bun/review-artifacts";
import { UNSUPPORTED_REVIEW_MESSAGE } from "../src/shared/review-artifact";
import { git, makeRepository, readyAt, standIn } from "./support/timber";

/**
 * The main process's side of the Review tab (issue 662): Timber's
 * `__app-review`, run by stand-ins that print the records Timber main
 * prints, and older rounds and shots read with `git cat-file` from a real
 * review ref, which nothing here changes.
 */

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", name), "utf8");
const ready = readyAt("0.5.7");
/** A recorded record about this test's worktree, whichever recorded path it named. */
const about = (name: string) => fixture(name).replaceAll(/"\/home\/me\/code\/machine [ab]"/g, () => JSON.stringify(worktree));
/** A one-pixel PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let root: string;
let repository: string;
let worktree: string;
let commit: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-review-artifacts-")));
	repository = makeRepository(root, "my repo zażółć");
	worktree = join(root, "my repo zażółć-worktrees", "feature");
	// A review ref as Timber writes it: rounds/<n>/review.json and its shots, on a commit of its own.
	const tree = join(root, "review-tree");
	mkdirSync(join(tree, "rounds", "1", "shots"), { recursive: true });
	const round = JSON.parse(fixture("app-review-read.json")).review;
	writeFileSync(join(tree, "rounds", "1", "review.json"), JSON.stringify(round));
	writeFileSync(join(tree, "rounds", "1", "shots", "sync-output.png"), PNG);
	writeFileSync(join(tree, "rounds", "1", "shots", "hidden.png"), PNG);
	const env = { GIT_DIR: join(repository, ".git"), GIT_WORK_TREE: tree, GIT_INDEX_FILE: join(root, "review-index") };
	const run = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: tree, env: { ...process.env, ...env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.invalid" } }).stdout.toString().trim();
	run("add", "-A");
	const treeId = run("write-tree");
	commit = run("commit-tree", treeId, "-m", "Review round 1");
	git(repository, "update-ref", "refs/timber/reviews/feature", commit);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const listedOnly = (path: string) => async (asked: string) => asked === path;

describe("running timber __app-review", () => {
	test("a read runs read -- <worktree> in the primary checkout, with standard input closed, and reads the record", async () => {
		const timber = standIn(root, "read", { stdout: about("app-review-read.json") });
		const reviews = createReviewArtifacts({ timber: async () => ready(timber.path), isListed: listedOnly(repository) });
		const answer = await reviews.read({ repository, worktree });
		expect(answer.ok && answer.record.outcome).toBe("found");
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-review", "read", "--", worktree]);
		expect(realpathSync(notes.cwd)).toBe(repository);
		expect(notes.input).toBe(0);
	});

	test("a decision passes each value in --option=value form, so a value that starts with a dash stays a value", async () => {
		const timber = standIn(root, "decide", { stdout: about("app-review-decide.json") });
		const reviews = createReviewArtifacts({ timber: async () => ready(timber.path), isListed: listedOnly(repository) });
		const answer = await reviews.decide({ repository, worktree, decision: { kind: "finding", slug: "push-moves-ref", pick: "other", note: "--force is fine" } });
		expect(answer.ok && answer.record.me).toEqual({ login: "bob", name: null });
		expect(timber.notes()!.arguments).toEqual(["__app-review", "decide", "--finding=push-moves-ref", "--pick=other", "--note=--force is fine", "--", worktree]);
		await reviews.decide({ repository, worktree, decision: { kind: "question", slug: "offline-mode", answer: "Keep it." } });
		expect(timber.notes()!.arguments).toEqual(["__app-review", "decide", "--question=offline-mode", "--answer=Keep it.", "--", worktree]);
	});

	test("a sync that cannot reach the remote answers offline, and a Timber without the command says it needs a newer one", async () => {
		const offline = standIn(root, "offline", { stdout: about("app-review-sync-offline.json"), exitCode: 1 });
		const reviews = createReviewArtifacts({ timber: async () => ready(offline.path), isListed: listedOnly(repository) });
		expect(await reviews.sync({ repository, worktree })).toMatchObject({ ok: false, reason: "offline" });
		expect(offline.notes()!.arguments).toEqual(["__app-review", "sync", "--", worktree]);

		const older = standIn(root, "older", { stderr: fixture("unknown-command-0.4.0.stderr"), exitCode: 1 });
		const old = createReviewArtifacts({ timber: async () => ready(older.path, "0.4.0"), isListed: listedOnly(repository) });
		expect(await old.read({ repository, worktree })).toEqual({ ok: false, reason: null, message: UNSUPPORTED_REVIEW_MESSAGE, unsupported: true });
	});

	test("a repository not in the list, a relative worktree, or an incomplete decision is refused, and Timber is not run", async () => {
		const timber = standIn(root, "refused", { stdout: about("app-review-read.json") });
		const unlisted = createReviewArtifacts({ timber: async () => ready(timber.path), isListed: async () => false });
		expect(await unlisted.read({ repository, worktree })).toMatchObject({ ok: false, message: `${repository} is not a repository in the app's list.` });
		const reviews = createReviewArtifacts({ timber: async () => ready(timber.path), isListed: listedOnly(repository) });
		expect(await reviews.read({ repository, worktree: "feature" })).toMatchObject({ ok: false });
		expect(await reviews.decide({ repository, worktree, decision: { kind: "finding", slug: "x" } as never })).toMatchObject({ ok: false, message: "The decision is not complete." });
		expect(timber.notes()).toBeNull();
	});

	test("a Timber that cannot be started is a failure", async () => {
		const reviews = createReviewArtifacts({ timber: async () => ready(join(root, "no such timber")), isListed: listedOnly(repository) });
		expect(await reviews.read({ repository, worktree })).toEqual({ ok: false, reason: null, message: expect.stringContaining(`Could not run timber __app-review for ${worktree}: `), unsupported: false });
	});
});

describe("older rounds and shots", () => {
	const reviews = () => createReviewArtifacts({ timber: async () => ({ state: "missing" }) as never, isListed: listedOnly(repository) });

	test("a round is read from the commit Timber named, offering only the shots it names, and the ref stays where it was", async () => {
		const answer = await reviews().readRound({ repository, worktree, commit, round: 1 });
		if (!answer.ok) throw new Error(answer.message);
		expect(answer.review.findings.map(finding => finding.slug)).toEqual(["push-moves-ref", "missing-push-test", "long-name"]);
		expect(answer.shots).toEqual(["sync-output.png"]);
		expect(git(repository, "rev-parse", "refs/timber/reviews/feature").trim()).toBe(commit);
		expect(await reviews().readRound({ repository, worktree, commit, round: 2 })).toEqual({ ok: false, message: "Round 2 cannot be read. It is not on the review's ref." });
	});

	test("a shot comes as a data URL of its type", async () => {
		const answer = await reviews().readShot({ repository, worktree, commit, round: 1, name: "sync-output.png" });
		expect(answer).toEqual({ ok: true, url: `data:image/png;base64,${PNG.toString("base64")}` });
	});

	test("a request is checked before Git runs: commit, round, shot name, and the repository", async () => {
		expect(await reviews().readRound({ repository, worktree, commit: "HEAD", round: 1 })).toMatchObject({ ok: false, message: expect.stringContaining("names no review commit") });
		expect(await reviews().readRound({ repository, worktree, commit, round: 0 })).toMatchObject({ ok: false, message: expect.stringContaining("names no round") });
		expect(await reviews().readShot({ repository, worktree, commit, round: 1, name: "../review.json" })).toEqual({ ok: false, message: "The request names no shot." });
		expect(await reviews().readShot({ repository, worktree, commit, round: 1, name: "notes.txt" })).toEqual({ ok: false, message: "The request names no shot." });
		const unlisted = createReviewArtifacts({ timber: async () => ({ state: "missing" }) as never, isListed: async () => false });
		expect(await unlisted.readRound({ repository, worktree, commit, round: 1 })).toMatchObject({ ok: false, message: expect.stringContaining("is not a repository in the app's list") });
	});
});

describe("decisions from the window and a phone (issue 1520)", () => {
	/** A main process whose first Timber run is held until the test lets it go, counting the runs that began. */
	function held(name: string, options: Partial<Parameters<typeof createReviewArtifacts>[0]> = {}) {
		const timber = standIn(root, name, { stdout: about("app-review-decide.json") });
		let began = 0;
		let release = () => {};
		const gate = new Promise<void>(resolve => { release = resolve; });
		const reviews = createReviewArtifacts({
			timber: async () => {
				if (++began === 1) await gate;
				return ready(timber.path);
			},
			isListed: listedOnly(repository), ...options,
		});
		return { reviews, began: () => began, release: () => release() };
	}
	const decision = { kind: "question", slug: "offline-mode", answer: "Keep it." } as const;

	test("run one at a time on a worktree, and a phone gone before its turn saves nothing", async () => {
		const { reviews, began, release } = held("turns");
		let asked = 0;
		const window = reviews.decide({ repository, worktree, decision });
		const phone = reviews.decide({ repository, worktree, decision }, () => { asked++; return "This phone was removed."; });
		await Bun.sleep(20);
		expect([began(), asked]).toEqual([1, 0]);
		release();
		expect((await window).ok).toBe(true);
		expect(await phone).toEqual({ ok: false, reason: null, message: "This phone was removed. Nothing was saved.", unsupported: false });
		expect([began(), asked]).toEqual([1, 1]);
	});

	test("another worktree does not wait", async () => {
		const { reviews, release } = held("two-worktrees");
		const first = reviews.sync({ repository, worktree });
		await Bun.sleep(20);
		await reviews.sync({ repository, worktree: join(root, "another") });
		release();
		await first;
	});

	test("each write is told with the login it named, which later reads carry", async () => {
		const told: unknown[] = [];
		const { reviews, release } = held("told", { savedLogin: async () => "saved-login", written: change => told.push(change) });
		release();
		await reviews.decide({ repository, worktree, decision });
		expect(told).toEqual([{ repository, worktree, login: "bob" }]);
		const read = standIn(root, "told-read", { stdout: about("app-review-read.json") });
		const later = createReviewArtifacts({ timber: async () => ready(read.path), isListed: listedOnly(repository), savedLogin: async () => "saved-login" });
		const answer = await later.read({ repository, worktree });
		expect(answer.ok && answer.record.me).toEqual({ login: "saved-login", name: null });
	});
});

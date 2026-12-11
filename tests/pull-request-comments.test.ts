import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPullRequestCommentsReader, readPullRequestComments } from "../src/bun/pull-request-comments";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import type { Repository } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-pr-comments", name), "utf8");
const SECRET = "ghp_SuperSecretToken123";
const ready = readyAt("0.5.2");

let root: string;
let folder: string;
let feature: string;
let detached: string;

/** The repository as Timber would list it, with the worktrees of this test at their real folders. */
const listing = (): Repository => {
	const sample = sampleRepositories[0]!;
	const [primary, other] = sample.worktrees;
	return {
		...sample,
		path: folder,
		worktrees: [
			{ ...primary!, path: folder, branch: "main" },
			{ ...other!, path: feature, branch: "feat/login" },
			{ ...other!, id: "detached", path: detached, branch: null, detached: true },
		],
	};
};

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-pr-comments-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	feature = join(root, "feature");
	detached = join(root, "detached");
	for (const path of [folder, feature, detached]) mkdirSync(path);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("readPullRequestComments with a stand-in Timber", () => {
	test("runs the command in the primary checkout, with the branch as its own argument and standard input closed", async () => {
		const timber = standIn(root, "found", { stdout: fixture("found-github.json") });
		const answer = await readPullRequestComments(timber.path, folder, "feat/login");
		expect(answer.ok && answer.outcome).toBe("found");
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-pr", "comments", "--branch", "feat/login", "--json"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a failed lookup is read from the record Timber prints with exit code 1", async () => {
		const answer = await readPullRequestComments(standIn(root, "signin", { stdout: fixture("sign-in-needed.json"), exitCode: 1 }).path, folder, "feat/login");
		expect(answer).toEqual({ ok: true, outcome: "failed", branch: "feat/login", reason: "sign-in-needed", diagnostic: "No usable GitHub login. Run gh auth login or set GH_TOKEN." });
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("none.json"), waitMs: 5_000 });
		const answer = await readPullRequestComments(timber.path, folder, "feat/login", process.env, 300);
		expect(answer).toEqual({ ok: false, message: `timber __app-pr comments --branch feat/login --json in ${folder} was stopped before it finished. The app waits 0.3 seconds for it.` });
	});
});

describe("createPullRequestCommentsReader", () => {
	const reader = (timber: string, listed = true) => createPullRequestCommentsReader({
		timber: async () => ready(timber),
		isListed: async path => listed && path === folder,
		findRepository: async path => path === folder ? listing() : null,
	});

	test("reads the branch Timber lists for the worktree, never one sent with the request", async () => {
		const timber = standIn(root, "branch", { stdout: fixture("none.json") });
		const answer = await reader(timber.path).read({ repository: folder, worktree: feature, branch: "main" } as never);
		expect(answer).toEqual({ ok: true, outcome: "none", branch: "feat/login" });
		expect(timber.notes()!.arguments).toEqual(["__app-pr", "comments", "--branch", "feat/login", "--json"]);
	});

	test("a detached HEAD has no pull request, and Timber is not run", async () => {
		const timber = standIn(root, "detached", { stdout: fixture("none.json") });
		expect(await reader(timber.path).read({ repository: folder, worktree: detached })).toEqual({ ok: true, outcome: "none", branch: null });
		expect(timber.notes()).toBeNull();
	});

	test("a repository not in the list, or a worktree Timber does not list, is refused, and Timber is not run", async () => {
		const timber = standIn(root, "refused", { stdout: fixture("none.json") });
		expect(await reader(timber.path, false).read({ repository: folder, worktree: feature })).toEqual({ ok: false, message: `${folder} is not a repository in the app's list.` });
		const elsewhere = await reader(timber.path).read({ repository: folder, worktree: join(root, "elsewhere") });
		expect(!elsewhere.ok && elsewhere.message).toStartWith(`Timber lists no worktree at ${join(root, "elsewhere")}`);
		expect(timber.notes()).toBeNull();
	});

	test("a request without a repository or a worktree is refused", async () => {
		const read = reader("/nowhere").read;
		for (const request of [null, {}, { repository: "" }, { repository: folder }, { repository: folder, worktree: 3 }]) {
			expect((await read(request as never)).ok).toBe(false);
		}
	});

	test("nothing runs while Timber is not ready", async () => {
		const notReady = createPullRequestCommentsReader({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: async () => true, findRepository: async () => listing() });
		expect(await notReady.read({ repository: folder, worktree: feature })).toEqual({ ok: false, message: "Timber was not found on PATH." });
	});
});

describe("nothing Timber printed is logged", () => {
	const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
	const spies: ReturnType<typeof spyOn>[] = [];
	afterEach(() => {
		for (const spy of spies.splice(0)) spy.mockRestore();
	});

	test("neither a comment nor a diagnostic reaches the console", async () => {
		const good = standIn(root, "quiet", { stdout: fixture("found-github.json"), stderr: `warning: ${SECRET}\n` });
		const bad = standIn(root, "quiet-failure", { stderr: `error: ${SECRET}\n`, exitCode: 1 });
		for (const method of methods) spies.push(spyOn(console, method));
		expect((await readPullRequestComments(good.path, folder, "feat/login")).ok).toBe(true);
		expect(JSON.stringify(await readPullRequestComments(bad.path, folder, "feat/login"))).toContain(SECRET);
		for (const spy of spies) expect(spy).not.toHaveBeenCalled();
	});
});

describe("the mock engine", () => {
	const TIMBER = "/work/timber";
	const FEATURE = sampleRepositories[0]!.worktrees[1]!;
	const MAIN = sampleRepositories[0]!.worktrees[0]!;

	test("answers the sample comments of a worktree with an open pull request, and none for one without", async () => {
		const engine = createMockEngine();
		const found = await engine.readPullRequestComments({ repository: TIMBER, worktree: FEATURE.path });
		expect(found.ok && found.outcome === "found" && [found.pullRequest.number, found.comments.length]).toEqual([42, 8]);
		expect(await engine.readPullRequestComments({ repository: TIMBER, worktree: MAIN.path })).toEqual({ ok: true, outcome: "none", branch: "main" });
		expect(engine.pullRequestCommentReads(FEATURE.path)).toBe(1);
	});

	test("answers what a test chose, refuses what the main process refuses, and follows Timber's readiness", async () => {
		const engine = createMockEngine();
		engine.setPullRequestComments(FEATURE.path, { ok: false, message: "chosen" });
		expect(await engine.readPullRequestComments({ repository: TIMBER, worktree: FEATURE.path })).toEqual({ ok: false, message: "chosen" });
		engine.setPullRequestComments(FEATURE.path, null);
		expect((await engine.readPullRequestComments({ repository: TIMBER, worktree: FEATURE.path })).ok).toBe(true);
		expect(await engine.readPullRequestComments({ repository: "/work/elsewhere", worktree: FEATURE.path })).toEqual({ ok: false, message: "/work/elsewhere is not a repository in the app's list." });
		const missing = createMockEngine(sampleRepositories, sampleTimberStatuses["not-found"]);
		expect(await missing.readPullRequestComments({ repository: TIMBER, worktree: FEATURE.path })).toEqual({ ok: false, message: "Timber was not found on PATH." });
	});

	test("a worktree whose pull request lookup fails answers the same failure", async () => {
		const engine = createMockEngine();
		engine.setPullRequests(TIMBER, { ok: true, worktrees: [{ path: FEATURE.path, branch: FEATURE.branch!, outcome: "failed", reason: "sign-in-needed", diagnostic: "No usable GitHub login." }] });
		expect(await engine.readPullRequestComments({ repository: TIMBER, worktree: FEATURE.path })).toEqual({ ok: true, outcome: "failed", branch: FEATURE.branch!, reason: "sign-in-needed", diagnostic: "No usable GitHub login." });
	});
});

/** Whether this Timber has `__app-pr comments`. Run the tests with TIMBER_APP_TIMBER_PATH naming a Timber that has it. */
function canReadComments(timber: string | null): boolean {
	if (timber === null) return false;
	const probe = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-probe-")));
	try {
		const result = Bun.spawnSync([timber, "__app-pr", "comments", "--branch", "main", "--json"], { cwd: probe, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 10_000 });
		return result.stdout.toString().startsWith("{");
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

describe.skipIf(!canReadComments(realTimber))("with a real Timber that has __app-pr comments, on a real repository", () => {
	let work: string;
	let repository: string;
	let worktree: string;
	let environment: Record<string, string>;

	beforeAll(() => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-pr-comments-real-")));
		repository = join(work, "sample repo");
		mkdirSync(repository);
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "sample\n");
		git(repository, "add", "README.md");
		git(repository, "commit", "-q", "-m", "init");
		// Not on github.com or bitbucket.org, so Timber reads no login and contacts nothing.
		git(repository, "remote", "add", "origin", "https://gitlab.example.invalid/sample.git");
		worktree = join(work, "sample-worktrees", "feat-login");
		git(repository, "worktree", "add", "-q", "-b", "feat/login", worktree);
		writeFileSync(join(worktree, "README.md"), "sample\nchanged, not committed\n");
		// Only what Timber needs, so nothing of the person's own settings or logins is read.
		environment = { PATH: process.env.PATH ?? "", HOME: join(work, "home"), XDG_CONFIG_HOME: join(work, "config"), XDG_STATE_HOME: join(work, "state"), XDG_DATA_HOME: join(work, "data") };
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true });
	});

	test("a repository off GitHub and Bitbucket is not-github, and reading leaves files and refs intact", async () => {
		const before = [fingerprint(repository), fingerprint(worktree)];
		const answer = await readPullRequestComments(realTimber!, repository, "feat/login", environment);
		expect([fingerprint(repository), fingerprint(worktree)]).toEqual(before);
		expect(answer.ok && answer.outcome === "failed" && answer.reason).toBe("not-github");
	});
});

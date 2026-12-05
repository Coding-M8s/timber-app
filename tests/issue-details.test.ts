import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssueDetailsReader, readIssueDetails } from "../src/bun/issue-details";
import { UNSUPPORTED_DETAILS_MESSAGE } from "../src/shared/issue-details";
import { createMockEngine } from "../src/mainview/engine/mock";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/** The fixtures are described in tests/issue-details-parse.test.ts. */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-details", name), "utf8");

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-details-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const ready = readyAt("0.4.0");

describe("readIssueDetails with a stand-in Timber", () => {
	test("runs timber __app-issue <key> --details --tracker <tracker> in the repository folder, with standard input closed, and reads the whole issue", async () => {
		const timber = standIn(root, "found", { stdout: fixture("jira.json") });
		const result = await readIssueDetails(timber.path, folder, "jira", "TIM-12");
		expect(result).toMatchObject({ ok: true, outcome: "found", details: { key: "TIM-12", priority: "Medium" } });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issue", "TIM-12", "--details", "--tracker", "jira"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a Timber without --details says what the panel needs", async () => {
		const timber = standIn(root, "old", { stderr: fixture("unknown-option-0.4.0.stderr"), exitCode: 1 });
		expect(await readIssueDetails(timber.path, folder, "github", "629")).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_DETAILS_MESSAGE });
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("jira.json"), waitMs: 5_000 });
		const result = await readIssueDetails(timber.path, folder, "jira", "TIM-12", process.env, 300);
		expect(result).toMatchObject({ ok: false, unsupported: false, message: expect.stringContaining("was stopped before it finished") });
	});
});

describe("createIssueDetailsReader", () => {
	test("reads for a repository in the list with the Timber that was found", async () => {
		const timber = standIn(root, "reader", { stdout: fixture("github-not-found.json"), exitCode: 1 });
		const reader = createIssueDetailsReader({ timber: async () => ready(timber.path), isListed: async path => path === folder });
		expect(await reader.read({ repository: folder, tracker: "github", key: "99999" })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});

	test("a repository not in the list, or a request without a known tracker and a key of its shape, is refused, and Timber is not run", async () => {
		const timber = standIn(root, "refused", { stdout: fixture("jira.json") });
		const unlisted = createIssueDetailsReader({ timber: async () => ready(timber.path), isListed: async () => false });
		expect(await unlisted.read({ repository: folder, tracker: "jira", key: "TIM-12" })).toEqual({ ok: false, unsupported: false, message: `${folder} is not a repository in the app's list.` });
		const reader = createIssueDetailsReader({ timber: async () => ready(timber.path), isListed: async () => true });
		const requests = [null, "x", {}, { repository: "", tracker: "github", key: "1" }, { repository: folder, tracker: "gitlab", key: "1" }, { repository: folder, tracker: "github", key: "--help" }, { repository: folder, tracker: "jira", key: "-x" }];
		for (const request of requests) expect(await reader.read(request as never)).toMatchObject({ ok: false, unsupported: false, message: expect.stringContaining("The issue's details") });
		expect(timber.notes()).toBeNull();
	});
});

describe("the mock engine", () => {
	test("answers a sample issue with its description and comments, and any other key as not found", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		const found = await engine.readIssueDetails({ repository, tracker: "github", key: "41" });
		expect(found).toMatchObject({ ok: true, outcome: "found", details: { title: "Look up GitHub issues by number", priority: null, moreComments: false } });
		expect(found.ok && found.outcome === "found" && found.details.comments.map(comment => comment.author)).toEqual(["jo-park", "octo-sam"]);
		expect(await engine.readIssueDetails({ repository, tracker: "jira", key: "TIM-91" })).toMatchObject({ ok: true, outcome: "found", details: { priority: "High", description: expect.any(String) } });
		expect(await engine.readIssueDetails({ repository, tracker: "github", key: "999" })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});

	test("a comment the update took is listed last by the next read, on that issue only", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		const update = await engine.updateIssue(repository, "TIM-90", { tracker: "jira", comment: "Fixed on **main**." });
		expect(update).toMatchObject({ outcome: "updated", tracker: "jira", comment: "added" });
		const read = await engine.readIssueDetails({ repository, tracker: "jira", key: "TIM-90" });
		expect(read.ok && read.outcome === "found" && read.details.comments.at(-1)).toMatchObject({ author: "Alex Doe", body: "Fixed on **main**." });
		const other = await engine.readIssueDetails({ repository, tracker: "jira", key: "TIM-91" });
		expect(other.ok && other.outcome === "found" && other.details.comments).toEqual([]);
	});

	test("one switch acts out a Timber without --details for both the statuses and the details", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		engine.setDetailsOption(false);
		expect(await engine.readIssueDetails({ repository, tracker: "github", key: "41" })).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_DETAILS_MESSAGE });
		expect(await engine.readIssueStatuses({ repository, tracker: "github", key: "41" })).toMatchObject({ ok: false, unsupported: true });
		expect(engine.issueDetailsReads()).toEqual([{ repository, tracker: "github", key: "41" }]);
	});
});

describe.skipIf(realTimber === null)("with the real Timber on PATH, on a real repository", () => {
	test("whether it has --details or not, it says so in a way the app reads, and changes no file or ref", async () => {
		const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-details-real-")));
		try {
			const repository = join(work, "sample repo");
			mkdirSync(repository);
			git(repository, "init", "-q", "-b", "main");
			writeFileSync(join(repository, "README.md"), "sample\n");
			git(repository, "add", "README.md");
			git(repository, "commit", "-q", "-m", "init");
			// Only what Timber needs, so nothing of the person's own settings or logins is read. With no GitHub remote, Timber contacts nothing.
			const environment = { PATH: process.env.PATH ?? "", HOME: join(work, "home"), XDG_CONFIG_HOME: join(work, "config"), XDG_STATE_HOME: join(work, "state"), XDG_DATA_HOME: join(work, "data") };
			const before = [fingerprint(repository), git(repository, "for-each-ref")];
			const result = await readIssueDetails(realTimber!, repository, "github", "1", environment);
			// An older Timber is unsupported; a newer one fails to find a GitHub repository here.
			expect(result.ok ? result.outcome : result.unsupported ? "unsupported" : result.message).toBeOneOf(["unsupported", "failed"]);
			expect([fingerprint(repository), git(repository, "for-each-ref")]).toEqual(before);
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	});
});

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssueStatusReader, readIssueStatuses } from "../src/bun/issue-statuses";
import { createMockEngine } from "../src/mainview/engine/mock";
import { SAMPLE_PROJECT_STATUSES } from "../src/mainview/engine/mock-issue-statuses";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-details", name), "utf8");

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-statuses-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const ready = readyAt("0.4.0");

describe("readIssueStatuses with a stand-in Timber", () => {
	test("runs timber __app-issue <key> --details --tracker <tracker> in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "found", { stdout: fixture("github-project.json") });
		const result = await readIssueStatuses(timber.path, folder, "github", "267");
		expect(result).toMatchObject({ ok: true, outcome: "found" });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issue", "267", "--details", "--tracker", "github"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a Timber without --details is unsupported", async () => {
		const timber = standIn(root, "old", { stderr: fixture("unknown-option-0.4.0.stderr"), exitCode: 1 });
		expect(await readIssueStatuses(timber.path, folder, "github", "629")).toMatchObject({ ok: false, unsupported: true });
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("github-project.json"), waitMs: 5_000 });
		const result = await readIssueStatuses(timber.path, folder, "github", "267", process.env, 300);
		expect(result).toMatchObject({ ok: false, unsupported: false, message: expect.stringContaining("was stopped before it finished") });
	});
});

describe("createIssueStatusReader", () => {
	test("reads for a repository in the list with the Timber that was found", async () => {
		const timber = standIn(root, "reader", { stdout: fixture("github-not-found.json"), exitCode: 1 });
		const reader = createIssueStatusReader({ timber: async () => ready(timber.path), isListed: async path => path === folder });
		expect(await reader.read({ repository: folder, tracker: "github", key: "99999" })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});

	test("a repository not in the list, or a request without a known tracker and a key of its shape, is refused, and Timber is not run", async () => {
		const timber = standIn(root, "refused", { stdout: fixture("github-project.json") });
		const unlisted = createIssueStatusReader({ timber: async () => ready(timber.path), isListed: async () => false });
		expect(await unlisted.read({ repository: folder, tracker: "github", key: "267" })).toEqual({ ok: false, unsupported: false, message: `${folder} is not a repository in the app's list.` });
		const reader = createIssueStatusReader({ timber: async () => ready(timber.path), isListed: async () => true });
		const requests = [null, "x", {}, { repository: "", tracker: "github", key: "1" }, { repository: folder, tracker: "gitlab", key: "1" }, { repository: folder, tracker: "github", key: "--help" }, { repository: folder, tracker: "github", key: "#1" }, { repository: folder, tracker: "jira", key: "-x" }];
		for (const request of requests) expect(await reader.read(request as never)).toMatchObject({ ok: false, unsupported: false });
		expect(timber.notes()).toBeNull();
	});
});

describe("the mock engine", () => {
	test("answers the sample Project's options with [github].project set, Open and Closed without, and acts out an older Timber", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		expect(await engine.readIssueStatuses({ repository, tracker: "github", key: "41" })).toEqual({ ok: true, outcome: "found", statuses: [{ name: "Open", category: "open" }, { name: "Closed", category: "closed" }] });
		const read = await engine.readTimberSettings({ scope: "repository", repository });
		if (read.outcome === "failed") throw new Error(read.failure.diagnostic);
		const saved = await engine.saveTimberSettings({ scope: "repository", repository, revision: read.settings.revision, values: { ...read.settings.values, github: { project: "example/5" } }, editTracked: true });
		expect(saved).toMatchObject({ outcome: "saved" });
		expect(await engine.readIssueStatuses({ repository, tracker: "github", key: "41" })).toEqual({ ok: true, outcome: "found", statuses: [...SAMPLE_PROJECT_STATUSES] });
		engine.setDetailsOption(false);
		expect(await engine.readIssueStatuses({ repository, tracker: "github", key: "41" })).toMatchObject({ ok: false, unsupported: true });
		expect(engine.issueStatusReads()).toHaveLength(3);
	});
});

describe.skipIf(realTimber === null)("with the real Timber on PATH, on a real repository", () => {
	test("whether it has --details or not, it says so in a way the app reads, and changes no file or ref", async () => {
		const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-statuses-real-")));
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
			const result = await readIssueStatuses(realTimber!, repository, "github", "1", environment);
			// An older Timber is unsupported; a newer one fails to find a GitHub repository here.
			expect(result.ok ? result.outcome : result.unsupported ? "unsupported" : result.message).toBeOneOf(["unsupported", "failed"]);
			expect([fingerprint(repository), git(repository, "for-each-ref")]).toEqual(before);
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	});
});

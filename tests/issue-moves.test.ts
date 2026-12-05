import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMoveSupportReader, readMoveSupportIn } from "../src/bun/issue-moves";
import { createMockEngine } from "../src/mainview/engine/mock";
import { FORWARD_ONLY_MESSAGE } from "../src/shared/issue-moves";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/**
 * Which moves the issues board makes (issue 631): the main process's probe
 * of the Timber found, with stand-ins and the real Timber, and the mock
 * engine acting Timber and the tracker out.
 */

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-bot", name), "utf8");

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-moves-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const ready = readyAt("0.4.0");

describe("readMoveSupportIn with a stand-in Timber", () => {
	test("asks for --any-direction without --status in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "main", { stdout: fixture("any-direction-probe-jira-main.stdout"), exitCode: 1 });
		expect(await readMoveSupportIn(timber.path, folder, "jira")).toEqual({ ok: true, support: "any-direction" });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issue-update", "--tracker=jira", "--any-direction", "--", "APP-1"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("0.4.0 moves only forward, and 0.2.0 not at all", async () => {
		const older = standIn(root, "older", { stderr: fixture("unknown-any-direction-0.4.0.stderr"), exitCode: 1 });
		expect(await readMoveSupportIn(older.path, folder, "github")).toEqual({ ok: true, support: "forward-only" });
		const oldest = standIn(root, "oldest", { stderr: fixture("unknown-issue-update-0.2.0.stderr"), exitCode: 1 });
		expect(await readMoveSupportIn(oldest.path, folder, "github")).toEqual({ ok: true, support: "unsupported" });
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("any-direction-probe-github-main.stdout"), exitCode: 1, waitMs: 5_000 });
		expect(await readMoveSupportIn(timber.path, folder, "github", process.env, 300)).toMatchObject({ ok: false, message: expect.stringContaining("was stopped before it finished") });
	});
});

describe("createMoveSupportReader", () => {
	test("reads for a repository in the list with the Timber that was found", async () => {
		const timber = standIn(root, "reader", { stdout: fixture("any-direction-probe-linear-main.stdout"), exitCode: 1 });
		const reader = createMoveSupportReader({ timber: async () => ready(timber.path), isListed: async path => path === folder });
		expect(await reader.read(folder, "linear")).toEqual({ ok: true, support: "any-direction" });
	});

	test("a repository not in the list, or a tracker the app does not know, is refused, and Timber is not run", async () => {
		const timber = standIn(root, "refused", { stdout: fixture("any-direction-probe-github-main.stdout"), exitCode: 1 });
		const unlisted = createMoveSupportReader({ timber: async () => ready(timber.path), isListed: async () => false });
		expect(await unlisted.read(folder, "github")).toEqual({ ok: false, message: `${folder} is not a repository in the app's list.` });
		const reader = createMoveSupportReader({ timber: async () => ready(timber.path), isListed: async () => true });
		expect(await reader.read(folder, "gitlab" as never)).toMatchObject({ ok: false });
		expect(await reader.read("", "github")).toMatchObject({ ok: false });
		expect(timber.notes()).toBeNull();
	});
});

describe("the mock engine", () => {
	async function mockRepository() {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		return { engine, repository };
	}

	test("acts out a Timber that moves both ways by default, and an older one when asked", async () => {
		const { engine, repository } = await mockRepository();
		expect(await engine.readMoveSupport(repository, "jira")).toEqual({ ok: true, support: "any-direction" });
		engine.setMoveSupport("forward-only");
		expect(await engine.readMoveSupport(repository, "jira")).toEqual({ ok: true, support: "forward-only" });
		expect(await engine.readMoveSupport("/nowhere", "jira")).toMatchObject({ ok: false });
		expect(engine.moveSupportReads()).toEqual([{ repository, tracker: "jira" }, { repository, tracker: "jira" }]);
	});

	test("a move is listed by the next read, both ways only with anyDirection, and an unknown status has no transition", async () => {
		const { engine, repository } = await mockRepository();
		const statusOf = async (key: string) => {
			const list = await engine.listIssues({ repository, list: "sprint", tracker: "jira" });
			return list.ok && list.outcome === "found" ? list.issues.find(issue => issue.key === key)?.status : undefined;
		};
		expect(await statusOf("TIM-88")).toEqual({ name: "In Review", category: "in-progress" });
		expect(await engine.updateIssue(repository, "TIM-88", { tracker: "jira", status: "Done", anyDirection: false })).toMatchObject({ outcome: "updated", status: { outcome: "moved", name: "Done" } });
		expect(await statusOf("TIM-88")).toEqual({ name: "Done", category: "closed" });
		expect(await engine.updateIssue(repository, "TIM-88", { tracker: "jira", status: "To Do", anyDirection: false })).toMatchObject({ outcome: "updated", status: { outcome: "already-further" } });
		expect(await engine.updateIssue(repository, "TIM-88", { tracker: "jira", status: "to do", anyDirection: true })).toMatchObject({ outcome: "updated", status: { outcome: "moved", name: "To Do" } });
		expect(await statusOf("TIM-88")).toEqual({ name: "To Do", category: "open" });
		expect(await engine.updateIssue(repository, "TIM-88", { tracker: "jira", status: "To Do", anyDirection: true })).toMatchObject({ outcome: "updated", status: { outcome: "already-there" } });
		expect(await engine.updateIssue(repository, "TIM-88", { tracker: "jira", status: "Nowhere", anyDirection: true })).toMatchObject({ outcome: "failed", detail: { status: { outcome: "no-transition" } } });
		expect(engine.issueMoves().map(move => move.update.status)).toEqual(["Done", "To Do", "to do", "To Do", "Nowhere"]);
	});

	test("an open list no longer holds an issue moved to a closed status", async () => {
		const { engine, repository } = await mockRepository();
		const keys = async () => {
			const list = await engine.listIssues({ repository, list: "open", tracker: "jira" });
			return list.ok && list.outcome === "found" ? list.issues.map(issue => issue.key) : [];
		};
		const before = await keys();
		expect(before).toContain("TIM-91");
		await engine.updateIssue(repository, "TIM-91", { tracker: "jira", status: "Done", anyDirection: true });
		expect(await keys()).toEqual(before.filter(key => key !== "TIM-91"));
	});

	test("an older Timber rejects anyDirection, as the real one rejects the option", async () => {
		const { engine, repository } = await mockRepository();
		engine.setMoveSupport("forward-only");
		expect(await engine.updateIssue(repository, "TIM-90", { tracker: "jira", status: "Done", anyDirection: true })).toEqual({ outcome: "failed", reason: "unsupported", message: `${FORWARD_ONLY_MESSAGE} Nothing was written.`, detail: null });
	});

	test("a bot's update, which never says which way it goes, still gets the bots' answer, as before", async () => {
		const { engine, repository } = await mockRepository();
		expect(await engine.updateIssue(repository, "TIM-90", { tracker: "jira", comment: "Hi" })).toMatchObject({ outcome: "updated", comment: "added" });
		expect(await engine.updateIssue(repository, "12", { status: "Done" })).toMatchObject({ outcome: "updated", key: "12" });
		expect(engine.issueMoves()).toEqual([]);
	});
});

describe.skipIf(realTimber === null)("with the real Timber on PATH, on a real repository", () => {
	test("it says which moves it makes in a way the app reads, and changes no file or ref", async () => {
		const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-moves-real-")));
		try {
			const repository = join(work, "sample repo");
			mkdirSync(repository);
			git(repository, "init", "-q", "-b", "main");
			writeFileSync(join(repository, "README.md"), "sample\n");
			git(repository, "add", "README.md");
			git(repository, "commit", "-q", "-m", "init");
			// Only what Timber needs, so nothing of the person's own settings or logins is read.
			const environment = { PATH: process.env.PATH ?? "", HOME: join(work, "home"), XDG_CONFIG_HOME: join(work, "config"), XDG_STATE_HOME: join(work, "state"), XDG_DATA_HOME: join(work, "data") };
			const before = [fingerprint(repository), git(repository, "for-each-ref")];
			const result = await readMoveSupportIn(realTimber!, repository, "github", environment);
			expect(result.ok).toBe(true);
			expect([fingerprint(repository), git(repository, "for-each-ref")]).toEqual(before);
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	});
});

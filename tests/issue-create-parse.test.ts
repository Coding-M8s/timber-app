import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ISSUE_CREATE_TIMEOUT_MS, ISSUE_CREATE_WITH_PARTS_TIMEOUT_MS, createIssueCreator, issueCreateTimeout } from "../src/bun/issue-create";
import { hasIssueParts, isIssueCreateRequest, issueCreateArguments, issueCreateCommand, readIssueCreate } from "../src/shared/issue-create";
import { bunStandIn, readyAt } from "./support/timber";
import { windows } from "./support/runtime";

/**
 * Records in tests/fixtures/timber-app-issue-create, from Timber's main
 * branch at b18731a (the released 0.5.0). `no-tracker.json` and
 * `jira-not-configured.json` are `timber __app-issue-create` run in a new
 * repository with no tracker set up, without `--tracker` and with
 * `--tracker=jira --body-file`. `created.json` is Timber's own `createIssue`
 * run against a stubbed GitHub that answered issue 41, as Timber's
 * integration test runs it, since the command cannot be pointed at a
 * pretend GitHub. `created-part-not-set.json` is the same, with `--label bug
 * --assignee ghost` and a GitHub that cannot assign ghost, as Timber's test
 * "a part that fails after the GitHub issue exists" runs it, which exits 0.
 * `unknown-command-0.4.0.stderr` was written by hand to
 * Commander's words, as Timber 0.4.0 has no such command.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-create", name), "utf8");
const COMMAND = "timber __app-issue-create --title=<title>";
const read = (stdout: string, exitCode: number, stderr = "") => readIssueCreate(stdout, stderr, exitCode, COMMAND);
const changed = (name: string, change: Record<string, unknown>) => `${JSON.stringify({ ...JSON.parse(fixture(name)), ...change })}\n`;

describe("readIssueCreate", () => {
	test("reads a created issue's key, link, and title", () => {
		expect(read(fixture("created.json"), 0)).toEqual({ outcome: "created", key: "41", url: "https://github.com/acme/widgets/issues/41", title: "Build is broken", bodyCut: false, labels: [], notSet: [], problem: null });
	});

	test("a created issue says which parts were not set, and why, and keeps the issue", () => {
		// Timber's record when `__app-issue-update` refused the assignee: nothing of the update was written (docs/ide-contract.md in Timber).
		const diagnostic = "octo cannot be assigned 41.";
		const record = changed("created.json", {
			bodyCut: true, labels: [],
			assignee: { outcome: "unknown-person", id: "octo" }, priority: { outcome: "not-attempted", name: "High" },
			sprint: { outcome: "not-asked", name: null }, milestone: { outcome: "not-attempted", id: "3", name: "v1" },
			reason: "failed", diagnostic,
		});
		expect(read(record, 0)).toEqual({ outcome: "created", key: "41", url: "https://github.com/acme/widgets/issues/41", title: "Build is broken", bodyCut: true, labels: [], notSet: ["assignee", "priority", "milestone"], problem: diagnostic });
	});

	test("Timber's own record of a part not set reads as created, with the part and Timber's words", () => {
		expect(read(fixture("created-part-not-set.json"), 0)).toEqual({
			outcome: "created", key: "41", url: "https://github.com/acme/widgets/issues/41", title: "Build is broken", bodyCut: false, labels: [], notSet: ["assignee"],
			problem: "The issue was created, but not every part was set: The --assignee person cannot be assigned this issue. Nothing was changed.",
		});
	});

	test("a created issue lists the labels the tracker took", () => {
		const record = changed("created.json", { labels: ["bug", "ui"], priority: { outcome: "set", name: "High" }, sprint: { outcome: "set", name: "Sprint 14" } });
		expect(read(record, 0)).toMatchObject({ outcome: "created", labels: ["bug", "ui"], notSet: [], problem: null });
	});

	test("reads a failure with Timber's reason and words", () => {
		expect(read(fixture("no-tracker.json"), 1)).toEqual({ outcome: "failed", reason: "not-configured", message: "No tracker named and no default tracker configured. Pass --tracker, or set default_tracker." });
		expect(read(fixture("jira-not-configured.json"), 1)).toMatchObject({ outcome: "failed", reason: "not-configured", message: expect.stringContaining("[jira].project") });
	});

	test("a failure whose create went unanswered keeps Timber's words that the issue may exist", () => {
		// Timber's diagnostic for a create sent and not answered in time (src/app-issue-create/read.ts in Timber).
		const diagnostic = "The issue tracker did not answer in time; the issue may or may not have been created. Check the tracker before trying again.";
		expect(read(changed("no-tracker.json", { tracker: "github", title: "Build is broken", reason: "offline", diagnostic }), 1)).toEqual({ outcome: "failed", reason: "offline", message: diagnostic });
	});

	test("refuses schema version 2, saying the issue may have been made", () => {
		for (const [name, exitCode] of [["created.json", 0], ["no-tracker.json", 1]] as const) {
			const answer = read(changed(name, { schemaVersion: 2 }), exitCode);
			expect(answer).toMatchObject({ outcome: "failed", reason: "unreadable", message: expect.stringMatching(/schema version 2.*may have been made/) });
		}
	});

	test("a Timber without the command is unsupported", () => {
		expect(read("", 1, fixture("unknown-command-0.4.0.stderr"))).toEqual({ outcome: "unsupported" });
	});

	test("a record whose parts do not fit together is unreadable", () => {
		expect(read(fixture("created.json"), 1)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(read(fixture("no-tracker.json"), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(read(changed("created.json", { key: null }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(read(changed("no-tracker.json", { reason: "lost" }), 1)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(read(changed("no-tracker.json", { key: "41" }), 1)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(read("not json", 2, "boom")).toMatchObject({ outcome: "failed", reason: "unreadable", message: expect.stringContaining("boom") });
	});
});

describe("issue create arguments", () => {
	const request = { tracker: "jira" as const, title: "-x Build", body: "Steps" };
	const parts = { labels: ["bug", "-ui"], assignee: "me", priority: "High", sprint: "current" as const, milestone: "3" };

	test("each part has its own option, in the order Timber sets them", () => {
		expect(issueCreateArguments({ ...request, ...parts }, "/tmp/f/body.md")).toEqual([
			"__app-issue-create", "--tracker=jira", "--title=-x Build", "--body-file=/tmp/f/body.md",
			"--label=bug", "--label=-ui", "--assignee=me", "--priority=High", "--sprint=current", "--milestone=3",
		]);
		expect(hasIssueParts(request)).toBe(false);
		expect(hasIssueParts({ ...request, labels: [] })).toBe(false);
		expect(hasIssueParts({ ...request, labels: ["bug"] })).toBe(true);
		expect(hasIssueParts({ ...request, sprint: "current" })).toBe(true);
	});

	test("the command shown names each part, but never the title or the body", () => {
		expect(issueCreateCommand({ ...request, ...parts })).toBe("timber __app-issue-create --tracker=jira --title=<title> --body-file=<body> --label=bug --label=-ui --assignee=me --priority=High --sprint=current --milestone=3");
	});

	test("a part must be text with no NUL, and none is refused where a new issue has none", () => {
		expect(isIssueCreateRequest({ ...request, ...parts })).toBe(true);
		for (const bad of [
			{ labels: ["bug", " "] }, { labels: "bug" }, { labels: ["a\0b"] },
			{ assignee: "none" }, { assignee: "" }, { assignee: "a\0" },
			{ priority: " " }, { sprint: "none" }, { sprint: "next" }, { milestone: "none" }, { milestone: "" },
		]) expect(isIssueCreateRequest({ ...request, ...bad })).toBe(false);
	});

	test("join each value to its option, and leave out what is not given", () => {
		expect(issueCreateArguments(request, "/tmp/f/body.md")).toEqual(["__app-issue-create", "--tracker=jira", "--title=-x Build", "--body-file=/tmp/f/body.md"]);
		expect(issueCreateArguments({ tracker: null, title: "Build", body: "" }, null)).toEqual(["__app-issue-create", "--title=Build"]);
	});

	test("the command shown never holds the title, the body, or its file", () => {
		expect(issueCreateCommand(request)).toBe("timber __app-issue-create --tracker=jira --title=<title> --body-file=<body>");
		expect(issueCreateCommand({ ...request, body: "  \n" })).toBe("timber __app-issue-create --tracker=jira --title=<title>");
	});

	test("a request needs a known tracker or null, a title with text and no NUL, and a body", () => {
		expect(isIssueCreateRequest(request)).toBe(true);
		expect(isIssueCreateRequest({ ...request, tracker: null })).toBe(true);
		for (const bad of [{ ...request, tracker: "gitlab" }, { ...request, title: " " }, { ...request, title: "a\0b" }, { ...request, body: undefined }, null]) {
			expect(isIssueCreateRequest(bad)).toBe(false);
		}
	});
});

describe("IssueCreator, with a stand-in Timber", () => {
	let root: string;
	let folder: string;
	let temporary: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-create-")));
		folder = join(root, "my repo");
		temporary = join(root, "temporary");
		mkdirSync(folder);
		mkdirSync(temporary);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/** Notes its arguments, and the body file's text and mode while it is there, then prints the planned record. */
	const STAND_IN = `
const { appendFileSync, readFileSync, statSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const plan = JSON.parse(readFileSync(join(folder, "plan.json"), "utf8"));
const given = process.argv.slice(2);
const file = given.find(arg => arg.startsWith("--body-file="))?.slice("--body-file=".length);
const body = file === undefined ? null : { text: readFileSync(file, "utf8"), mode: statSync(file).mode & 0o777 };
appendFileSync(join(folder, "runs.jsonl"), JSON.stringify({ arguments: given, cwd: process.cwd(), body }) + "\\n");
if (plan.stdout) writeFileSync(1, plan.stdout);
if (plan.stderr) writeFileSync(2, plan.stderr);
process.exit(plan.exitCode ?? 0);
`;

	let made = 0;
	function standIn(plan: { stdout?: string; stderr?: string; exitCode?: number }) {
		const here = join(root, `timber-${made += 1}`);
		mkdirSync(here);
		writeFileSync(join(here, "plan.json"), JSON.stringify(plan));
		const log = join(here, "runs.jsonl");
		return {
			creator: createIssueCreator({ timber: async () => readyAt("0.5.0")(bunStandIn(here, STAND_IN)), isListed: async path => path === folder, temporaryRoot: temporary }),
			runs: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line) as { arguments: string[]; cwd: string; body: { text: string; mode: number } | null }) : [],
		};
	}

	test("sends the body in a file only this user can read, and removes it after", async () => {
		const timber = standIn({ stdout: fixture("created.json") });
		const body = "Slack says:\n\n--title=not an option\n";
		expect(await timber.creator.create(folder, { tracker: "github", title: "Build is broken", body })).toMatchObject({ outcome: "created", key: "41" });
		const [run] = timber.runs();
		expect(run!.cwd).toBe(folder);
		expect(run!.arguments.slice(0, 3)).toEqual(["__app-issue-create", "--tracker=github", "--title=Build is broken"]);
		expect(run!.arguments[3]).toStartWith(`--body-file=${temporary}`);
		expect(run!.body!.text).toBe(body);
		if (!windows) expect(run!.body!.mode).toBe(0o600);
		expect(readdirSync(temporary)).toEqual([]);
	});

	test("a blank body sends no file", async () => {
		const timber = standIn({ stdout: fixture("created.json") });
		await timber.creator.create(folder, { tracker: null, title: "Build is broken", body: " " });
		expect(timber.runs().map(run => run.arguments)).toEqual([["__app-issue-create", "--title=Build is broken"]]);
	});

	test("the file is removed after a failure too", async () => {
		const timber = standIn({ stdout: fixture("no-tracker.json"), exitCode: 1 });
		expect(await timber.creator.create(folder, { tracker: null, title: "Build is broken", body: "Steps" })).toMatchObject({ outcome: "failed", reason: "not-configured" });
		expect(readdirSync(temporary)).toEqual([]);
	});

	test("a Timber without the command is unsupported", async () => {
		const timber = standIn({ stderr: fixture("unknown-command-0.4.0.stderr"), exitCode: 1 });
		expect(await timber.creator.create(folder, { tracker: null, title: "Build is broken", body: "" })).toEqual({ outcome: "unsupported" });
	});

	test("sends each part asked for", async () => {
		const timber = standIn({ stdout: fixture("created.json") });
		await timber.creator.create(folder, { tracker: "github", title: "Build is broken", body: "", labels: ["bug"], assignee: "me", milestone: "3" });
		expect(timber.runs().map(run => run.arguments)).toEqual([["__app-issue-create", "--tracker=github", "--title=Build is broken", "--label=bug", "--assignee=me", "--milestone=3"]]);
	});

	test("waits longer when parts are asked, as Timber then runs a lookup and an update besides the create", () => {
		const request = { tracker: null, title: "Build", body: "" };
		expect(issueCreateTimeout(request)).toBe(ISSUE_CREATE_TIMEOUT_MS);
		expect(issueCreateTimeout({ ...request, priority: "High" })).toBe(ISSUE_CREATE_WITH_PARTS_TIMEOUT_MS);
		// Timber stops each of its three steps after 30 seconds; the app waits past all three.
		expect(ISSUE_CREATE_WITH_PARTS_TIMEOUT_MS).toBeGreaterThan(90_000);
	});

	test("runs nothing for a repository not in the list, or a request that is not complete", async () => {
		const timber = standIn({ stdout: fixture("created.json") });
		expect(await timber.creator.create(join(root, "elsewhere"), { tracker: null, title: "Build", body: "" })).toMatchObject({ outcome: "failed", reason: "failed", message: expect.stringContaining("not a repository in the app's list") });
		expect(await timber.creator.create(folder, { tracker: null, title: "", body: "" })).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(timber.runs()).toEqual([]);
	});
});

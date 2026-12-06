import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssueCreator } from "../src/bun/issue-create";
import { isIssueCreateRequest, issueCreateArguments, issueCreateCommand, readIssueCreate } from "../src/shared/issue-create";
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
 * pretend GitHub. `unknown-command-0.4.0.stderr` was written by hand to
 * Commander's words, as Timber 0.4.0 has no such command.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-create", name), "utf8");
const COMMAND = "timber __app-issue-create --title=<title>";
const read = (stdout: string, exitCode: number, stderr = "") => readIssueCreate(stdout, stderr, exitCode, COMMAND);
const changed = (name: string, change: Record<string, unknown>) => `${JSON.stringify({ ...JSON.parse(fixture(name)), ...change })}\n`;

describe("readIssueCreate", () => {
	test("reads a created issue's key, link, and title", () => {
		expect(read(fixture("created.json"), 0)).toEqual({ outcome: "created", key: "41", url: "https://github.com/acme/widgets/issues/41", title: "Build is broken" });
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

	test("runs nothing for a repository not in the list, or a request that is not complete", async () => {
		const timber = standIn({ stdout: fixture("created.json") });
		expect(await timber.creator.create(join(root, "elsewhere"), { tracker: null, title: "Build", body: "" })).toMatchObject({ outcome: "failed", reason: "failed", message: expect.stringContaining("not a repository in the app's list") });
		expect(await timber.creator.create(folder, { tracker: null, title: "", body: "" })).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(timber.runs()).toEqual([]);
	});
});

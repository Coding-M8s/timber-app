import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssueLister, listBoardFilters, listIssuePeople, listIssues, listMilestones, listSavedFilters } from "../src/bun/issue-lists";
import { UNSUPPORTED_LABEL_MESSAGE } from "../src/shared/issue-lists";
import { createMockEngine, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { REAL_TIMBER_TIMEOUT_MS, bunStandIn, fingerprint, git, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");
const SECRET = "lin_api_SuperSecretKey123";

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-lists-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const ready = readyAt("0.1.3");

describe("listIssues with a stand-in Timber", () => {
	test("runs timber __app-issues with the list and the tracker, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "sprint", { stdout: fixture("sprint-iteration.json") });
		const result = await listIssues(timber.path, folder, "sprint", "github");
		expect(result).toMatchObject({ ok: true, outcome: "found", sprint: { name: "Iteration 1" } });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issues", "sprint", "--tracker", "github"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("assigned and open ask for 50", async () => {
		const timber = standIn(root, "assigned", { stdout: fixture("assigned.json") });
		expect(await listIssues(timber.path, folder, "assigned", "github")).toMatchObject({ ok: true, outcome: "found" });
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "assigned", "--tracker", "github", "--limit", "50"]);
	});

	test("a failed list is Timber's reason, read from exit code 1", async () => {
		const timber = standIn(root, "failed", { stdout: fixture("sprint-not-configured.json"), exitCode: 1 });
		expect(await listIssues(timber.path, folder, "sprint", "github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("a whole sprint of 500 issues with long titles is read", async () => {
		const record = JSON.parse(fixture("sprint-iteration.json"));
		const one = record.issues[0];
		record.issues = Array.from({ length: 500 }, (_, index) => ({ ...one, key: String(index + 1), url: `https://github.com/Coding-M8s/timber/issues/${index + 1}`, title: "t".repeat(300) }));
		const timber = standIn(root, "big", { stdout: `${JSON.stringify(record)}\n` });
		const result = await listIssues(timber.path, folder, "sprint", "github");
		expect(result.ok && result.outcome === "found" && result.issues.length).toBe(500);
	});

	test("a Timber without the command is unsupported", async () => {
		const timber = standIn(root, "old", { stderr: fixture("unknown-command-0.1.3.stderr"), exitCode: 1 });
		expect(await listIssues(timber.path, folder, "sprint", "github")).toMatchObject({ ok: false, unsupported: true });
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("assigned.json"), waitMs: 5_000 });
		const started = Date.now();
		const result = await listIssues(timber.path, folder, "assigned", "github", process.env, 300);
		expect(Date.now() - started).toBeLessThan(4_000);
		expect(result).toEqual({ ok: false, unsupported: false, message: `timber __app-issues in ${folder} was stopped before it finished. The app waits 0.3 seconds for it.` });
	});
});

/** A stand-in Timber that answers by its arguments, as `acts` says, and notes the arguments of every run. */
const SCRIPTED = `
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const acts = JSON.parse(readFileSync(join(folder, "acts.json"), "utf8"));
const given = process.argv.slice(2).join(" ");
appendFileSync(join(folder, "runs.txt"), given + "\\n");
const act = acts[given] ?? { stderr: "no act for " + given, exitCode: 2 };
if (act.stdout) process.stdout.write(act.stdout);
if (act.stderr) process.stderr.write(act.stderr);
process.exitCode = act.exitCode ?? 0;
`;

function scripted(name: string, acts: Record<string, { stdout?: string; stderr?: string; exitCode?: number }>) {
	const here = join(root, name);
	mkdirSync(here, { recursive: true });
	writeFileSync(join(here, "acts.json"), JSON.stringify(acts));
	writeFileSync(join(here, "runs.txt"), "");
	const path = bunStandIn(here, SCRIPTED);
	return { path, runs: () => readFileSync(join(here, "runs.txt"), "utf8").split("\n").filter(line => line !== "") };
}

describe("my issues in the sprint", () => {
	const SPRINT = "__app-issues sprint --tracker github";
	const MY_SPRINT = `${SPRINT} --assigned`;
	const ASSIGNED = "__app-issues assigned --tracker github --limit 50";
	const sprintRecord = (change: (record: any) => void) => {
		const record = JSON.parse(fixture("sprint-iteration.json"));
		change(record);
		return `${JSON.stringify(record)}\n`;
	};

	test("runs sprint --assigned once when Timber has it", async () => {
		const timber = scripted("my-sprint-new", { [MY_SPRINT]: { stdout: sprintRecord(record => { for (const issue of record.issues) issue.assignedToMe = true; }) } });
		const result = await listIssues(timber.path, folder, "my-sprint", "github");
		expect(result).toMatchObject({ ok: true, outcome: "found", sprint: { name: "Iteration 1" } });
		expect(result.ok && result.outcome === "found" && result.partial).toBeFalsy();
		expect(timber.runs()).toEqual([MY_SPRINT]);
	});

	test("a Timber without --assigned reads the sprint and the assigned list, and keeps the sprint's issues assigned to me", async () => {
		const assigned = JSON.parse(fixture("assigned.json"));
		assigned.issues = [{ ...JSON.parse(fixture("sprint-iteration.json")).issues[1] }];
		const timber = scripted("my-sprint-old", {
			[MY_SPRINT]: { stderr: fixture("unknown-option-0.1.4.stderr"), exitCode: 1 },
			[SPRINT]: { stdout: fixture("sprint-iteration.json") },
			[ASSIGNED]: { stdout: `${JSON.stringify(assigned)}\n` },
		});
		const result = await listIssues(timber.path, folder, "my-sprint", "github");
		expect(result).toMatchObject({ ok: true, outcome: "found", partial: true, sprint: { name: "Iteration 1" } });
		expect(result.ok && result.outcome === "found" && result.issues.map(issue => issue.key)).toEqual(["147"]);
		expect(timber.runs()).toEqual([MY_SPRINT, SPRINT, ASSIGNED]);
	});

	test("without --assigned, a sprint that is not set up is said as for sprint, and nothing more is read", async () => {
		const timber = scripted("my-sprint-old-unset", {
			[MY_SPRINT]: { stderr: fixture("unknown-option-0.1.4.stderr"), exitCode: 1 },
			[SPRINT]: { stdout: fixture("sprint-not-configured.json"), exitCode: 1 },
		});
		expect(await listIssues(timber.path, folder, "my-sprint", "github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(timber.runs()).toEqual([MY_SPRINT, SPRINT]);
	});

	test("a Timber without __app-issues is unsupported, and nothing more is read", async () => {
		const timber = scripted("my-sprint-older", { [MY_SPRINT]: { stderr: fixture("unknown-command-0.1.3.stderr"), exitCode: 1 } });
		expect(await listIssues(timber.path, folder, "my-sprint", "github")).toMatchObject({ ok: false, unsupported: true });
		expect(timber.runs()).toEqual([MY_SPRINT]);
	});
});

describe("createIssueLister", () => {
	const listed = (paths: string[]) => async (path: string) => paths.includes(path);

	test("lists a repository from the list with the Timber that was found", async () => {
		const timber = standIn(root, "lister", { stdout: fixture("jira-sign-in-needed.json"), exitCode: 1 });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await lister.list({ repository: folder, list: "sprint", tracker: "jira" })).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed" });
	});

	test("a repository that is not in the list is refused, and Timber is not run", async () => {
		const timber = standIn(root, "unlisted", { stdout: fixture("assigned.json") });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: listed([]) });
		expect(await lister.list({ repository: folder, list: "assigned", tracker: "github" })).toEqual({ ok: false, unsupported: false, message: `${folder} is not a repository in the app's list.` });
		expect(timber.notes()).toBeNull();
	});

	test("a request without a repository, a known list, or a known tracker is refused, and Timber is not run", async () => {
		const timber = standIn(root, "shapes", { stdout: fixture("assigned.json") });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: async () => true });
		const requests = [null, "x", {}, { repository: "", list: "open", tracker: "github" }, { repository: folder, list: "search", tracker: "github" }, { repository: folder, list: "open", tracker: "gitlab" }, { repository: folder, list: "open" }];
		for (const request of requests) expect((await lister.list(request as never)).ok).toBe(false);
		expect(timber.notes()).toBeNull();
	});

	test("nothing runs while Timber is not ready", async () => {
		const lister = createIssueLister({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: listed([folder]) });
		expect(await lister.list({ repository: folder, list: "open", tracker: "github" })).toEqual({ ok: false, unsupported: false, message: "Timber was not found on PATH." });
	});
});

describe("a Jira board's custom filters with a stand-in Timber", () => {
	const filtersRecord = JSON.stringify({ schemaVersion: 1, repository: null, query: "board-filters", tracker: "jira", outcome: "found", sprint: null,
		boardFilters: [{ id: "10", name: "To Do", description: null }], issues: [], truncated: false, unblockedPartial: false, reason: null, diagnostic: null });

	test("lists the board's filters with board-filters and the tracker, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "board-filters", { stdout: `${filtersRecord}\n` });
		expect(await listBoardFilters(timber.path, folder, "jira")).toEqual({ ok: true, outcome: "found", filters: [{ id: "10", name: "To Do", description: null }] });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issues", "board-filters", "--tracker", "jira"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a Timber without board-filters, such as 0.4.0, cannot list them", async () => {
		const timber = standIn(root, "board-filters-old", { stdout: fixture("board-filters-unknown-query-0.4.0.json"), exitCode: 1 });
		expect(await listBoardFilters(timber.path, folder, "jira")).toMatchObject({ ok: false, unsupported: true });
	});

	test("a narrowed list adds a --board-filter per ID, and never falls back to two lists", async () => {
		const timber = standIn(root, "board-filter", { stdout: fixture("open-board-filter-no-board.json"), exitCode: 1 });
		expect(await listIssues(timber.path, folder, "open", "jira", undefined, undefined, ["77", "78"])).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--board-filter", "77", "--board-filter", "78"]);
		// A Timber before --board-filter says so with no record; my issues in the sprint are not then joined from two lists.
		const refused = standIn(root, "board-filter-refused", { stdout: "", stderr: fixture("unknown-board-filter-option-0.4.0.stderr"), exitCode: 1 });
		expect(await listIssues(refused.path, folder, "my-sprint", "jira", undefined, undefined, ["77"])).toMatchObject({ ok: false, unsupported: false });
		expect(refused.notes()!.arguments).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--assigned", "--board-filter", "77"]);
	});

	test("the lister refuses filters Timber cannot take, and a request without a known tracker, and Timber is not run", async () => {
		const timber = standIn(root, "board-filter-shapes", { stdout: `${filtersRecord}\n` });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: async () => true });
		const tooMany = Array.from({ length: 21 }, (_, index) => String(index + 1));
		for (const boardFilters of [["0"], ["7 OR 1=1"], ["--sprint"], [77], "10", tooMany]) {
			expect((await lister.list({ repository: folder, list: "open", tracker: "jira", boardFilters } as never)).ok).toBe(false);
		}
		for (const request of [null, {}, { repository: folder }, { repository: folder, tracker: "gitlab" }, { repository: "", tracker: "jira" }]) {
			expect((await lister.boardFilters(request as never)).ok).toBe(false);
		}
		expect(timber.notes()).toBeNull();
		expect(await lister.boardFilters({ repository: folder, tracker: "jira" })).toMatchObject({ ok: true, outcome: "found" });
	});
});

describe("saved Jira filters with a stand-in Timber", () => {
	test("lists them with filters and the tracker, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "saved-filters", { stdout: fixture("saved-filters-found.json") });
		const result = await listSavedFilters(timber.path, folder, "jira");
		expect(result.ok && result.outcome === "found" && result.filters.map(filter => filter.id)).toEqual(["10009", "10012", "10174", "10010"]);
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issues", "filters", "--tracker", "jira"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("0.4.0's older filters, and a Timber between board filters and saved filters, cannot list them", async () => {
		const old = standIn(root, "saved-filters-0.4.0", { stdout: fixture("saved-filters-found-0.4.0.json") });
		expect(await listSavedFilters(old.path, folder, "jira")).toMatchObject({ ok: false, unsupported: true });
		const between = standIn(root, "saved-filters-a200a62", { stdout: fixture("saved-filters-unknown-query-a200a62.json"), exitCode: 1 });
		expect(await listSavedFilters(between.path, folder, "jira")).toMatchObject({ ok: false, unsupported: true });
	});

	test("a narrowed list adds a --filter per ID after any --board-filter, and never falls back to two lists", async () => {
		const timber = standIn(root, "saved-filter", { stdout: fixture("open-filter-found.json") });
		expect(await listIssues(timber.path, folder, "open", "jira", undefined, undefined, [], null, ["10174"])).toMatchObject({ ok: true, outcome: "found", savedFilters: [{ id: "10174", name: "Needs My attention" }] });
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--filter", "10174"]);
		const both = standIn(root, "saved-and-board-filter", { stdout: fixture("open-board-filter-no-board.json"), exitCode: 1 });
		await listIssues(both.path, folder, "open", "jira", undefined, undefined, ["77"], null, ["10174"]);
		expect(both.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--board-filter", "77", "--filter", "10174"]);
		// A Timber before --filter says so with no record; my issues in the sprint are not then joined from two lists.
		const refused = standIn(root, "saved-filter-refused", { stdout: "", stderr: fixture("unknown-filter-option-0.4.0.stderr"), exitCode: 1 });
		expect(await listIssues(refused.path, folder, "my-sprint", "jira", undefined, undefined, [], null, ["10174"])).toMatchObject({ ok: false, unsupported: false });
		expect(refused.notes()!.arguments).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--assigned", "--filter", "10174"]);
	});

	test("the lister passes saved filters, refuses ones Timber cannot take, and a request without a known tracker, and Timber is not run", async () => {
		const refusedRun = standIn(root, "saved-filter-shapes", { stdout: fixture("saved-filters-found.json") });
		const lister = createIssueLister({ timber: async () => ready(refusedRun.path), isListed: async () => true });
		const tooMany = Array.from({ length: 21 }, (_, index) => String(index + 1));
		for (const savedFilters of [["0"], ["filter = 1"], ["--sprint"], [10174], "10174", tooMany]) {
			expect((await lister.list({ repository: folder, list: "open", tracker: "jira", savedFilters } as never)).ok).toBe(false);
		}
		for (const request of [null, {}, { repository: folder }, { repository: folder, tracker: "gitlab" }, { repository: "", tracker: "jira" }]) {
			expect((await lister.savedFilters(request as never)).ok).toBe(false);
		}
		expect(refusedRun.notes()).toBeNull();
		expect(await lister.savedFilters({ repository: folder, tracker: "jira" })).toMatchObject({ ok: true, outcome: "found" });
		const listing = standIn(root, "saved-filter-list", { stdout: fixture("open-filter-found.json") });
		const listLister = createIssueLister({ timber: async () => ready(listing.path), isListed: async () => true });
		expect(await listLister.list({ repository: folder, list: "open", tracker: "jira", savedFilters: ["10174", "10174"] })).toMatchObject({ ok: true, outcome: "found" });
		expect(listing.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--filter", "10174"]);
	});
});

describe("the people an issue can be assigned to, with a stand-in Timber", () => {
	test("lists them with people and the tracker, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "people", { stdout: fixture("people-github.json") });
		expect(await listIssuePeople(timber.path, folder, "github")).toMatchObject({ ok: true, outcome: "found", people: [{ id: "bo-sebring" }, { id: "rafal-p", me: true }, { id: "will-friend" }] });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issues", "people", "--tracker", "github"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a Timber without people, such as 0.4.0, cannot list them, and a tracker that cannot is Timber's reason", async () => {
		const old = standIn(root, "people-old", { stdout: fixture("people-unknown-query-0.4.0.json"), exitCode: 1 });
		expect(await listIssuePeople(old.path, folder, "github")).toMatchObject({ ok: false, unsupported: true });
		const linear = standIn(root, "people-linear", { stdout: fixture("people-linear-not-configured.json"), exitCode: 1 });
		expect(await listIssuePeople(linear.path, folder, "linear")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("the lister refuses a request without a repository or a known tracker, and Timber is not run", async () => {
		const timber = standIn(root, "people-shapes", { stdout: fixture("people-github.json") });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: async path => path === folder });
		for (const request of [null, {}, { repository: folder }, { repository: folder, tracker: "gitlab" }, { repository: "", tracker: "github" }, { repository: join(root, "elsewhere"), tracker: "github" }]) {
			expect((await lister.people(request as never)).ok).toBe(false);
		}
		expect(timber.notes()).toBeNull();
		expect(await lister.people({ repository: folder, tracker: "github" })).toMatchObject({ ok: true, outcome: "found" });
	});
});

describe("milestones, with a stand-in Timber (issue 636)", () => {
	test("lists the open milestones with milestones and the tracker, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "milestones", { stdout: fixture("milestones-github.json") });
		const result = await listMilestones(timber.path, folder, "github");
		expect(result).toMatchObject({ ok: true, outcome: "found", truncated: false });
		expect(result.ok && result.outcome === "found" && result.milestones[15]).toEqual({ id: "16", name: "16 Notifications", dueOn: null, openIssues: 1 });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-issues", "milestones", "--tracker", "github"]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a Timber without milestones, such as 0.4.0, cannot list them, and a tracker that is not set up is Timber's reason", async () => {
		const old = standIn(root, "milestones-old", { stdout: fixture("milestones-unknown-query-0.4.0.json"), exitCode: 1 });
		expect(await listMilestones(old.path, folder, "github")).toMatchObject({ ok: false, unsupported: true });
		const linear = standIn(root, "milestones-linear", { stdout: fixture("milestones-linear-not-configured.json"), exitCode: 1 });
		expect(await listMilestones(linear.path, folder, "linear")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("a list narrowed to a milestone asks with --milestone, last, as its own argument", async () => {
		const timber = standIn(root, "open-milestone", { stdout: fixture("open-milestone.json") });
		const result = await listIssues(timber.path, folder, "open", "github", undefined, undefined, [], null, [], "16");
		expect(result).toMatchObject({ ok: true, outcome: "found", issues: [{ key: "123", milestone: { id: "16", name: "16 Notifications" } }] });
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50", "--milestone", "16"]);
		const unknown = standIn(root, "open-milestone-unknown", { stdout: fixture("open-milestone-not-found.json"), exitCode: 1 });
		expect(await listIssues(unknown.path, folder, "open", "github", undefined, undefined, [], null, [], "9999")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});

	test("my issues in the sprint narrowed to a milestone never fall back to the whole sprint on a Timber without --assigned", async () => {
		const timber = standIn(root, "my-sprint-milestone", { stderr: fixture("unknown-option-0.1.4.stderr"), exitCode: 1 });
		const result = await listIssues(timber.path, folder, "my-sprint", "github", undefined, undefined, [], null, [], "none");
		expect(result.ok).toBe(false);
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "sprint", "--tracker", "github", "--assigned", "--milestone", "none"]);
	});

	test("the lister refuses a milestone in another tracker's shape, and a milestones request without a repository or a known tracker, and Timber is not run", async () => {
		const timber = standIn(root, "milestone-shapes", { stdout: fixture("milestones-github.json") });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: async path => path === folder });
		for (const milestone of ["v1", "016", "", "0b6f3f0e-6c1e-4a8e-9f00-1d2e3f4a5b6c", 16]) {
			expect((await lister.list({ repository: folder, list: "open", tracker: "github", milestone } as never)).ok).toBe(false);
		}
		expect((await lister.list({ repository: folder, list: "open", tracker: "linear", milestone: "16" })).ok).toBe(false);
		for (const request of [null, {}, { repository: folder }, { repository: folder, tracker: "gitlab" }, { repository: join(root, "elsewhere"), tracker: "github" }]) {
			expect((await lister.milestones(request as never)).ok).toBe(false);
		}
		expect(timber.notes()).toBeNull();
		expect(await lister.milestones({ repository: folder, tracker: "github" })).toMatchObject({ ok: true, outcome: "found" });
		const listing = standIn(root, "milestone-list", { stdout: fixture("open-milestone-none.json") });
		const listLister = createIssueLister({ timber: async () => ready(listing.path), isListed: async () => true });
		expect(await listLister.list({ repository: folder, list: "open", tracker: "github", milestone: "none" })).toEqual({ ok: true, outcome: "found", issues: [], truncated: false, sprint: null });
		expect(listing.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50", "--milestone", "none"]);
	});
});

describe("open issues with a label, with a stand-in Timber", () => {
	test("asks for the label as one argument with the option, so a name starting with - is never read as an option", async () => {
		const timber = standIn(root, "label", { stdout: fixture("open-label.json") });
		const result = await listIssues(timber.path, folder, "open", "github", undefined, undefined, [], "area: agents");
		expect(result).toMatchObject({ ok: true, outcome: "found", truncated: true });
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50", "--label=area: agents"]);
		const dashed = standIn(root, "label-dashed", { stdout: fixture("open-label-none.json") });
		expect(await listIssues(dashed.path, folder, "open", "github", undefined, undefined, [], "--sprint")).toMatchObject({ ok: true, outcome: "none" });
		expect(dashed.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50", "--label=--sprint"]);
	});

	test("with custom filters too, both go to Timber", async () => {
		const timber = standIn(root, "label-filters", { stdout: fixture("open-label-none.json").replace('"tracker":"github"', '"tracker":"jira"').replace('"filters":[]', '"filters":[],"boardFilters":[{"id":"77","name":"Mine"}]') });
		await listIssues(timber.path, folder, "open", "jira", undefined, undefined, ["77"], "triage");
		expect(timber.notes()!.arguments).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--label=triage", "--board-filter", "77"]);
	});

	test("a Timber without --label, such as 0.2.0, is unsupported and says what is needed", async () => {
		const timber = standIn(root, "label-refused", { stdout: "", stderr: fixture("unknown-label-option-0.2.0.stderr"), exitCode: 1 });
		expect(await listIssues(timber.path, folder, "open", "github", undefined, undefined, [], "bug")).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_LABEL_MESSAGE });
	});

	test("the lister refuses a label Timber cannot take, or one on a list other than Open issues, and Timber is not run", async () => {
		const timber = standIn(root, "label-shapes", { stdout: fixture("open-label.json") });
		const lister = createIssueLister({ timber: async () => ready(timber.path), isListed: async () => true });
		for (const label of ["", "   ", "a\nb", "a\u0007b", "x".repeat(101), 7, null]) {
			expect((await lister.list({ repository: folder, list: "open", tracker: "github", label } as never)).ok).toBe(false);
		}
		for (const list of ["sprint", "assigned", "my-sprint"] as const) {
			expect((await lister.list({ repository: folder, list, tracker: "github", label: "bug" })).ok).toBe(false);
		}
		expect(timber.notes()).toBeNull();
		expect(await lister.list({ repository: folder, list: "open", tracker: "github", label: "x".repeat(100) })).toMatchObject({ ok: true, outcome: "found" });
	});
});

describe("nothing Timber printed is logged", () => {
	const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
	const spies: ReturnType<typeof spyOn>[] = [];
	afterEach(() => {
		for (const spy of spies.splice(0)) spy.mockRestore();
	});

	test("neither a record nor a diagnostic reaches the console", async () => {
		const good = standIn(root, "quiet-record", { stdout: fixture("assigned.json"), stderr: `warning: ${SECRET}\n` });
		const bad = standIn(root, "quiet-failure", { stderr: `error: ${SECRET}\n`, exitCode: 1 });
		for (const method of methods) spies.push(spyOn(console, method));
		expect((await listIssues(good.path, folder, "assigned", "github")).ok).toBe(true);
		expect(JSON.stringify(await listIssues(bad.path, folder, "assigned", "github"))).toContain(SECRET);
		for (const spy of spies) expect(spy).not.toHaveBeenCalled();
	});
});

describe("the mock engine", () => {
	const list = (engine: ReturnType<typeof createMockEngine>, which: "sprint" | "assigned" | "open", tracker: "github" | "jira" | "linear", repository = "/work/timber") =>
		engine.listIssues({ repository, list: which, tracker });

	test("lists each tracker's sample sprint, and marks issues that have a worktree", async () => {
		const engine = createMockEngine();
		const jira = await list(engine, "sprint", "jira");
		if (!jira.ok || jira.outcome !== "found") throw new Error("not found");
		expect(jira.sprint).toEqual({ name: "TIM Sprint 14", source: "jira-board" });
		expect(jira.issues.find(issue => issue.key === "TIM-88")!.worktree?.branch).toBe("fix/macos-portability");
		const github = await list(engine, "sprint", "github");
		expect(github.ok && github.outcome === "found" && github.issues.find(issue => issue.key === "41")!.worktree?.branch).toBe("feat/github-issue-lookup");
	});

	test("assigned and open hold no closed issues, and Linear without a team is not set up", async () => {
		const engine = createMockEngine();
		for (const which of ["assigned", "open"] as const) {
			const result = await list(engine, which, "jira");
			expect(result.ok && result.outcome === "found" && result.issues.every(issue => issue.status.category !== "closed")).toBe(true);
		}
		expect(await list(engine, "sprint", "linear")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("lists the open issues carrying a label, matched without case, records the label, and acts out a Timber without --label", async () => {
		const engine = createMockEngine();
		const all = await list(engine, "open", "jira");
		if (!all.ok || all.outcome !== "found") throw new Error("not found");
		const label = all.issues.flatMap(issue => issue.labels ?? [])[0]!;
		const labelled = await engine.listIssues({ repository: "/work/timber", list: "open", tracker: "jira", label: label.toUpperCase() });
		expect(labelled.ok && labelled.outcome === "found" && labelled.issues.length > 0 && labelled.issues.every(issue => issue.labels!.some(one => one.toLowerCase() === label.toLowerCase()))).toBe(true);
		expect(await engine.listIssues({ repository: "/work/timber", list: "open", tracker: "jira", label: "nobody has this" })).toEqual({ ok: true, outcome: "none" });
		expect(engine.issueListReads().at(-1)).toEqual({ repository: "/work/timber", list: "open", tracker: "jira", label: "nobody has this" });
		engine.setLabelOption(false);
		expect(await engine.listIssues({ repository: "/work/timber", list: "open", tracker: "jira", label })).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_LABEL_MESSAGE });
		expect(await list(engine, "open", "jira")).toMatchObject({ ok: true, outcome: "found" });
	});

	test("answers what a test chose, for one list or all, counts each read, and refuses as the main process does", async () => {
		const engine = createMockEngine();
		engine.setIssueList({ ok: true, outcome: "none" }, "sprint");
		expect(await list(engine, "sprint", "jira")).toEqual({ ok: true, outcome: "none" });
		expect(await list(engine, "open", "jira")).toMatchObject({ ok: true, outcome: "found" });
		engine.setIssueList(null, "sprint");
		expect(engine.issueListReads()).toEqual([{ repository: "/work/timber", list: "sprint", tracker: "jira" }, { repository: "/work/timber", list: "open", tracker: "jira" }]);
		expect(await list(engine, "open", "jira", "/work/nowhere")).toEqual({ ok: false, unsupported: false, message: "/work/nowhere is not a repository in the app's list." });
		const missing = createMockEngine(undefined, sampleTimberStatuses["not-found"]);
		expect(await list(missing, "open", "github")).toEqual({ ok: false, unsupported: false, message: "Timber was not found on PATH." });
	});
});

/** Whether this Timber has `__app-issues`. Run the tests with TIMBER_APP_TIMBER_PATH naming a Timber that has it. */
function canListIssues(timber: string | null): boolean {
	if (timber === null) return false;
	const probe = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-probe-")));
	try {
		const result = Bun.spawnSync([timber, "__app-issues", "sprint", "--tracker", "linear"], { cwd: probe, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 10_000 });
		return result.stdout.toString().startsWith("{");
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

describe.skipIf(!canListIssues(realTimber))("with a real Timber that has __app-issues, on a real repository", () => {
	let work: string;
	let repository: string;
	let environment: Record<string, string>;

	beforeAll(() => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-issue-lists-real-")));
		repository = join(work, "sample repo");
		mkdirSync(repository);
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "sample\n");
		git(repository, "add", "README.md");
		git(repository, "commit", "-q", "-m", "init");
		git(repository, "worktree", "add", "-q", "-b", "feat/one", join(work, "one"));
		// Only what Timber needs, so nothing of the person's own settings or logins is read. With nothing set up, Timber contacts nothing.
		environment = { PATH: process.env.PATH ?? "", HOME: join(work, "home"), XDG_CONFIG_HOME: join(work, "config"), XDG_STATE_HOME: join(work, "state"), XDG_DATA_HOME: join(work, "data") };
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true });
	});

	test("a sprint that is not set up is not-configured, Jira without a site is sign-in needed, and nothing changes a file or a ref", async () => {
		const before = [fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")];
		expect(await listIssues(realTimber!, repository, "sprint", "github", environment)).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(await listIssues(realTimber!, repository, "sprint", "linear", environment)).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		// With or without --assigned in this Timber, my issues in a sprint that is not set up say so as the sprint does.
		expect(await listIssues(realTimber!, repository, "my-sprint", "github", environment)).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(await listIssues(realTimber!, repository, "open", "linear", environment)).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(await listIssues(realTimber!, repository, "sprint", "jira", environment)).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed" });
		expect(await listIssues(realTimber!, repository, "assigned", "github", environment)).toMatchObject({ ok: true, outcome: "failed" });
		expect([fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")]).toEqual(before);
	});

	test("people with nothing set up are not-configured, or unsupported by a Timber without the query, and nothing changes a file or a ref", async () => {
		const before = [fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")];
		const linear = await listIssuePeople(realTimber!, repository, "linear", environment);
		// Timber 0.4.0 has no people query; one built from main says Linear has no team set up.
		expect(linear.ok ? linear.outcome === "failed" && linear.reason : linear.unsupported).toBe(linear.ok ? "not-configured" : true);
		const jira = await listIssuePeople(realTimber!, repository, "jira", environment);
		expect(jira.ok ? jira.outcome : jira.unsupported).toBe(jira.ok ? "failed" : true);
		expect([fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")]).toEqual(before);
	});

	test("milestones with nothing set up are not-configured, or unsupported by a Timber without the query, and nothing changes a file or a ref", async () => {
		const before = [fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")];
		const linear = await listMilestones(realTimber!, repository, "linear", environment);
		// Timber 0.4.0 has no milestones query; one built from main says Linear has no team set up.
		expect(linear.ok ? linear.outcome === "failed" && linear.reason : linear.unsupported).toBe(linear.ok ? "not-configured" : true);
		const jira = await listMilestones(realTimber!, repository, "jira", environment);
		expect(jira.ok ? jira.outcome : jira.unsupported).toBe(jira.ok ? "failed" : true);
		expect([fingerprint(repository), fingerprint(join(work, "one")), git(repository, "for-each-ref")]).toEqual(before);
	});
});

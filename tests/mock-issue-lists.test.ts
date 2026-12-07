import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { UNSUPPORTED_ASSIGNEE_MESSAGE } from "../src/shared/bots";
import { UNSUPPORTED_PEOPLE_MESSAGE } from "../src/shared/issue-people";
import { UNSUPPORTED_MILESTONES_MESSAGE } from "../src/shared/issue-milestones";
import { sampleIssueList, sampleLabels, sampleOpenList, sampleSprintList } from "../src/mainview/engine/mock-issue-lists";
import type { Issue } from "../src/shared/issues";

const issue = (key: string, assignee: string | null, closed = false): Issue => ({
	tracker: "jira", key, url: `https://example.atlassian.net/browse/${key}`, title: key,
	status: closed ? { name: "Done", category: "closed" } : { name: "To Do", category: "open" }, assignee,
});
const under = { sprint: { name: "S1", source: "jira-board" as const }, issues: [issue("TIM-1", "Alex Doe"), issue("TIM-2", null), issue("TIM-3", "Alex Doe", true)] };
// The failures are shared constants, so they are read, never matched against an asymmetric matcher, which would write into them.
const diagnostic = (result: ReturnType<typeof sampleOpenList>) => result.ok && result.outcome === "failed" ? result.diagnostic : null;
const keys = (result: ReturnType<typeof sampleOpenList>) => result.ok && result.outcome === "found" ? result.issues.map(found => found.key) : result;

describe("the mock issue lists' parts", () => {
	test("a sprint that is not set up answers why", () => {
		expect(diagnostic(sampleSprintList("sprint", "jira", "no-jira-sprint"))).toStartWith("No Jira sprint");
		expect(diagnostic(sampleSprintList("sprint", "github", "no-github-sprint"))).toStartWith("No GitHub sprint");
		expect(diagnostic(sampleSprintList("my-sprint", "linear", null))).toStartWith("No Linear team");
	});

	test("the sprint lists every issue in it, and my sprint only mine", () => {
		expect(sampleSprintList("sprint", "jira", under)).toMatchObject({ outcome: "found", sprint: under.sprint });
		expect(keys(sampleSprintList("sprint", "jira", under))).toEqual(["TIM-1", "TIM-2", "TIM-3"]);
		expect(keys(sampleSprintList("my-sprint", "jira", under))).toEqual(["TIM-1", "TIM-3"]);
	});

	test("the open list adds the sprint's open issues, and assigned only mine", () => {
		expect(keys(sampleOpenList("open", "jira", under))).toEqual(["TIM-96", "TIM-95", "TIM-1", "TIM-2"]);
		expect(keys(sampleOpenList("assigned", "jira", under))).toEqual(["TIM-1"]);
		expect(sampleOpenList("open", "jira", under)).toMatchObject({ sprint: null });
	});

	test("with no sprint set up, the sample sprint's issues are still open ones", () => {
		expect(keys(sampleOpenList("open", "jira", "no-jira-sprint"))).toContain("TIM-91");
		expect(keys(sampleOpenList("open", "github", "no-github-sprint"))).toEqual(["46", "45", "41", "42", "44"]);
	});

	test("Linear's open list needs a team", () => {
		expect(diagnostic(sampleOpenList("open", "linear", null))).toStartWith("No Linear team");
		expect(keys(sampleOpenList("assigned", "linear", null))).toEqual(["API-19"]);
	});

	test("each sample issue has its labels, with blocked for one labeled so", () => {
		expect(sampleLabels({ tracker: "github", key: "41" })).toEqual(["enhancement", "area: issues"]);
		expect(sampleLabels({ tracker: "github", key: "45" })).toEqual(["area: diff", "blocked"]);
		expect(sampleLabels({ tracker: "jira", key: "TIM-80" })).toEqual([]);
		const open = sampleIssueList("open", "jira");
		expect(open.ok && open.outcome === "found" && open.issues.find(found => found.key === "TIM-91")?.labels).toEqual(["proxy", "bug"]);
	});

	test("a GitHub sprint read from a Project iteration carries each issue's Project Status; a milestone and the open list do not", () => {
		const statuses = (result: ReturnType<typeof sampleIssueList>) => result.ok && result.outcome === "found" ? result.issues.map(found => [found.key, found.projectStatus]) : [];
		const project = sampleIssueList("sprint", "github", { github: { project: "example/5" } });
		expect(project).toMatchObject({ sprint: { name: "Iteration 3", source: "github-iteration" } });
		expect(statuses(project)).toEqual([["41", "In progress"], ["42", null], ["44", "In review"], ["7", "Done"]]);
		expect(statuses(sampleIssueList("sprint", "github", { github: { milestone: "v0.3" } })).every(([, status]) => status === null)).toBe(true);
		expect(statuses(sampleIssueList("open", "github", { github: { project: "example/5" } })).every(([, status]) => status === null)).toBe(true);
	});
});

describe("the mock engine's people and assigning (issue 633)", () => {
	test("lists each tracker's sample people, the signed-in one marked", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		const answer = await engine.listIssuePeople({ repository, tracker: "github" });
		expect(answer).toMatchObject({ ok: true, outcome: "found", truncated: false });
		expect(answer.ok && answer.outcome === "found" ? answer.people.filter(person => person.me).map(person => person.id) : []).toEqual(["octo-sam"]);
		expect(engine.issuePeopleReads()).toEqual([{ repository, tracker: "github" }]);
	});

	test("an assignment shows on the next list read and in the details, and Unassigned clears it", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		const assignee = async () => {
			const list = await engine.listIssues({ repository, list: "open", tracker: "github" });
			return list.ok && list.outcome === "found" ? list.issues.find(issue => issue.key === "42") : undefined;
		};
		expect(await assignee()).toMatchObject({ assignee: null, assignedToMe: false });
		expect(await engine.updateIssue(repository, "42", { tracker: "github", assignee: "jo-park" })).toMatchObject({ outcome: "updated", assignee: { outcome: "set", id: "jo-park" } });
		expect(await assignee()).toMatchObject({ assignee: "jo-park", assignedToMe: false });
		expect(await engine.readIssueDetails({ repository, tracker: "github", key: "42" })).toMatchObject({ ok: true, details: { assignee: "jo-park" } });
		expect(await engine.updateIssue(repository, "42", { tracker: "github", assignee: "me" })).toMatchObject({ assignee: { outcome: "set", id: "octo-sam" } });
		expect(await assignee()).toMatchObject({ assignee: "octo-sam", assignedToMe: true });
		expect(await engine.updateIssue(repository, "42", { tracker: "github", assignee: "none" })).toMatchObject({ assignee: { outcome: "set", id: null } });
		expect(await assignee()).toMatchObject({ assignee: null, assignedToMe: false });
	});

	test("someone the tracker would not take changes nothing", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		expect(await engine.updateIssue(repository, "42", { tracker: "github", assignee: "stranger" })).toMatchObject({ outcome: "failed", reason: "failed", detail: { assignee: { outcome: "unknown-person" } } });
		const list = await engine.listIssues({ repository, list: "open", tracker: "github" });
		expect(list.ok && list.outcome === "found" ? list.issues.find(issue => issue.key === "42")?.assignee : "missing").toBeNull();
	});

	test("an older Timber has neither people nor --assignee", async () => {
		const engine = createMockEngine();
		const repository = (await engine.listRepositories())[0]!.path;
		engine.setPeopleOption(false);
		expect(await engine.listIssuePeople({ repository, tracker: "jira" })).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE });
		expect(await engine.updateIssue(repository, "TIM-91", { tracker: "jira", assignee: "me" })).toEqual({ outcome: "failed", reason: "unsupported", message: UNSUPPORTED_ASSIGNEE_MESSAGE, detail: null });
	});
});

describe("the mock's milestones (issue 636)", () => {
	const repository = "/work/timber";
	const keysOf = (result: Awaited<ReturnType<ReturnType<typeof createMockEngine>["listIssues"]>>) => result.ok && result.outcome === "found" ? result.issues.map(found => found.key) : result;

	test("lists each tracker's open milestones with their open issues counted, and Linear's only with a team", async () => {
		const engine = createMockEngine();
		expect(await engine.listMilestones({ repository, tracker: "github" })).toEqual({
			ok: true, outcome: "found", truncated: false,
			milestones: [{ id: "3", name: "v0.3", dueOn: "2026-12-18", openIssues: 3 }, { id: "4", name: "v0.4", dueOn: null, openIssues: 1 }],
		});
		expect(await engine.listMilestones({ repository, tracker: "linear" })).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(engine.milestoneReads()).toEqual(["github", "linear"]);
	});

	test("narrows a list to a milestone or to none, found even when empty, and an unknown ID is not found", async () => {
		const engine = createMockEngine();
		expect(keysOf(await engine.listIssues({ repository, list: "open", tracker: "github", milestone: "3" }))).toEqual(["41", "42", "44"]);
		expect(keysOf(await engine.listIssues({ repository, list: "open", tracker: "github", milestone: "none" }))).toEqual(["45"]);
		expect(keysOf(await engine.listIssues({ repository, list: "sprint", tracker: "github", milestone: "4" }))).toEqual([]);
		expect(await engine.listIssues({ repository, list: "open", tracker: "github", milestone: "99" })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
		expect(engine.issueListReads().at(-1)).toEqual({ repository, list: "open", tracker: "github", milestone: "99" });
	});

	test("a Timber without milestones cannot list them, refuses --milestone, and lists no issue's milestone", async () => {
		const engine = createMockEngine();
		engine.setMilestoneOption(false);
		engine.setAssignedOption(false);
		expect(await engine.listMilestones({ repository, tracker: "github" })).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE });
		expect(await engine.listIssues({ repository, list: "open", tracker: "github", milestone: "3" })).toMatchObject({ ok: false, unsupported: false });
		const plain = await engine.listIssues({ repository, list: "open", tracker: "github" });
		expect(plain.ok && plain.outcome === "found" && plain.issues.every(found => found.milestone === null)).toBe(true);
	});
});

describe("the mock engine's New issue", () => {
	const listKeys = async (engine: ReturnType<typeof createMockEngine>, list: "open" | "assigned" | "sprint", tracker: "github" | "jira") => {
		const answer = await engine.listIssues({ repository: "/work/timber", tracker, list });
		return answer.ok && answer.outcome === "found" ? answer.issues.map(found => found.key) : answer;
	};

	test("makes the issue in the tracker asked, with its parts, and the next read lists it", async () => {
		const engine = createMockEngine();
		const made = await engine.createIssue("/work/timber", { tracker: "jira", title: "Proxy login loops", body: "", labels: ["proxy"], assignee: "me", sprint: "current" });
		expect(made).toEqual({ outcome: "created", key: "TIM-101", url: "https://example.atlassian.net/browse/TIM-101", title: "Proxy login loops", bodyCut: false, labels: ["proxy"], notSet: [], problem: null });
		expect(await listKeys(engine, "open", "jira")).toContain("TIM-101");
		expect(await listKeys(engine, "assigned", "jira")).toContain("TIM-101");
		expect(await listKeys(engine, "sprint", "jira")).toContain("TIM-101");
		const open = await engine.listIssues({ repository: "/work/timber", tracker: "jira", list: "open" });
		const listed = open.ok && open.outcome === "found" ? open.issues.find(found => found.key === "TIM-101") : undefined;
		expect(listed).toMatchObject({ title: "Proxy login loops", assignee: "Alex Doe", assignedToMe: true, labels: ["proxy"], status: { category: "open" } });
		// Another tracker's lists do not hold it.
		expect(await listKeys(engine, "open", "github")).not.toContain("TIM-101");
	});

	test("an issue made out of the sprint and not assigned to me shows only among the open issues", async () => {
		const engine = createMockEngine();
		await engine.createIssue("/work/timber", { tracker: "github", title: "Fold long logs", body: "" });
		expect(await listKeys(engine, "open", "github")).toContain("101");
		expect(await listKeys(engine, "assigned", "github")).not.toContain("101");
	});

	test("a Timber older than 0.5.0 cannot make issues", async () => {
		const engine = createMockEngine();
		engine.setSlackSupport(false);
		expect(await engine.createIssue("/work/timber", { tracker: "github", title: "Fold long logs", body: "" })).toEqual({ outcome: "unsupported" });
	});
});

import { describe, expect, test } from "bun:test";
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

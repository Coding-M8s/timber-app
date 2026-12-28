import { describe, expect, test } from "bun:test";
import type { IssueCreateResult } from "../src/shared/issue-create";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { describeNewIssue, describeNewIssueFailure, newIssueChoices, newIssueFields, newIssueRequest, labelBoxes, withTypedLabel } from "../src/mainview/new-issue-format";

const seen = (labels: string[], priority: string | null): SuggestedIssue => ({
	tracker: "github", key: "1", url: "https://github.com/acme/widgets/issues/1", title: "One", status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels, projectStatus: null, milestone: null, generatedBranch: null, priority,
});
const people = { ok: true as const, outcome: "found" as const, truncated: false, people: [{ id: "jo", name: "jo", me: false }, { id: "octo", name: "octo", me: true }] };
const milestones = { ok: true as const, outcome: "found" as const, truncated: false, milestones: [{ id: "3", name: "v1.0", dueOn: null, openIssues: 2 }] };
const created = (change: Partial<Extract<IssueCreateResult, { outcome: "created" }>> = {}): Extract<IssueCreateResult, { outcome: "created" }> => ({
	outcome: "created", key: "42", url: "https://github.com/acme/widgets/issues/42", title: "Build is broken", bodyCut: false, labels: [], notSet: [], problem: null, ...change,
});

describe("New issue's fields and request", () => {
	test("start empty, with the board's toggles giving the sprint and the assignee, so the issue shows on the board shown", () => {
		expect(newIssueFields({ assignedToMe: false, inSprint: false })).toEqual({ title: "", body: "", assignee: "", labels: [], priority: "", sprint: false, milestone: "" });
		expect(newIssueFields({ assignedToMe: true, inSprint: true })).toMatchObject({ assignee: "me", sprint: true });
	});

	test("a part left empty is not asked for", () => {
		expect(newIssueRequest("github", newIssueFields({ assignedToMe: false, inSprint: false }))).toEqual({ tracker: "github", title: "", body: "" });
	});

	test("each part chosen goes in the request, the title trimmed and the body as typed", () => {
		const fields = { title: "  Build is broken ", body: "Steps\n", assignee: "octo", labels: ["bug", "ui"], priority: "High", sprint: true, milestone: "3" };
		expect(newIssueRequest("jira", fields)).toEqual({ tracker: "jira", title: "Build is broken", body: "Steps\n", assignee: "octo", labels: ["bug", "ui"], priority: "High", sprint: "current", milestone: "3" });
	});
});

describe("New issue's choices", () => {
	const base = { tracker: "github" as const, people, milestones, seen: [seen(["bug", "ui"], "P1"), seen(["Bug"], null)], sprint: null, sprintShown: true };

	test("offer each person, the signed-in one marked, and never nobody, which a new issue has already", () => {
		// The signed-in person is `me`, so Assigned to me on the board picks them before the people are read and after.
		expect(newIssueChoices(base).assignees).toEqual([{ value: "jo", name: "jo" }, { value: "me", name: "octo (you)" }]);
		expect(newIssueChoices({ ...base, people: undefined }).assignees).toEqual([{ value: "me", name: "Me" }]);
		expect(newIssueChoices({ ...base, people: undefined }).assigneeNote).toBe("Reading the people who can be assigned.");
	});

	test("offer the labels and priorities seen on the board, and say where the others are", () => {
		const choices = newIssueChoices(base);
		expect(choices.labels).toEqual(["bug", "ui"]);
		expect(choices.labelNote).toBe("Pick a label seen on the board, or type any other.");
		expect(newIssueChoices({ ...base, tracker: "linear" }).labelNote).toBe("Pick a label seen on the board, or type any other. Linear adds only labels the team already has.");
		expect(choices.priorities).toEqual([{ value: "P1", name: "P1" }]);
		expect(newIssueChoices({ ...base, tracker: "linear" }).priorities.map(one => one.name)).toEqual(["Urgent", "High", "P1", "Medium", "Low"]);
		expect(newIssueChoices({ ...base, tracker: "linear" }).priorityNote).toBeNull();
	});

	test("offer the open milestones Timber listed", () => {
		expect(newIssueChoices(base).milestones).toEqual([{ value: "3", name: "v1.0" }]);
		expect(newIssueChoices({ ...base, milestones: undefined }).milestoneNote).toBe("Reading the open milestones.");
	});

	test("offer the sprint only where the board can set it", () => {
		expect(newIssueChoices({ ...base, sprint: { name: "Sprint 14", source: "jira-board" } })).toMatchObject({ sprint: { name: "Sprint 14" }, sprintNote: null });
		expect(newIssueChoices(base)).toMatchObject({ sprint: { name: "the current sprint" }, sprintNote: null });
		expect(newIssueChoices({ ...base, sprint: { name: "v0.3", source: "github-milestone" } })).toMatchObject({ sprint: null, sprintNote: "The sprint is a milestone here: set it with Milestone." });
		expect(newIssueChoices({ ...base, sprintShown: false })).toMatchObject({ sprint: null, sprintNote: null });
	});
});

describe("how New issue went", () => {
	const asked = { tracker: "github" as const, title: "Build is broken", body: "" };

	test("names the issue made", () => {
		expect(describeNewIssue(created(), "github", asked)).toEqual({ text: "Created #42 in GitHub.", problem: false });
		expect(describeNewIssue(created({ key: "TIM-7" }), "jira", asked)).toEqual({ text: "Created TIM-7 in Jira.", problem: false });
	});

	test("says what was not set, and that the issue was kept, so it is not made twice", () => {
		const said = describeNewIssue(created({ notSet: ["assignee", "priority"], problem: "octo cannot be assigned 42." }), "github", { ...asked, assignee: "octo", priority: "P1" });
		expect(said).toEqual({ text: "Created #42 in GitHub, but Timber did not set its assignee and priority: octo cannot be assigned 42. Set them on the board.", problem: true });
	});

	test("Timber's lead-in that the issue was created is not said twice", () => {
		const problem = "The issue was created, but not every part was set: The --assignee person cannot be assigned this issue. Nothing was changed.";
		const said = describeNewIssue(created({ notSet: ["assignee"], problem }), "github", { ...asked, assignee: "ghost", labels: ["bug"] });
		expect(said).toEqual({ text: "Created #42 in GitHub, but Timber did not set its assignee and label bug: The --assignee person cannot be assigned this issue. Nothing was changed. Set them on the board.", problem: true });
	});

	test("a label the tracker did not take counts as not set", () => {
		const said = describeNewIssue(created({ labels: ["bug"] }), "github", { ...asked, labels: ["Bug", "ui"] });
		expect(said).toEqual({ text: "Created #42 in GitHub, but Timber did not set its label ui. Set them on the board.", problem: true });
	});

	test("says when the description was cut", () => {
		expect(describeNewIssue(created({ bodyCut: true }), "github", asked)).toEqual({ text: "Created #42 in GitHub. Its description was cut to 30,000 characters.", problem: true });
	});

	test("a Timber without the command says which Timber New issue needs", () => {
		expect(describeNewIssueFailure({ outcome: "unsupported" }, "0.4.0")).toBe("New issue needs Timber 0.5.0 or later. This Timber is 0.4.0.");
		expect(describeNewIssueFailure({ outcome: "unsupported" }, null)).toBe("New issue needs Timber 0.5.0 or later.");
		expect(describeNewIssueFailure({ outcome: "failed", reason: "not-configured", message: "No Jira project." }, "0.5.0")).toBe("No Jira project.");
	});
});

describe("typing a label", () => {
	test("adds the typed name, trimmed, once, case ignored", () => {
		expect(withTypedLabel([], "  needs design ")).toEqual(["needs design"]);
		expect(withTypedLabel(["bug"], "Bug")).toEqual(["bug"]);
		expect(withTypedLabel(["bug"], "   ")).toEqual(["bug"]);
		// A board's label typed in another case ticks the board's box.
		expect(withTypedLabel([], "UI", ["bug", "ui"])).toEqual(["ui"]);
	});

	test("a typed label shows ticked beside the board's own, which keep their order", () => {
		expect(labelBoxes(["bug", "ui"], ["needs design", "UI"])).toEqual(["bug", "ui", "needs design"]);
	});
});


import { describe, expect, test } from "bun:test";
import { FIELD_PARTS_NOT_ASKED, type IssueUpdateDetail, type IssueUpdateResult, UNSUPPORTED_FIELDS_MESSAGE } from "../src/shared/bots";
import type { MilestonesResult } from "../src/shared/issue-milestones";
import {
	changeOf, choiceRuns, describeFieldButton, describeFieldChanged, describeFieldMenuCommand, describeSprint, fieldCommand, fieldUpdate, labelsMenu, milestoneFieldMenu, priorityMark, priorityMenu,
	sprintMenu, sprintNotSettable,
} from "../src/mainview/issue-fields-format";

/** Setting priority, sprint, milestone, and labels from the details panel (issue 634). */

const names = (menu: { choices: { name: string; current: boolean }[] }) => menu.choices.map(choice => choice.current ? `[${choice.name}]` : choice.name);

describe("priorityMenu", () => {
	test("Linear offers its fixed five, with no priority checked when the issue has none", () => {
		const menu = priorityMenu(null, [], "linear");
		expect(names(menu)).toEqual(["Urgent", "High", "Medium", "Low", "[No priority]"]);
		expect(menu.note).toBeNull();
		expect(names(priorityMenu("high", [], "linear"))).toEqual(["Urgent", "[High]", "Medium", "Low", "No priority"]);
	});

	test("Jira offers its default priorities with any other seen on the board, even when no issue has one yet", () => {
		const menu = priorityMenu("Medium", ["Low", null, undefined, "lowest", "Sev 2"], "jira");
		expect(names(menu)).toEqual(["Highest", "High", "[Medium]", "Low", "Lowest", "Sev 2"]);
		expect(menu.note).toBe("Jira's default priorities and those seen on the board are listed. Open the issue in Jira to set another.");
		expect(names(priorityMenu(null, [], "jira"))).toEqual(["Highest", "High", "Medium", "Low", "Lowest"]);
	});

	test("GitHub offers the priorities seen on the board and the issue's own, most pressing first, each once, and says why others are missing", () => {
		const menu = priorityMenu("P2", ["P1", null, "p2"], "github");
		expect(names(menu)).toEqual(["P1", "[P2]"]);
		expect(menu.note).toBe("Only the priorities seen on the board are listed. Open the issue in GitHub to set another.");
		expect(names(priorityMenu(null, ["P1", "P0"], "github"))).toEqual(["P0", "P1"]);
		expect(priorityMenu(null, [], "github").choices).toEqual([]);
	});
});

describe("priorityMark", () => {
	test("the bars and color follow how pressing the name is; an unknown name is drawn as medium, and none has no mark", () => {
		expect(priorityMark("Highest")).toEqual({ name: "Highest", level: "urgent", bars: 3 });
		expect(priorityMark("High")).toEqual({ name: "High", level: "high", bars: 3 });
		expect(priorityMark("P2")).toEqual({ name: "P2", level: "medium", bars: 2 });
		expect(priorityMark("Lowest")).toEqual({ name: "Lowest", level: "low", bars: 1 });
		expect(priorityMark("Sev 2")).toEqual({ name: "Sev 2", level: "medium", bars: 2 });
		expect(priorityMark("No priority")).toBeNull();
		expect(priorityMark(null)).toBeNull();
		expect(priorityMark(undefined)).toBeNull();
	});
});

describe("sprint", () => {
	const sprint = { name: "TIM Sprint 14", source: "jira-board" as const };

	test("the menu offers the current sprint, named, and no sprint; each is checked only when the board knows where the issue is", () => {
		expect(names(sprintMenu({ sprint, inSprint: true }, "jira"))).toEqual(["[TIM Sprint 14]", "Backlog"]);
		expect(names(sprintMenu({ sprint, inSprint: false }, "jira"))).toEqual(["TIM Sprint 14", "[Backlog]"]);
		expect(names(sprintMenu({ sprint: null, inSprint: null }, "linear"))).toEqual(["Current sprint", "No cycle"]);
		expect(names(sprintMenu({ sprint: null, inSprint: null }, "github"))).toEqual(["Current sprint", "No iteration"]);
	});

	test("the chip names the sprint the issue is in, or no sprint, and nothing when unknown", () => {
		expect(describeSprint({ sprint, inSprint: true }, "jira")).toBe("TIM Sprint 14");
		expect(describeSprint({ sprint, inSprint: false }, "jira")).toBe("Backlog");
		expect(describeSprint({ sprint: { name: null, source: "jira-jql" }, inSprint: true }, "jira")).toBe("Current sprint");
		expect(describeSprint({ sprint, inSprint: null }, "jira")).toBeNull();
	});

	test("a sprint read from a GitHub milestone or a saved Jira query cannot be set here, and says why", () => {
		expect(sprintNotSettable({ name: "v0.3", source: "github-milestone" })).toBe("The sprint is a milestone here: set it with Milestone.");
		expect(sprintNotSettable({ name: null, source: "jira-jql" })).toContain("Set [jira].board");
		expect(sprintNotSettable(sprint)).toBeNull();
		expect(sprintNotSettable(null)).toBeNull();
	});
});

describe("milestoneFieldMenu", () => {
	const found: MilestonesResult = { ok: true, outcome: "found", truncated: false, milestones: [{ id: "3", name: "v0.3", dueOn: null, openIssues: 2 }, { id: "4", name: "v0.4", dueOn: null, openIssues: 0 }] };

	test("the open milestones, the issue's own when it is closed, then No milestone, the issue's checked", () => {
		expect(names(milestoneFieldMenu(found, { id: "4", name: "v0.4" }, "github"))).toEqual(["v0.3", "[v0.4]", "No milestone"]);
		expect(names(milestoneFieldMenu(found, { id: "1", name: "v0.1" }, "github"))).toEqual(["v0.3", "v0.4", "[v0.1]", "No milestone"]);
		expect(names(milestoneFieldMenu(found, "none", "github"))).toEqual(["v0.3", "v0.4", "[No milestone]"]);
		expect(milestoneFieldMenu(found, "none", "github").choices.at(-1)!.value).toBe("none");
		expect(milestoneFieldMenu(found, "none", "github").note).toBeNull();
	});

	test("on Jira a milestone is a fix version, and setting one replaces the others", () => {
		expect(milestoneFieldMenu(found, "none", "jira").note).toBe("A milestone is a fix version: setting one replaces the issue's other fix versions.");
	});

	test("says why the open milestones are not all there: reading, an older Timber, a failed read, or more than Timber lists", () => {
		expect(milestoneFieldMenu(undefined, "none", "linear").note).toBe("Reading the open milestones.");
		expect(milestoneFieldMenu({ ok: false, unsupported: true, message: "This Timber cannot list milestones." }, "none", "github").note).toBe("This Timber cannot list milestones.");
		expect(milestoneFieldMenu({ ok: true, outcome: "failed", reason: "offline", diagnostic: "GitHub could not be reached." }, "none", "github").note).toBe("Timber could not list the milestones in GitHub: GitHub could not be reached.");
		expect(milestoneFieldMenu({ ...found, truncated: true }, "none", "github").note).toBe("GitHub has more open milestones than Timber lists.");
	});
});

describe("labelsMenu", () => {
	test("every label seen and the issue's own, by name, each once, the issue's checked, and several can be on", () => {
		const menu = labelsMenu(["ui", "Bug"], ["settings", "bug", "board"], "linear");
		expect(names(menu)).toEqual(["board", "[Bug]", "settings", "[ui]"]);
		expect(menu.multiple).toBe(true);
		expect(menu.note).toBe("Only the labels seen on the board are listed. Open the issue in Linear to add another.");
	});
});

describe("changes and their commands", () => {
	test("each entry's change, and the option it runs, shown before it runs", () => {
		const priority = priorityMenu(null, [], "jira");
		expect(fieldCommand("jira", "TIM-90", changeOf(priority, priority.choices[1]!))).toBe("timber __app-issue-update --tracker=jira --priority=High -- TIM-90");
		const sprint = sprintMenu({ sprint: null, inSprint: null }, "jira");
		expect(fieldUpdate("jira", changeOf(sprint, sprint.choices[1]!))).toEqual({ tracker: "jira", sprint: "none" });
		expect(fieldUpdate("jira", changeOf(sprint, sprint.choices[0]!))).toEqual({ tracker: "jira", sprint: "current" });
		expect(fieldUpdate("github", { field: "milestone", value: "none", name: "No milestone" })).toEqual({ tracker: "github", milestone: "none" });
		const labels = labelsMenu(["ui"], ["bug"], "github");
		expect(fieldUpdate("github", changeOf(labels, labels.choices[0]!))).toEqual({ tracker: "github", addLabels: ["bug"] });
		expect(fieldUpdate("github", changeOf(labels, labels.choices[1]!))).toEqual({ tracker: "github", removeLabels: ["ui"] });
	});

	test("the foot of the menu shows the command of the entry shown; what the issue has now runs nothing, except a label, which comes off", () => {
		const priority = priorityMenu("Low", [], "jira");
		expect(describeFieldMenuCommand("jira", "TIM-90", priority, priority.choices[1])).toBe("Runs timber __app-issue-update --tracker=jira --priority=High -- TIM-90");
		expect(describeFieldMenuCommand("jira", "TIM-90", priority, priority.choices[3])).toBe("Low is set now. Choosing it runs nothing.");
		expect(describeFieldMenuCommand("jira", "TIM-90", priority, undefined)).toBe("");
		expect(choiceRuns(priority, priority.choices[3]!)).toBe(false);
		const labels = labelsMenu(["ui"], [], "github");
		expect(describeFieldMenuCommand("github", "41", labels, labels.choices[0])).toBe("Runs timber __app-issue-update --tracker=github --remove-label=ui -- 41");
		expect(choiceRuns(labels, labels.choices[0]!)).toBe(true);
	});

	test("the chip's words for screen readers and its tooltip", () => {
		expect(describeFieldButton("milestone", "v0.3", false)).toEqual({ label: "Milestone: v0.3. Change it", title: "Change the milestone" });
		expect(describeFieldButton("priority", "High", true)).toEqual({ label: "Priority: High. Setting", title: "Setting the priority" });
	});
});

describe("describeFieldChanged", () => {
	const detail = (parts: Partial<IssueUpdateDetail>): IssueUpdateDetail => ({
		key: "TIM-90", tracker: "jira", status: { outcome: "not-asked", name: null }, labels: { added: [], removed: [] }, comment: "not-asked", fields: [], assignee: { outcome: "not-asked", id: null }, ...FIELD_PARTS_NOT_ASKED, ...parts,
	});
	const updated = (parts: Partial<IssueUpdateDetail>): IssueUpdateResult => ({ outcome: "updated", ...detail(parts) });
	const failed = (parts: Partial<IssueUpdateDetail>): IssueUpdateResult => ({ outcome: "failed", reason: "failed", message: "timber __app-issue-update failed: no.", detail: detail(parts) });

	test("says what was set, in the tracker", () => {
		expect(describeFieldChanged(updated({ priority: { outcome: "set", name: "High" } }), "jira", "TIM-90", { field: "priority", value: "High", name: "High" })).toEqual({ text: "Set TIM-90 to High priority in Jira.", problem: false });
		expect(describeFieldChanged(updated({ sprint: { outcome: "set", name: "TIM Sprint 14" } }), "jira", "TIM-90", { field: "sprint", value: "current", name: "TIM Sprint 14" }).text).toBe("Put TIM-90 in TIM Sprint 14 in Jira.");
		expect(describeFieldChanged(updated({ sprint: { outcome: "set", name: null } }), "jira", "TIM-90", { field: "sprint", value: "none", name: "Backlog" }).text).toBe("Took TIM-90 out of the sprint in Jira.");
		expect(describeFieldChanged(updated({ milestone: { outcome: "set", id: null, name: null } }), "jira", "TIM-90", { field: "milestone", value: "none", name: "No milestone" }).text).toBe("Removed the milestone of TIM-90 in Jira.");
		expect(describeFieldChanged(updated({ milestone: { outcome: "set", id: "10042", name: "1.2" } }), "jira", "TIM-90", { field: "milestone", value: "10042", name: "1.2" }).text).toBe("Set the milestone of TIM-90 to 1.2 in Jira.");
		expect(describeFieldChanged(updated({ labels: { added: ["UI"], removed: [] } }), "jira", "TIM-90", { field: "labels", value: "ui", name: "ui", add: true }).text).toBe("Added ui to TIM-90 in Jira.");
		expect(describeFieldChanged(updated({ labels: { added: [], removed: ["ui"] } }), "jira", "TIM-90", { field: "labels", value: "ui", name: "ui", add: false }).text).toBe("Took ui off TIM-90 in Jira.");
	});

	test("an update that did not set the field is a problem", () => {
		expect(describeFieldChanged(updated({}), "jira", "TIM-90", { field: "priority", value: "High", name: "High" })).toEqual({ text: "Timber did not change the priority of TIM-90.", problem: true });
	});

	test("a value the tracker does not have: nothing was changed", () => {
		expect(describeFieldChanged(failed({ priority: { outcome: "unknown-priority", name: "Blocker" } }), "jira", "TIM-90", { field: "priority", value: "Blocker", name: "Blocker" }).text).toBe("Jira has no priority Blocker for TIM-90. Nothing was changed.");
		expect(describeFieldChanged(failed({ sprint: { outcome: "no-sprint", name: null } }), "jira", "TIM-90", { field: "sprint", value: "current", name: "Current sprint" }).text).toBe("Jira has no single current sprint to put TIM-90 in. Nothing was changed.");
		expect(describeFieldChanged(failed({ milestone: { outcome: "unknown-milestone", id: "9", name: null } }), "github", "41", { field: "milestone", value: "9", name: "v0.9" }).text).toBe("#41 cannot take the milestone v0.9 in GitHub. Nothing was changed.");
	});

	test("Timber's own words otherwise, and when it is not known whether the change was made, that the board reads it again", () => {
		expect(describeFieldChanged(failed({}), "jira", "TIM-90", { field: "priority", value: "High", name: "High" }).text).toBe("timber __app-issue-update failed: no.");
		const offline: IssueUpdateResult = { outcome: "failed", reason: "offline", message: "Jira could not be reached.", detail: null };
		expect(describeFieldChanged(offline, "jira", "TIM-90", { field: "priority", value: "High", name: "High" }).text).toBe("Jira could not be reached. It may have been changed: the board reads it again.");
		const older: IssueUpdateResult = { outcome: "failed", reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE, detail: null };
		expect(describeFieldChanged(older, "jira", "TIM-90", { field: "sprint", value: "current", name: "Sprint" })).toEqual({ text: UNSUPPORTED_FIELDS_MESSAGE, problem: true });
	});
});

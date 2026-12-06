import { describe, expect, test } from "bun:test";
import { FIELD_PARTS_NOT_ASKED, type IssueUpdateDetail, type IssueUpdateResult } from "../src/shared/bots";
import { type IssuePeopleResult, UNSUPPORTED_PEOPLE_MESSAGE } from "../src/shared/issue-people";
import { assignCommand, assigneeMenu, assigneeMenuKey, describeAssignCommand, describeAssigned, describeAssigneeButton, describeChoice, describeMenuCommand } from "../src/mainview/issue-assign-format";

const found = (people: { id: string; name: string; me: boolean | null }[], truncated = false): IssuePeopleResult => ({ ok: true, outcome: "found", people, truncated });
const github = found([{ id: "jo-park", name: "jo-park", me: false }, { id: "octo-sam", name: "octo-sam", me: true }]);
const names = (menu: ReturnType<typeof assigneeMenu>) => menu.choices.map(choice => `${choice.assignee}${choice.current ? "*" : ""}`);

describe("assigneeMenu", () => {
	test("offers each person, then Unassigned, with the current assignee marked", () => {
		expect(names(assigneeMenu(github, "jo-park", "github"))).toEqual(["jo-park*", "octo-sam", "none"]);
		expect(names(assigneeMenu(github, null, "github"))).toEqual(["jo-park", "octo-sam", "none*"]);
		expect(assigneeMenu(github, "jo-park", "github").note).toBeNull();
	});

	test("Jira names are compared without case, and two people with one name mark neither", () => {
		const jira = found([{ id: "a1", name: "Jo Park", me: false }, { id: "a2", name: "jo park", me: false }, { id: "a3", name: "Sam Okafor", me: true }]);
		expect(names(assigneeMenu(jira, "Jo Park", "jira"))).toEqual(["a1", "a2", "a3", "none"]);
		expect(names(assigneeMenu(jira, "SAM OKAFOR", "jira"))).toEqual(["a1", "a2", "a3*", "none"]);
	});

	test("offers Me first when Timber could not tell who is signed in", () => {
		const unknown = found([{ id: "a1", name: "Jo Park", me: null }]);
		expect(names(assigneeMenu(unknown, null, "jira"))).toEqual(["me", "a1", "none*"]);
	});

	test("says when the list is cut off, or the assignee is not in it", () => {
		expect(assigneeMenu(found(github.ok && github.outcome === "found" ? github.people : [], true), null, "linear").note).toBe("Linear has more people than Timber lists. Open the issue in Linear to assign someone else.");
		expect(assigneeMenu(github, "someone-gone", "github").note).toBe("someone-gone is assigned now and is not among the people listed.");
	});

	test("without a list, offers Assign to me and Unassigned, and says why", () => {
		const fallback = (people: IssuePeopleResult | undefined) => assigneeMenu(people, "jo-park", "github");
		for (const people of [undefined, { ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE } as const, { ok: true, outcome: "failed", reason: "forbidden", diagnostic: "No access." } as const]) {
			expect(names(fallback(people))).toEqual(["me", "none"]);
		}
		expect(fallback(undefined).note).toBe("Reading the people who can be assigned.");
		expect(fallback({ ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE }).note).toBe(UNSUPPORTED_PEOPLE_MESSAGE);
		expect(fallback({ ok: true, outcome: "failed", reason: "forbidden", diagnostic: "No access." }).note).toBe("Timber could not list the people who can be assigned in GitHub: No access.");
		expect(fallback({ ok: false, unsupported: false, message: "Timber was not found on PATH." }).note).toBe("Timber could not list the people who can be assigned: Timber was not found on PATH.");
	});
});

describe("the command and the words", () => {
	test("each choice shows the command it runs, with its person's ID", () => {
		expect(assignCommand("jira", "ENG-4", "557058:jo")).toBe("timber __app-issue-update --tracker=jira --assignee=557058:jo -- ENG-4");
		expect(describeAssignCommand("github", "42", "none")).toBe("Runs timber __app-issue-update --tracker=github --assignee=none -- 42");
		expect(describeChoice({ assignee: "octo-sam", name: "octo-sam", current: false, me: true })).toBe("octo-sam (you)");
		expect(describeChoice({ assignee: "me", name: "Me", current: false, me: true })).toBe("Me");
	});

	const detail = (assignee: IssueUpdateDetail["assignee"]): IssueUpdateDetail => ({
		key: "42", tracker: "github", status: { outcome: "not-asked", name: null }, labels: { added: [], removed: [] }, comment: "not-asked", fields: [], assignee, ...FIELD_PARTS_NOT_ASKED,
	});
	const jo = { assignee: "jo-park", name: "jo-park", me: false };

	test("says whom it was assigned to, or that it was unassigned", () => {
		const set = (id: string | null): IssueUpdateResult => ({ outcome: "updated", ...detail({ outcome: "set", id }) });
		expect(describeAssigned(set("jo-park"), "github", "42", jo)).toEqual({ text: "Assigned #42 to jo-park in GitHub.", problem: false });
		expect(describeAssigned(set("octo-sam"), "github", "42", { assignee: "me", name: "Me", me: true })).toEqual({ text: "Assigned #42 to you in GitHub.", problem: false });
		expect(describeAssigned(set(null), "jira", "ENG-4", { assignee: "none", name: "Unassigned", me: false })).toEqual({ text: "Unassigned ENG-4 in Jira.", problem: false });
		expect(describeAssigned({ outcome: "updated", ...detail({ outcome: "not-asked", id: null }) }, "github", "42", jo)).toMatchObject({ problem: true });
	});

	test("a person the tracker would not take, an older Timber, and a run that may have written", () => {
		const refused: IssueUpdateResult = { outcome: "failed", reason: "failed", message: "x", detail: detail({ outcome: "unknown-person", id: "jo-park" }) };
		expect(describeAssigned(refused, "github", "42", jo)).toEqual({ text: "GitHub does not allow jo-park as the assignee of #42. Nothing was changed.", problem: true });
		expect(describeAssigned({ outcome: "failed", reason: "unsupported", message: "This Timber cannot assign issues.", detail: null }, "github", "42", jo).text).toBe("This Timber cannot assign issues.");
		expect(describeAssigned({ outcome: "failed", reason: "offline", message: "GitHub could not be reached.", detail: detail({ outcome: "not-attempted", id: "jo-park" }) }, "github", "42", jo).text)
			.toBe("GitHub could not be reached. It may have been assigned: the board reads it again.");
		expect(describeAssigned({ outcome: "failed", reason: "forbidden", message: "No access.", detail: detail({ outcome: "not-attempted", id: "jo-park" }) }, "github", "42", jo).text).toBe("No access.");
	});
});

describe("the menu's words", () => {
	test("the foot names the command of the entry shown, or that who has it now runs nothing", () => {
		expect(describeMenuCommand("github", "42", { assignee: "jo-park", name: "jo-park", current: false, me: false })).toBe("Runs timber __app-issue-update --tracker=github --assignee=jo-park -- 42");
		expect(describeMenuCommand("github", "42", { assignee: "jo-park", name: "jo-park", current: true, me: false })).toBe("jo-park has it now. Choosing it runs nothing.");
		expect(describeMenuCommand("github", "42", undefined)).toBe("");
	});

	test("the button says whose it is, and while assigning, says so", () => {
		expect(describeAssigneeButton("jira", "ENG-4", null, false)).toEqual({ label: "Assignee of ENG-4: Unassigned. Change it", title: "Assign ENG-4 to someone else" });
		expect(describeAssigneeButton("github", "42", "jo-park", true)).toEqual({ label: "Assignee of #42: jo-park. Assigning", title: "Assigning" });
	});
});

describe("assigneeMenuKey", () => {
	test("the arrows move and wrap, Home and End jump, Escape and Tab close, and other keys are left alone", () => {
		expect(assigneeMenuKey(4, 3, "ArrowDown")).toBe(0);
		expect(assigneeMenuKey(4, 0, "ArrowUp")).toBe(3);
		expect(assigneeMenuKey(4, 1, "ArrowDown")).toBe(2);
		expect(assigneeMenuKey(4, 2, "Home")).toBe(0);
		expect(assigneeMenuKey(4, 0, "End")).toBe(3);
		expect(assigneeMenuKey(4, 1, "Escape")).toBe("close");
		expect(assigneeMenuKey(4, 1, "Tab")).toBe("close");
		expect(assigneeMenuKey(4, 1, "Enter")).toBeNull();
		expect(assigneeMenuKey(4, 1, "a")).toBeNull();
	});
});

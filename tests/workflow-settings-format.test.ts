import { describe, expect, test } from "bun:test";
import {
	WORKFLOWS_NEED_NEWER_TIMBER, askedWorkflowForm, describeWorkflow, rebasedWorkflows, undrawnWorkflowMessages, isEditableWorkflow, machineWorkflows, newWorkflowFields, settledWorkflows, valuesWithWorkflows, withHidden,
	withWorkflow, withoutWorkflow, workflowFieldsOf, workflowMessages, workflowNameNote, workflowNameProblem, workflowRows, workflowTableOf,
} from "../src/mainview/workflow-settings-format";
import type { TimberValues } from "../src/shared/timber-config";

/** A repository's file as Timber reads it: two workflows of its own, one hiding the machine's, and keys the form does not draw. */
const OWN = {
	review: {
		description: "Review a pull request",
		post_create: ["gh pr checkout"],
		agent: { command: "claude", args: ["--permission-mode", "plan"], wait_for_setup: true },
		editor: { command: "code", args: [], integration: "vscode" },
	},
	triage: { post_create: [], agent: false },
	shared: false,
};
const MACHINE: TimberValues = { workflows: { shared: { description: "From the machine", post_create: ["make"] }, ship: { post_create: [] }, gone: false } };

describe("the rows of the Workflows group", () => {
	test("a repository lists its own in Timber's order, then the machine's it does not set; one it hides is marked", () => {
		const inherited = machineWorkflows(MACHINE, {}, OWN);
		expect(Object.keys(inherited)).toEqual(["shared", "ship"]);
		const { rows, allHidden } = workflowRows("repository", OWN, inherited);
		expect(allHidden).toBe(false);
		expect(rows.map(row => [row.kind, row.name])).toEqual([["own", "review"], ["own", "triage"], ["hidden", "shared"], ["inherited", "ship"]]);
		expect(rows[0]).toMatchObject({ editable: true, description: "Review a pull request", details: ["1 setup command", "Editor: code", "Agent: claude --permission-mode plan"] });
		expect(rows[1]).toMatchObject({ details: ["No setup commands", "Agent: off"] });
	});

	test("the machine lists only its own, and a name switched off there is Off", () => {
		const { rows } = workflowRows("machine", MACHINE.workflows as Record<string, unknown>, {});
		expect(rows.map(row => [row.kind, row.name])).toEqual([["own", "shared"], ["own", "ship"], ["off", "gone"]]);
	});

	test("without the machine read, the inherited ones are those that apply and are not set here", () => {
		const effective = { workflows: { review: { post_create: [] }, ship: { post_create: [] } } };
		expect(Object.keys(machineWorkflows(null, effective, { review: { post_create: [] } }))).toEqual(["ship"]);
	});

	test("a repository whose workflows = false hides them all and lists none", () => {
		expect(workflowRows("repository", false, machineWorkflows(MACHINE, {}, false))).toEqual({ rows: [], allHidden: true });
	});

	test("a workflow in a shape this app does not know is listed but not editable", () => {
		const odd = { post_create: "make", agent: { command: "claude", args: [] } };
		expect(isEditableWorkflow(odd)).toBe(false);
		expect(workflowRows("machine", { odd }, {}).rows[0]).toMatchObject({ kind: "own", editable: false });
		expect(describeWorkflow("not a table")).toEqual([]);
	});
});

describe("a workflow from the form", () => {
	test("reading a workflow into the form and back changes nothing, keys it does not draw included", () => {
		for (const [name, value] of Object.entries(OWN)) {
			if (value === false) continue;
			expect<unknown>(workflowTableOf(workflowFieldsOf(name, value), value)).toEqual(value);
		}
	});

	test("a new workflow always has post_create, leaves a blank description and an inherited editor out, and never writes enabled", () => {
		const fields = { ...newWorkflowFields(), name: "ship", description: "  ", agent: { ...newWorkflowFields().agent, mode: "set" as const, command: "codex", args: ["--full-auto"], enabled: true } };
		expect(workflowTableOf(fields, undefined)).toEqual({ post_create: [], agent: { command: "codex", args: ["--full-auto"] } });
	});

	test("an editor switched off is false, and ticking Orca replaces another integration", () => {
		const fields = workflowFieldsOf("review", OWN.review);
		expect(workflowTableOf({ ...fields, editor: { ...fields.editor, mode: "off" } }, OWN.review).editor).toBe(false);
		expect(workflowTableOf({ ...fields, editor: { ...fields.editor, orca: true } }, OWN.review).editor).toEqual({ command: "code", args: [], integration: "orca" });
	});

	test("an edit keeps the workflow's place, under its new name when renamed; a new one goes last", () => {
		const renamed = withWorkflow(OWN, "review", { ...workflowFieldsOf("review", OWN.review), name: "look" });
		expect(Object.keys(renamed)).toEqual(["look", "triage", "shared"]);
		expect(renamed.look).toEqual(OWN.review);
		expect(Object.keys(withWorkflow(OWN, null, { ...newWorkflowFields(), name: "ship" }))).toEqual(["review", "triage", "shared", "ship"]);
		expect(withWorkflow(undefined, null, { ...newWorkflowFields(), name: "ship" })).toEqual({ ship: { post_create: [] } });
	});

	test("remove, hide, and show again change only that name", () => {
		expect(withoutWorkflow(OWN, "triage")).toEqual({ review: OWN.review, shared: false });
		expect(withHidden(OWN, "ship")).toEqual({ ...OWN, ship: false });
		expect(withoutWorkflow(OWN, "shared")).toEqual({ review: OWN.review, triage: OWN.triage });
		expect(withHidden(undefined, "ship")).toEqual({ ship: false });
	});

	test("emptied where the file had none, the draft goes back to absent; emptied where it had some, it stays an empty table", () => {
		expect(settledWorkflows({}, undefined)).toBeUndefined();
		expect(settledWorkflows({}, { ship: { post_create: [] } })).toEqual({});
		expect(settledWorkflows(false, undefined)).toBe(false);
	});

	test("saving replaces only workflows: every other key stays as read", () => {
		const values: TimberValues = { base_branch: "main", arena: { agents: {} }, future_key: 1, workflows: OWN };
		expect(valuesWithWorkflows({ ship: { post_create: [] } }, values)).toEqual({ base_branch: "main", arena: { agents: {} }, future_key: 1, workflows: { ship: { post_create: [] } } });
		expect(valuesWithWorkflows(undefined, values)).toEqual({ base_branch: "main", arena: { agents: {} }, future_key: 1 });
		expect(values.workflows).toBe(OWN);
	});
});

describe("a workflow's name, checked as it is typed", () => {
	test("a name Timber would refuse is blocked, with why", () => {
		expect(workflowNameProblem("", null, OWN)).toBe("A workflow needs a name.");
		for (const bad of ["Review", "1st", "-x", "has space", "__proto__", "é"]) expect(workflowNameProblem(bad, null, OWN)).toContain("Start with a lowercase letter");
		for (const good of ["ship", "a", "fix-2_b"]) expect(workflowNameProblem(good, null, OWN)).toBeNull();
	});

	test("another workflow's name here is blocked; keeping its own name is not", () => {
		expect(workflowNameProblem("triage", "review", OWN)).toBe("There is already a workflow named triage here.");
		expect(workflowNameProblem("shared", null, OWN)).toBe("There is already a workflow named shared here.");
		expect(workflowNameProblem("review", "review", OWN)).toBeNull();
	});

	test("in a repository, a machine workflow's name is allowed and said to take its place", () => {
		const inherited = machineWorkflows(MACHINE, {}, OWN);
		expect(workflowNameNote("ship", null, "repository", inherited)).toBe("Takes the place of the machine's ship workflow in this repository.");
		expect(workflowNameNote("ship", null, "machine", inherited)).toBeNull();
	});
});

describe("Timber's messages for the Workflows group", () => {
	test("each workflow's messages mark it; the rest show for the group, and a Timber that cannot save workflows is said in plain words", () => {
		const messages = ["workflows.review.agent.command is invalid", "workflows.review-two.post_create.0 is invalid", "workflows.<name> is invalid", "workflows cannot be changed here"];
		const { of, rest } = workflowMessages(messages, ["review", "review-two"]);
		expect(of("review")).toEqual(["workflows.review.agent.command is invalid"]);
		expect(of("review-two")).toEqual(["workflows.review-two.post_create.0 is invalid"]);
		expect(rest).toEqual(["workflows.<name> is invalid", WORKFLOWS_NEED_NEWER_TIMBER]);
	});
});

describe("edits kept across a newer read", () => {
	const base = { review: { post_create: ["a"] }, triage: { post_create: [] } };

	test("a workflow added outside the app stays, and the person's add, change, and removal are put back by name", () => {
		const draft = { review: { post_create: ["b"] }, ship: { post_create: [] } };
		const now = { review: { post_create: ["a"] }, triage: { post_create: [] }, outside: { post_create: ["x"] } };
		expect(rebasedWorkflows(base, draft, now)).toEqual({ review: { post_create: ["b"] }, outside: { post_create: ["x"] }, ship: { post_create: [] } });
	});

	test("a workflow changed outside the app and not here stays as it is now", () => {
		const draft = { ...base, ship: { post_create: [] } };
		const now = { review: { post_create: ["changed outside"] }, triage: { post_create: [] } };
		expect(rebasedWorkflows(base, draft, now)).toEqual({ ...now, ship: { post_create: [] } });
	});

	test("with the same read, or a draft that is not a table, the draft is kept as it is", () => {
		const draft = { ship: { post_create: [] } };
		expect(rebasedWorkflows(base, draft, structuredClone(base))).toBe(draft);
		expect(rebasedWorkflows(base, false, { other: { post_create: [] } })).toBe(false);
	});
});

describe("names that are also an object's own keys", () => {
	test("constructor and toString are names like any other", () => {
		expect(workflowNameProblem("constructor", null, undefined)).toBeNull();
		expect(workflowNameProblem("tostring", null, {})).toBeNull();
		expect(workflowNameNote("constructor", null, "repository", {})).toBeNull();
		expect(Object.keys(withWorkflow({}, "constructor", { ...newWorkflowFields(), name: "constructor" }))).toEqual(["constructor"]);
	});

	test("in a repository, a name set to false is hidden even when the machine read is missing", () => {
		expect(workflowRows("repository", { gone: false }, {}).rows).toEqual([{ kind: "hidden", name: "gone" }]);
	});
});

describe("a workflow's messages no field shows", () => {
	test("are shown at the top of its form, and those at its fields are not", () => {
		const messages = ["workflows.x.editor is invalid", "workflows.x.agent.command is invalid", "workflows.x.post_create.0 is invalid", "workflows.x is invalid"];
		expect(undrawnWorkflowMessages(messages, "x")).toEqual(["workflows.x.editor is invalid"]);
	});
});

describe("the form Settings opens at, as from the Workflows view (issue 831)", () => {
	test("a new workflow's form, empty", () => {
		expect(askedWorkflowForm(OWN, { kind: "new" })).toEqual({ original: null, fields: newWorkflowFields() });
	});

	test("the form of one of the scope's own workflows, as read", () => {
		expect(askedWorkflowForm(OWN, { kind: "edit", name: "review" })).toEqual({ original: "review", fields: workflowFieldsOf("review", OWN.review) });
	});

	test("none for a workflow the scope does not set, or hides, or cannot edit here", () => {
		expect(askedWorkflowForm(OWN, { kind: "edit", name: "ship" })).toBeNull();
		expect(askedWorkflowForm(OWN, { kind: "edit", name: "shared" })).toBeNull();
		expect(askedWorkflowForm(false, { kind: "edit", name: "review" })).toBeNull();
		expect(askedWorkflowForm(undefined, { kind: "edit", name: "review" })).toBeNull();
	});

	test("none, not even a new one, while `workflows = false` hides them all, as Settings' New workflow is off then", () => {
		expect(askedWorkflowForm(false, { kind: "new" })).toBeNull();
	});
});

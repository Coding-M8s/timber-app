import { describe, expect, test } from "bun:test";
import {
	WORKFLOWS_EMPTY, WORKFLOWS_HIDDEN, defaultAgentWords, describeWorkflowAgent, editWorkflowRequest, newWorkflowBlocked, newWorkflowMessages, newWorkflowSave, newWorktreeWithWorkflow, opensNow, workflowSettingsRequest, workflowSettingsScope, workflowsPanelModel,
} from "../src/mainview/workflows-panel-format";
import { WORKFLOWS_NEED_NEWER_TIMBER, newWorkflowFields } from "../src/mainview/workflow-settings-format";
import type { TimberSettingsSnapshot, TimberValues } from "../src/shared/timber-config";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentLocation } from "../src/shared/agent-lookup";
import type { Workflow } from "../src/shared/workflows";

/** The Workflows view's words and choices (issue 831), without a window. The view itself is in workflows-panel.test.tsx. */

const REPOSITORY = "/work/timber";
const review: Workflow = { name: "review", description: "Check out a pull request to review", agent: { kind: "command", command: "claude", args: ["--permission-mode", "plan", "--token", "secret"] } };

describe("the agent a workflow starts", () => {
	const codex = { name: "codex" } as const;

	test("a command is named by its program only, never its arguments, which can hold tokens", () => {
		expect(describeWorkflowAgent(review.agent, codex)).toBe("Starts claude");
		expect(describeWorkflowAgent({ kind: "command", command: "/usr/local/bin/claude", args: [] }, null)).toBe("Starts claude");
	});

	test("a workflow that turns the agent off says so", () => {
		expect(describeWorkflowAgent({ kind: "none" }, codex)).toBe("No agent");
	});

	test("one that sets none falls back to the repository's default agent, by name when it is known, and says why when there is none", () => {
		expect(describeWorkflowAgent({ kind: "not-set" }, codex)).toBe("Starts codex, the default agent");
		expect(describeWorkflowAgent({ kind: "not-set" }, null)).toBe("Starts the default agent");
		expect(describeWorkflowAgent({ kind: "not-set" }, { reason: "No agent is saved in Settings, Agents." })).toBe("Starts no agent. No agent is saved in Settings, Agents.");
	});
});

describe("the default agent a workflow that sets none starts", () => {
	const agents: AgentSetting[] = [{ name: "Codex", command: "codex" }, { name: "Claude", command: "claude" }];
	const found = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "found", path: `/usr/bin/${agent.command}` } });
	const missing = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "not-found" } });

	test("is the repository's pick, else the first agent found", () => {
		expect(defaultAgentWords(agents, agents.map(found), "Claude")).toEqual({ name: "Claude" });
		expect(defaultAgentWords(agents, [missing(agents[0]!), found(agents[1]!)], null)).toEqual({ name: "Claude" });
	});

	test("unnamed until the app has looked for the agents", () => {
		expect(defaultAgentWords(agents, null, null)).toBeNull();
	});

	test("none, with the reason, when none is saved, none was found, or the pick was not found", () => {
		expect(defaultAgentWords([], [], null)).toEqual({ reason: "No agent is saved in Settings, Agents." });
		expect(defaultAgentWords(agents, agents.map(missing), null)).toEqual({ reason: "None of the agents in Settings, Agents was found." });
		expect(defaultAgentWords(agents, agents.map(missing), "Claude")).toHaveProperty("reason");
	});
});

describe("whether a button may open its dialog after a read", () => {
	test("only while no dialog or quit question came up meanwhile", () => {
		expect(opensNow({ dialog: null, quitRequest: null })).toBe(true);
		expect(opensNow({ dialog: { kind: "palette" }, quitRequest: null })).toBe(false);
		expect(opensNow({ dialog: null, quitRequest: {} as never })).toBe(false);
	});
});

describe("what the view shows", () => {
	test("grey rows until the list was read", () => {
		expect(workflowsPanelModel(undefined)).toEqual({ kind: "reading" });
	});

	test("a failed read gives Timber's reason as it is", () => {
		expect(workflowsPanelModel({ ok: false, message: "Invalid TOML" })).toEqual({ kind: "failed", message: "Invalid TOML" });
	});

	test("no workflows is an empty view that says where they come from", () => {
		expect(workflowsPanelModel({ ok: true, workflows: [] })).toEqual({ kind: "empty", message: WORKFLOWS_EMPTY });
		expect(WORKFLOWS_EMPTY).toContain(".timber.toml");
	});

	test("the workflows keep Timber's order", () => {
		const triage: Workflow = { name: "triage", description: null, agent: { kind: "none" } };
		expect(workflowsPanelModel({ ok: true, workflows: [triage, review] })).toEqual({ kind: "listed", workflows: [triage, review] });
	});
});

describe("where a row's buttons go", () => {
	test("New worktree opens the dialog with the workflow picked", () => {
		expect(newWorktreeWithWorkflow(REPOSITORY, "review")).toEqual({ kind: "new-worktree", repository: REPOSITORY, workflow: "review" });
	});

	test("Open Settings, where hidden workflows show again, opens the repository's Workflows group", () => {
		expect(workflowSettingsRequest(REPOSITORY)).toEqual({ kind: "settings", section: "repository", repository: REPOSITORY, group: "workflows" });
	});

	test("Edit opens the workflow's form where it is set", () => {
		expect(editWorkflowRequest(REPOSITORY, "review", "repository")).toEqual({ kind: "settings", section: "repository", repository: REPOSITORY, group: "workflows", workflow: "review" });
		expect(editWorkflowRequest(REPOSITORY, "review", "machine")).toEqual({ kind: "settings", section: "machine", group: "workflows", workflow: "review" });
	});

	test("a workflow the repository sets is edited there, and one it takes from the machine on the machine", () => {
		const read = (workflows: unknown) => ({ outcome: "read" as const, values: { workflows } });
		expect(workflowSettingsScope(read({ review: { description: "Own" } }), "review")).toBe("repository");
		expect(workflowSettingsScope(read({ other: {} }), "review")).toBe("machine");
		expect(workflowSettingsScope(read(undefined), "review")).toBe("machine");
		// Hidden here with `review = false` it is not listed at all, but should it be, the repository's file is where it is decided.
		expect(workflowSettingsScope(read({ review: false }), "review")).toBe("repository");
	});

	test("when the repository's settings cannot be read, its section opens, which says why", () => {
		expect(workflowSettingsScope({ outcome: "failed" }, "review")).toBe("repository");
	});
});

describe("saving a new workflow from the view", () => {
	const review = { description: "Own", post_create: ["bun install"], later: "kept" };
	const settings = (values: TimberValues, tracked = false): TimberSettingsSnapshot => ({
		scope: "repository", path: `${REPOSITORY}/.timber.toml`, exists: true, tracked, revision: "r1", values,
		effective: { workflows: { review, shared: { post_create: [] } } },
		credentials: { jira: { configured: false, state: "none", environmentOverride: false }, linear: { state: "none", environmentOverride: false }, bitbucket: null },
	});
	const ship = { ...newWorkflowFields(), name: "ship", description: "Release", setup: ["bun run build"] };

	test("adds it after the repository's own, on top of everything else as read, and never writes the machine's", () => {
		const read = settings({ base_branch: "main", workflows: { review, old: false } });
		expect(newWorkflowSave(REPOSITORY, read, ship, false)).toEqual({
			scope: "repository", repository: REPOSITORY, revision: "r1", editTracked: false, saveWorkflows: true,
			values: { base_branch: "main", workflows: { review, old: false, ship: { description: "Release", post_create: ["bun run build"] } } },
		});
		expect(read.values.workflows).toEqual({ review, old: false });
	});

	test("the first one, in a repository that sets none", () => {
		expect(newWorkflowSave(REPOSITORY, settings({}), ship, false)?.values).toEqual({ workflows: { ship: { description: "Release", post_create: ["bun run build"] } } });
	});

	test("not with a name Timber refuses, or one the repository has", () => {
		for (const name of ["", "Ship it", "review"]) expect(newWorkflowSave(REPOSITORY, settings({ workflows: { review } }), { ...ship, name }, false)).toBeNull();
	});

	test("a tracked file needs the say-so, which only then is sent", () => {
		expect(newWorkflowSave(REPOSITORY, settings({}, true), ship, false)).toBeNull();
		expect(newWorkflowBlocked(settings({}, true), false)).toContain("Change the tracked file");
		expect(newWorkflowSave(REPOSITORY, settings({}, true), ship, true)?.editTracked).toBe(true);
		expect(newWorkflowSave(REPOSITORY, settings({}), ship, true)?.editTracked).toBe(false);
	});

	test("never while `workflows = false` hides them all, which a save would undo", () => {
		expect(newWorkflowSave(REPOSITORY, settings({ workflows: false }), ship, true)).toBeNull();
		expect(newWorkflowBlocked(settings({ workflows: false }), true)).toBe(WORKFLOWS_HIDDEN);
	});

	test("Timber's messages go to its fields, or are said in plain words", () => {
		const messages = ["workflows.ship.agent.command is invalid", "workflows.ship.agent is invalid", "workflows cannot be changed here"];
		expect(newWorkflowMessages(messages, "ship")).toEqual({
			fields: ["workflows.ship.agent.command is invalid", "workflows.ship.agent is invalid"],
			rest: ["workflows.ship.agent is invalid", WORKFLOWS_NEED_NEWER_TIMBER],
		});
	});
});

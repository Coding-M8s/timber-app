import { workflowPromptOf } from "../src/shared/workflows";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { WorktreeDialogFrame } from "../src/mainview/components/NewWorktreeDialog";
import { agentOptionLabel, agentPickHint, chosenAgent, followUps, plannedAgent, runAndStart, startingAgent, withEditedPrompt, workflowAgentHint } from "../src/mainview/components/worktree-modes/agent-choice";
import { createWorktreeDialogController, pickOfOption } from "../src/mainview/components/worktree-modes/dialog-controller";
import { existingBranchMode } from "../src/mainview/components/worktree-modes/existing-branch";
import { createExistingBranchForm } from "../src/mainview/components/worktree-modes/existing-branch-form";
import { newBranchMode } from "../src/mainview/components/worktree-modes/new-branch";
import { createNewBranchModel } from "../src/mainview/components/worktree-modes/new-branch-model";
import { MOCK_BUNDLED_TIMBER, type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import { selectedWorktree } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import { type AgentSetting, DEFAULT_AGENTS } from "../src/shared/agent";
import type { AgentLocation, AgentLookup } from "../src/shared/agent-lookup";
import type { NewWorktreeRequest, OpenWorktreeRequest } from "../src/shared/model";

/** The presets as looked for: found, unless `states` says otherwise. */
function locations(states: Record<string, "not-found" | "unusable"> = {}): AgentLocation[] {
	return DEFAULT_AGENTS.map(agent => {
		const state = states[agent.name];
		const lookup: AgentLookup = state === "not-found" ? { state } : state === "unusable" ? { state, message: `Found C:\\npm\\${agent.command}.cmd, a batch file.` } : { state: "found", path: `/usr/local/bin/${agent.command}` };
		return { name: agent.name, command: agent.command, lookup };
	});
}
const FOUND = locations();

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
/** Has a worktree already. */
const FEATURE_BRANCH = "feat/github-issue-lookup";
/** A local branch with no worktree yet. */
const SPARE_BRANCH = "chore/update-deps";

/**
 * The New worktree dialog on the mock engine, wired as NewWorktreeDialog.tsx
 * wires it, without a window: one submission, both modes, the shared Agent
 * pick, and every run going through `runAndStart`. `asked` holds every
 * Timber command the engine got.
 */
async function openedDialog(engine: MockEngine = createMockEngine()) {
	const asked: ({ kind: "new" } & NewWorktreeRequest | { kind: "open" } & OpenWorktreeRequest)[] = [];
	const { newWorktree, openWorktree } = engine;
	engine.newWorktree = request => (asked.push({ kind: "new", ...request }), newWorktree(request));
	engine.openWorktree = request => (asked.push({ kind: "open", ...request }), openWorktree(request));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.openDialog({ kind: "new-worktree", repository: TIMBER });
	const submission = createSubmission(toast => {
		store.showToast(toast);
		store.closeDialog();
	});
	const repository = store.getState().repositories.find(candidate => candidate.path === TIMBER)!;
	const model = createNewBranchModel(store, TIMBER);
	const form = createExistingBranchForm(store, TIMBER, submission);
	const modes = () => [
		newBranchMode(model, model.getState(), repository, submission),
		existingBranchMode(form, form.getState(), TIMBER, submission.getState().running),
	];
	// The wiring NewWorktreeDialog.tsx uses: the mode switch, the agent pick, and the submit that starts the agent.
	const controller = createWorktreeDialogController(store, TIMBER, submission);
	const submit = async () => {
		const worked = await controller.submit(modes()[controller.getState().selected]!);
		await settle();
		return worked;
	};
	const render = (multiplexers: readonly AgentSetting[] = []) => renderToStaticMarkup(
		<WorktreeDialogFrame repositoryAgent={null} multiplexers={multiplexers}
			repository={repository} modes={modes()} selected={controller.getState().selected} submission={submission.getState()}
			agents={store.getState().preferences.agents} agentLocations={store.getState().agentLocations} plan={controller.plan}
			onSelect={controller.select} onPickAgent={controller.pickAgent} onSubmit={mode => void controller.submit(mode)} onClose={() => {}}
		/>,
	);
	return {
		engine, store, model, form, asked, submit, render, modes, submission,
		controller,
		select: controller.select,
		pickAgent: controller.pickAgent,
		sessions: () => store.getState().terminals,
		/** The session whose pane shows in the selected worktree. */
		shown: () => store.getState().terminals.find(session => session.id === store.getState().shownSessions[selectedWorktree(store.getState())?.worktree.id ?? ""]),
		selected: () => selectedWorktree(store.getState())?.worktree,
	};
}

describe("the agent to start", () => {
	test("is the first saved agent found until the person picks one, and None is no agent", () => {
		expect(chosenAgent(DEFAULT_AGENTS, undefined, FOUND, null)).toEqual(DEFAULT_AGENTS[0]!);
		expect(chosenAgent(DEFAULT_AGENTS, "Codex", FOUND, null)).toEqual(DEFAULT_AGENTS[1]!);
		expect(chosenAgent(DEFAULT_AGENTS, null, FOUND, null)).toBeNull();
	});

	test("falls back to the first agent found when the picked one is no longer saved, and is none with no agents", () => {
		expect(chosenAgent(DEFAULT_AGENTS, "Removed", FOUND, null)).toEqual(DEFAULT_AGENTS[0]!);
		expect(chosenAgent(DEFAULT_AGENTS, "Removed", locations({ "Claude Code": "not-found" }), null)).toEqual(DEFAULT_AGENTS[1]!);
		expect(chosenAgent([], undefined, FOUND, null)).toBeNull();
		expect(chosenAgent([], "Codex", FOUND, null)).toBeNull();
	});

	test("never picks on its own an agent that was not found, or cannot start, and picks none when none was found", () => {
		expect(chosenAgent(DEFAULT_AGENTS, undefined, locations({ "Claude Code": "not-found" }), null)).toEqual(DEFAULT_AGENTS[1]!);
		expect(chosenAgent(DEFAULT_AGENTS, undefined, locations({ "Claude Code": "unusable" }), null)).toEqual(DEFAULT_AGENTS[1]!);
		expect(chosenAgent(DEFAULT_AGENTS, undefined, locations({ "Claude Code": "not-found", Codex: "not-found" }), null)).toBeNull();
	});

	test("picks none while an agent is not known yet: before the first look, or after its command changed", () => {
		expect(chosenAgent(DEFAULT_AGENTS, undefined, null, null)).toBeNull();
		expect(chosenAgent(DEFAULT_AGENTS, undefined, [FOUND[1]!], null)).toBeNull();
		const changed = [{ name: "Claude Code", command: "claude --old", lookup: FOUND[0]!.lookup }, FOUND[1]!];
		expect(chosenAgent(DEFAULT_AGENTS, undefined, changed, null)).toBeNull();
	});

	test("an agent that was not found can still be picked, and is marked in its option and the hint", () => {
		const missing = locations({ "Claude Code": "not-found", Codex: "unusable" });
		expect(chosenAgent(DEFAULT_AGENTS, "Claude Code", missing, null)).toEqual(DEFAULT_AGENTS[0]!);
		expect(agentOptionLabel(DEFAULT_AGENTS[0]!, missing)).toBe("Claude Code (not found)");
		expect(agentOptionLabel(DEFAULT_AGENTS[1]!, missing)).toBe("Codex (cannot start)");
		expect(agentOptionLabel(DEFAULT_AGENTS[0]!, FOUND)).toBe("Claude Code");
		// Not known yet is not marked: it may well be there.
		expect(agentOptionLabel(DEFAULT_AGENTS[0]!, null)).toBe("Claude Code");
		const pick = (agent: (typeof DEFAULT_AGENTS)[number] | null) => ({ source: "pick" as const, agent, workflow: null, unread: false });
		expect(agentPickHint(DEFAULT_AGENTS, missing, pick(DEFAULT_AGENTS[0]!), null)).toBe("Claude Code was not found on the PATH the app was started with, so it will not start. Install it, or give its full path in Settings, Agents. A change to PATH needs a restart of the app.");
		const fullPath = { name: "Tool", command: "/opt/tool/bin/tool --x" };
		expect(agentPickHint([fullPath], [{ ...fullPath, lookup: { state: "not-found" } }], pick(fullPath), null)).toBe("There is no executable file at /opt/tool/bin/tool, so Tool will not start. Change its command in Settings, Agents.");
		expect(agentPickHint(DEFAULT_AGENTS, missing, pick(DEFAULT_AGENTS[1]!), null)).toBe("Codex cannot start: Found C:\\npm\\codex.cmd, a batch file.");
		expect(agentPickHint(DEFAULT_AGENTS, locations({ "Claude Code": "not-found", Codex: "not-found" }), pick(null), null)).toBe(
			"None of the agents was found on the PATH the app was started with, so none is picked. Install one, or give its full path in Settings, Agents. A change to PATH needs a restart of the app.",
		);
		// Found but refused, as npm's .cmd files on Windows: not said to be missing.
		expect(agentPickHint(DEFAULT_AGENTS, locations({ "Claude Code": "unusable", Codex: "not-found" }), pick(null), null)).toBe("None of the agents can start, so none is picked. Settings, Agents says why for each.");
		expect(agentPickHint(DEFAULT_AGENTS, null, pick(null), null)).toBe("The app has not found out yet which agents are installed, so none is picked. Pick one to start it.");
		expect(agentPickHint(DEFAULT_AGENTS, FOUND, pick(null), null)).toBe("No agent starts. Start one later from the worktree.");
		expect(agentPickHint(DEFAULT_AGENTS, FOUND, pick(DEFAULT_AGENTS[0]!), null)).toBe("Starts in the worktree once this dialog has created it, never in one that was already there.");
	});

	test("is shown under the Timber command as its own line, after setup, worded for when it starts", () => {
		const codex = startingAgent({ source: "pick", agent: { name: "Codex", command: `codex --model "big one"` }, workflow: null, unread: false });
		const setup = { note: "Then, if Timber left setup scripts to run, runs them in a terminal in the worktree, without waiting for them:", command: "timber open --setup --no-editor --no-agent -- <worktree>" };
		expect(followUps(codex, "always", "if-skipped", null, null, false)).toEqual([setup, { note: "And starts Codex in the new worktree, without waiting for setup:", command: "codex --model 'big one'" }]);
		expect(followUps(codex, "always", "always", null, null, false)[1]?.note).toBe("And starts Codex in the new worktree, without waiting for setup:");
		// Timber's agent settings say wait_for_setup (issue 527): the agent starts once setup succeeds.
		expect(followUps(codex, "always", "always", null, null, true)[1]?.note).toBe("And starts Codex in the new worktree once setup succeeds, as wait_for_setup asks:");
		// While the settings are not read, both ways are said.
		expect(followUps(codex, "always", "always")[1]?.note).toBe("And starts Codex in the new worktree, beside setup, or once setup succeeds if Timber's agent settings say wait_for_setup:");
		expect(followUps(codex, "if-created", "never")).toEqual([{ note: "Then starts Codex in it, if this creates a worktree:", command: "codex --model 'big one'" }]);
		expect(followUps(codex, "never", "if-skipped")).toEqual([setup]);
		// An open that may find the worktree already there runs setup only in one it creates.
		expect(followUps(codex, "if-created", "if-created", null, null, false)).toEqual([
			{ note: "Then, if this creates the worktree and Timber left setup scripts to run, runs them in a terminal in it, without waiting for them:", command: "timber open --setup --no-editor --no-agent -- <worktree>" },
			{ note: "And starts Codex in it, if this creates a worktree, without waiting for setup:", command: "codex --model 'big one'" },
		]);
		expect(followUps(null, "always", "never")).toEqual([]);
		// A command that cannot be read is shown as typed. The main process refuses it when it would start.
		expect(followUps(startingAgent({ source: "pick", agent: { name: "Odd", command: `odd "open` }, workflow: null, unread: false }), "always", "never")[0]?.command).toBe(`odd "open`);
	});

	test("names the worktree's path in the setup command once it is known", () => {
		expect(followUps(null, "never", "always", "/work/timber-worktrees/it's")).toEqual([{
			note: "Then runs setup in a terminal in the worktree, without waiting for it:",
			command: "timber open --setup --no-editor --no-agent -- '/work/timber-worktrees/it'\\''s'",
		}]);
	});
});

describe("the agent a workflow sets", () => {
	const WORKFLOWS = {
		ok: true as const,
		workflows: [
			{ name: "review", description: null, agent: { kind: "command" as const, command: "claude", args: ["--permission-mode", "plan", "--note", "two words"] } },
			{ name: "triage", description: null, agent: { kind: "none" as const } },
			{ name: "explore", description: null, agent: { kind: "not-set" as const } },
		],
	};

	test("a workflow with a command decides, and the pick does not count", () => {
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null)).toEqual({
			source: "workflow", workflow: "review", prompt: "", kind: "command", command: "claude --permission-mode plan --note 'two words'",
			executable: "claude", args: ["--permission-mode", "plan", "--note", "two words"],
		});
	});

	test("a workflow that turns the agent off decides too: no agent", () => {
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "triage", null)).toEqual({ source: "workflow", workflow: "triage", prompt: "", kind: "none" });
	});

	test("no workflow, or one that sets no agent, leaves it to the pick", () => {
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, null, null)).toEqual({ source: "pick", agent: DEFAULT_AGENTS[1]!, workflow: null, unread: false });
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "explore", null)).toEqual({ source: "pick", agent: DEFAULT_AGENTS[1]!, workflow: "explore", unread: false });
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, null, WORKFLOWS, "explore", null)).toEqual({ source: "pick", agent: null, workflow: "explore", unread: false });
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", undefined, null, null)).toEqual({ source: "pick", agent: DEFAULT_AGENTS[1]!, workflow: null, unread: false });
	});

	test("a workflow the list does not have, or any while there is no list, leaves it to the pick, unread", () => {
		const unread = (workflow: string) => ({ source: "pick" as const, agent: DEFAULT_AGENTS[1]!, workflow, unread: true });
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "gone", null)).toEqual(unread("gone"));
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", undefined, "review", null)).toEqual(unread("review"));
		expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", { ok: false, message: "no" }, "review", null)).toEqual(unread("review"));
	});

	test("each plan starts the agent it says, named by the request as a saved agent or a workflow", () => {
		expect(startingAgent({ source: "pick", agent: { name: "Codex", command: `codex --model "big one"` }, workflow: null, unread: false })).toEqual({
			label: "Codex", command: "codex --model 'big one'", session: { kind: "saved", name: "Codex" },
		});
		expect(startingAgent({ source: "pick", agent: null, workflow: null, unread: false })).toBeNull();
		expect(startingAgent({ source: "workflow", workflow: "review", prompt: "", kind: "command", command: "claude --permission-mode plan", executable: "claude", args: ["--permission-mode", "plan"] })).toEqual({
			label: "the review workflow's agent", command: "claude --permission-mode plan", session: { kind: "workflow", workflow: "review" },
		});
		expect(startingAgent({ source: "workflow", workflow: "triage", prompt: "", kind: "none" })).toBeNull();
		// A pick made with a workflow names the workflow too, so the main process starts the workflow's agent if Timber reports one by then.
		expect(startingAgent({ source: "pick", agent: { name: "Codex", command: "codex" }, workflow: "explore", unread: false })).toEqual({
			label: "Codex", command: "codex", session: { kind: "workflow", workflow: "explore", agent: "Codex" },
		});
		expect(startingAgent({ source: "pick", agent: null, workflow: "gone", unread: true })).toBeNull();
		// Unread, the footer says the workflow's agent may start instead.
		expect(startingAgent({ source: "pick", agent: { name: "Codex", command: "codex" }, workflow: "review", unread: true })).toEqual({
			label: "Codex (or the review workflow's agent, if it sets one)", command: "codex", session: { kind: "workflow", workflow: "review", agent: "Codex" },
		});
	});

	describe("an agent picked in place of the workflow's (issue 769)", () => {
		const TMUX = { name: "tmux", command: "tmux new -A -s {session}" };

		test("a saved agent or a multiplexer overrides a command or None; None overrides a command only", () => {
			const decided = { kind: "command" as const, command: "claude --permission-mode plan --note 'two words'", executable: "claude", args: ["--permission-mode", "plan", "--note", "two words"] };
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null, [], "Claude Code")).toEqual({ source: "override", workflow: "review", decided, agent: DEFAULT_AGENTS[0]!, multiplexer: false, prompt: "" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null, [TMUX], "tmux")).toEqual({ source: "override", workflow: "review", decided, agent: TMUX, multiplexer: true, prompt: "" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null, [], null)).toEqual({ source: "override", workflow: "review", decided, agent: null, multiplexer: false, prompt: "" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "triage", null, [], "Codex")).toEqual({ source: "override", workflow: "triage", decided: { kind: "none" }, agent: DEFAULT_AGENTS[1]!, multiplexer: false, prompt: "" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "triage", null, [], null)).toEqual({ source: "workflow", workflow: "triage", prompt: "", kind: "none" });
		});

		test("no override, or a name no longer saved, keeps the workflow's choice; a workflow that sets none, or is unread, ignores it", () => {
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null, [], undefined)).toMatchObject({ source: "workflow", kind: "command" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null, [], "Gone")).toMatchObject({ source: "workflow", kind: "command" });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "explore", null, [], "Claude Code")).toEqual({ source: "pick", agent: DEFAULT_AGENTS[1]!, workflow: "explore", unread: false });
			expect(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", undefined, "review", null, [], "Claude Code")).toEqual({ source: "pick", agent: DEFAULT_AGENTS[1]!, workflow: "review", unread: true });
		});

		test("an override starts the picked agent, named as an override; a multiplexer starts as a saved one; None starts nothing", () => {
			const decided = { kind: "command" as const, command: "claude", executable: "claude", args: [] };
			expect(startingAgent({ source: "override", workflow: "review", decided, agent: { name: "Codex", command: "codex" }, multiplexer: false, prompt: "" })).toEqual({
				label: "Codex", command: "codex", session: { kind: "workflow", workflow: "review", agent: "Codex", override: true },
			});
			expect(startingAgent({ source: "override", workflow: "review", decided, agent: TMUX, multiplexer: true, prompt: "" })?.session).toEqual({ kind: "saved", name: "tmux" });
			expect(startingAgent({ source: "override", workflow: "review", decided, agent: null, multiplexer: false, prompt: "" })).toBeNull();
		});

		test("the prompt is read from the workflow's arguments: the last one, unless it is an option or an option's value", () => {
			expect(workflowPromptOf(["/loop-review"])).toBe("/loop-review");
			expect(workflowPromptOf(["--permission-mode", "plan", "Review the open PR"])).toBe("Review the open PR");
			expect(workflowPromptOf(["--model=opus", "Fix the bug"])).toBe("Fix the bug");
			expect(workflowPromptOf(["--permission-mode", "plan"])).toBe("");
			expect(workflowPromptOf(["--yolo"])).toBe("");
			expect(workflowPromptOf([])).toBe("");
		});

		test("an agent picked in place of a command gets its prompt, which the person can edit, and the footer shows it", () => {
			const prompting = { ...WORKFLOWS, workflows: [{ name: "review", description: null, agent: { kind: "command" as const, command: "claude", args: ["--permission-mode", "plan", "Review the open PR"] } }] };
			const plan = plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", prompting, "review", null, [], "Codex");
			expect(plan).toMatchObject({ source: "override", prompt: "Review the open PR" });
			const agent = startingAgent(plan);
			expect(agent).toMatchObject({ label: "Codex", prompt: "Review the open PR", session: { kind: "workflow", workflow: "review", agent: "Codex", override: true, prompt: "Review the open PR" } });
			expect(followUps(agent, "always", "always", null, "review", false).at(-1)).toEqual({ note: "Then sends the review workflow's prompt to Codex once it is ready, with Enter:", command: "Review the open PR" });
			const edited = startingAgent(withEditedPrompt(plan, "Look at #12 only"));
			expect(edited?.session).toMatchObject({ prompt: "Look at #12 only" });
			// Emptied, nothing is sent.
			const emptied = startingAgent(withEditedPrompt(plan, "  "));
			expect(emptied?.prompt).toBeUndefined();
			expect(emptied?.session).toEqual({ kind: "workflow", workflow: "review", agent: "Codex", override: true });
			// A multiplexer or None gets no prompt, and a workflow that is not overridden keeps its own command.
			expect(startingAgent(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", prompting, "review", null, [{ name: "tmux", command: "tmux" }], "tmux"))?.prompt).toBeUndefined();
			expect(withEditedPrompt(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", prompting, "review", null), "x")).toMatchObject({ source: "workflow" });
		});

		test("the hint says which starts, and that the workflow's setup scripts still run", () => {
			const decided = { kind: "command" as const, command: "claude", executable: "claude", args: [] };
			expect(workflowAgentHint({ source: "override", workflow: "review", decided, agent: DEFAULT_AGENTS[1]!, multiplexer: false, prompt: "" }, FOUND))
				.toBe("Starts in place of the review workflow's agent, once this dialog has created the worktree. The review workflow's setup scripts still run.");
			expect(workflowAgentHint({ source: "override", workflow: "review", decided, agent: null, multiplexer: false, prompt: "" }, FOUND))
				.toBe("No agent starts in place of the review workflow's agent. The review workflow's setup scripts still run.");
			const missing = workflowAgentHint({ source: "override", workflow: "review", decided, agent: DEFAULT_AGENTS[0]!, multiplexer: false, prompt: "" }, locations({ "Claude Code": "not-found" }));
			expect(missing).toStartWith("Claude Code was not found on the PATH");
			expect(missing).toEndWith("The review workflow's setup scripts still run.");
			expect(workflowAgentHint({ source: "workflow", workflow: "triage", prompt: "", kind: "none" }, FOUND))
				.toBe("The triage workflow turns the agent off, so none starts. Pick an agent to start one anyway. The triage workflow's setup scripts still run.");
		});
	});

	test("a multiplexer picked with a workflow starts as a saved multiplexer, never as the workflow's agent pick", () => {
		const TMUX = { name: "tmux", command: "tmux new -A -s {session}" };
		const plan = plannedAgent(DEFAULT_AGENTS, FOUND, "tmux", WORKFLOWS, "explore", null, [TMUX]);
		expect(plan).toEqual({ source: "pick", agent: TMUX, workflow: "explore", unread: false, multiplexer: true });
		expect(startingAgent(plan)?.session).toEqual({ kind: "saved", name: "tmux" });
		const unread = plannedAgent(DEFAULT_AGENTS, FOUND, "tmux", undefined, "review", null, [TMUX]);
		expect(startingAgent(unread)).toMatchObject({ label: "tmux", session: { kind: "saved", name: "tmux" } });
		if (unread.source !== "pick") throw new Error("expected a pick");
		expect(agentPickHint(DEFAULT_AGENTS, FOUND, unread, null)).not.toContain("could not be read");
	});

	test("is shown under the Timber command with the workflow's command as Timber reports it", () => {
		const agent = startingAgent(plannedAgent(DEFAULT_AGENTS, FOUND, "Codex", WORKFLOWS, "review", null));
		expect(followUps(agent, "always", "always", null, "review", false)).toEqual([
			{ note: "Then runs setup in a terminal in the worktree, without waiting for it:", command: "timber open --setup --workflow review --no-editor --no-agent -- <worktree>" },
			{ note: "And starts the review workflow's agent in the new worktree, without waiting for setup:", command: "claude --permission-mode plan --note 'two words'" },
		]);
		expect(followUps(agent, "if-created", "never")[0]?.note).toBe("Then starts the review workflow's agent in it, if this creates a worktree:");
	});

	test("the toast names what did not start, starting with a capital", async () => {
		const worktree = { id: "id", path: "/work/timber-worktrees/feat-login", branch: "feat/login" };
		const agent = startingAgent({ source: "workflow", workflow: "review", prompt: "", kind: "command", command: "claude", executable: "claude", args: [] });
		const run = async () => ({ outcome: { ok: true as const, toast: "Created worktree feat/login" }, created: worktree, setup: null });
		expect(await runAndStart({ startSessionsIn: () => false }, TIMBER, run, agent)).toEqual({
			ok: true,
			toast: "Created worktree feat/login. The review workflow's agent did not start: the worktree is not in the list yet. Refresh, then start it from the worktree.",
		});
	});
});

describe("the dialog's wiring", () => {
	test("the real dialog draws the Agent field and the agent command", async () => {
		const { store } = await openedDialog();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('<select class="field-input" name="agent"><option value="Claude Code" selected="">Claude Code</option>');
		expect(markup).toContain('<p class="dialog-note">And starts Claude Code in the new worktree, beside setup, or once setup succeeds if Timber&#x27;s agent settings say wait_for_setup:</p><pre class="dialog-command" aria-label="Command that will start next">claude</pre>');
	});

	test("reads the empty option as None and any other as the agent's name", () => {
		expect(pickOfOption("")).toBeNull();
		expect(pickOfOption("Codex")).toBe("Codex");
	});

	test("switching modes puts the failure away, and is not possible while a command runs", async () => {
		const { engine, model, controller, submit, submission } = await openedDialog();
		engine.endCommands("refused");
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(false);
		expect(submission.getState().failure).not.toBeNull();
		controller.select(1);
		expect(controller.getState().selected).toBe(1);
		expect(submission.getState().failure).toBeNull();

		let finish = () => {};
		void submission.submit(() => new Promise(resolve => {
			finish = () => resolve({ ok: false, failure: { command: null, diagnostic: "stop", output: null } });
		}));
		controller.select(0);
		expect(controller.getState().selected).toBe(1);
		finish();
	});

	test("starts the agent picked when the person submitted, even if the pick changes while the command runs", async () => {
		const { model, controller, modes, sessions } = await openedDialog();
		controller.pickAgent("Codex");
		model.edit({ name: "feat/login" });
		const running = controller.submit(modes()[0]!);
		controller.pickAgent(null);
		expect(await running).toBe(true);
		await settle();
		expect(sessions().map(session => session.name)).toEqual(["Setup", "Codex"]);
	});
});

describe("the Agent field", () => {
	test("lists the saved agents, the first one picked, then None, in both modes", async () => {
		const { render, select } = await openedDialog();
		for (const index of [0, 1]) {
			select(index);
			const markup = render();
			expect(markup).toContain('<span class="field-label">Agent</span><select class="field-input" name="agent"><option value="Claude Code" selected="">Claude Code</option><option value="Codex">Codex</option><option value="">None</option></select>');
		}
	});

	test("shows the agent command after the Timber command, which stays as it was", async () => {
		const { render, model, select } = await openedDialog();
		model.edit({ name: "feat/login" });
		const created = render();
		expect(created).toContain('<pre class="dialog-command" aria-label="Command that will run">timber new --no-setup --result-file &lt;temporary file&gt; --no-editor --no-agent -- feat/login</pre>'
			+ '<p class="dialog-note">Then, if Timber left setup scripts to run, runs them in a terminal in the worktree, without waiting for them:</p><pre class="dialog-command" aria-label="Command that will start next">timber open --setup --no-editor --no-agent -- &lt;worktree&gt;</pre>'
			+ '<p class="dialog-note">And starts Claude Code in the new worktree, beside setup, or once setup succeeds if Timber&#x27;s agent settings say wait_for_setup:</p><pre class="dialog-command" aria-label="Command that will start next">claude</pre>');
		select(1);
		expect(render()).toContain('<p class="dialog-note">And starts Claude Code in it, if this creates a worktree, beside setup, or once setup succeeds if Timber&#x27;s agent settings say wait_for_setup:</p>');
	});

	test("with None picked, shows no agent command", async () => {
		const { render, pickAgent } = await openedDialog();
		pickAgent(null);
		const markup = render();
		expect(markup).toContain('<option value="" selected="">None</option>');
		// Only setup follows.
		expect(markup.split("Command that will start next").length).toBe(2);
		expect(markup).not.toContain(">claude</pre>");
	});

	test("with no saved agents, offers only None and says where to add one", async () => {
		const { store, render } = await openedDialog();
		await store.savePreferences({ agents: [] });
		const markup = render();
		expect(markup).toContain('<select class="field-input" name="agent"><option value="" selected="">None</option></select>');
		expect(markup).toContain("No agents are set up. Add one in Settings, Agents.");
		expect(markup.split("Command that will start next").length).toBe(2);
	});
});

describe("agents that are not installed", () => {
	const missing = (executables: string[]) => {
		const engine = createMockEngine();
		engine.missingExecutables(executables);
		return engine;
	};

	test("the first agent found is picked, and the one not found is marked but can still be picked", async () => {
		const { render, pickAgent, submit, model, store, sessions, selected } = await openedDialog(missing(["claude"]));
		expect(render()).toContain('<select class="field-input" name="agent"><option value="Claude Code">Claude Code (not found)</option><option value="Codex" selected="">Codex</option><option value="">None</option></select>');
		pickAgent("Claude Code");
		const markup = render();
		expect(markup).toContain('<option value="Claude Code" selected="">Claude Code (not found)</option>');
		expect(markup).toContain("Claude Code was not found on the PATH the app was started with, so it will not start.");
		// Started anyway, it fails as before, with the same message in the pane.
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		expect(sessions().map(session => session.name)).toEqual(["Setup"]);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: selected()!.id, agent: "Claude Code", command: "claude" });
		expect(store.getState().terminalProblem?.message).toStartWith("Could not start Claude Code.");
	});

	test("with none found, None is picked and the hint says why", async () => {
		const { render } = await openedDialog(missing(["claude", "codex"]));
		const markup = render();
		expect(markup).toContain('<option value="Claude Code">Claude Code (not found)</option><option value="Codex">Codex (not found)</option><option value="" selected="">None</option>');
		expect(markup).toContain("None of the agents was found on the PATH the app was started with, so none is picked.");
		expect(markup).not.toContain(">claude</pre>");
	});

	test("the look as the dialog opens finds an agent installed since, and then holds the pick", async () => {
		const engine = missing(["claude"]);
		const { render, controller } = await openedDialog(engine);
		engine.missingExecutables([]);
		await controller.locateAgents();
		expect(render()).toContain('<option value="Claude Code" selected="">Claude Code</option>');
		// A later look changes the marks, never the pick under the person.
		engine.missingExecutables(["claude"]);
		await controller.locateAgents();
		expect(controller.getState().pick).toBe("Claude Code");
		expect(render()).toContain('<option value="Claude Code" selected="">Claude Code (not found)</option>');
	});

	test("a look that got no fresh answer holds nothing, and the one that answers decides", async () => {
		const engine = missing(["claude"]);
		const { render, controller, store } = await openedDialog(engine);
		// Installed since the app looked at start, but the dialog's look fails: nothing is held from the old answer.
		engine.missingExecutables([]);
		const real = engine.locateAgents;
		engine.locateAgents = () => Promise.reject(new Error("gone"));
		await controller.locateAgents();
		expect(controller.getState().pick).toBeUndefined();
		// Two looks at once, as a dialog opened twice: the older answer arriving last is dropped, and the newer one is held.
		let answerFirst!: () => void;
		engine.locateAgents = () => new Promise(resolve => {
			answerFirst = () => void real().then(found => resolve(found.map(location => ({ ...location, lookup: { state: "not-found" as const } }))));
		});
		const first = controller.locateAgents();
		engine.locateAgents = real;
		await controller.locateAgents();
		expect(controller.getState().pick).toBe("Claude Code");
		answerFirst();
		await first;
		expect(store.getState().agentLocations?.map(location => location.lookup.state)).toEqual(["found", "found"]);
		expect(render()).toContain('<option value="Claude Code" selected="">Claude Code</option>');
	});

	test("before the engine has answered, no agent is picked or marked", async () => {
		const engine = createMockEngine();
		engine.locateAgents = () => new Promise(() => {});
		const { render } = await openedDialog(engine);
		const markup = render();
		expect(markup).toContain('<option value="Claude Code">Claude Code</option><option value="Codex">Codex</option><option value="" selected="">None</option>');
		expect(markup).toContain("The app has not found out yet which agents are installed, so none is picked.");
	});

	test("an engine that cannot answer leaves what was known", async () => {
		const engine = createMockEngine();
		const { store, controller } = await openedDialog(engine);
		const known = store.getState().agentLocations;
		expect(known).not.toBeNull();
		engine.locateAgents = () => Promise.reject(new Error("gone"));
		await controller.locateAgents();
		expect(store.getState().agentLocations).toBe(known);
	});

	test("a save that changes the agents looks for them again", async () => {
		const { store } = await openedDialog(missing(["aider"]));
		await store.savePreferences({ agents: [{ name: "Aider", command: "aider --yes" }] });
		await settle();
		expect(store.getState().agentLocations).toEqual([{ name: "Aider", command: "aider --yes", lookup: { state: "not-found" } }]);
	});
});

describe("creating a worktree with a multiplexer picked", () => {
	test("the Agent field offers each multiplexer after the agents, labelled as one, and none without a saved agent", async () => {
		const { store, render } = await openedDialog();
		const { multiplexers } = store.getState().preferences;
		expect(render(multiplexers)).toContain('<span class="field-label">Agent or multiplexer</span><select class="field-input" name="agent"><option value="Claude Code" selected="">Claude Code</option><option value="Codex">Codex</option><option value="Zellij">Zellij (multiplexer)</option><option value="tmux">tmux (multiplexer)</option><option value="">None</option></select>');
		await store.savePreferences({ agents: [] });
		expect(render(multiplexers)).toContain('<select class="field-input" name="agent"><option value="Zellij">Zellij (multiplexer)</option><option value="tmux">tmux (multiplexer)</option><option value="" selected="">None</option></select>');
	});

	test("the field offers each multiplexer to pick, never as the default, and the footer shows its command", async () => {
		const { render, pickAgent, store } = await openedDialog();
		const { multiplexers } = store.getState().preferences;
		expect(chosenAgent(DEFAULT_AGENTS, undefined, FOUND, null, multiplexers)).toEqual(DEFAULT_AGENTS[0]!);
		expect(chosenAgent([], undefined, FOUND, null, multiplexers)).toBeNull();
		pickAgent("tmux");
		const markup = render(multiplexers);
		expect(markup).toContain('<option value="tmux" selected="">tmux (multiplexer)</option>');
		expect(markup).toContain("tmux new-session -A -s &#x27;{session}&#x27;");
	});

	test("starts that multiplexer beside setup, as a multiplexer session, in the new worktree", async () => {
		const { engine, model, submit, sessions, selected, shown, pickAgent } = await openedDialog();
		engine.endWorktreeSetups(null);
		pickAgent("Zellij");
		model.edit({ name: "feat/mux" });
		expect(await submit()).toBe(true);
		const worktree = selected()!;
		expect(sessions().map(session => [session.kind, session.name, session.worktree])).toEqual([["timber", "Setup", worktree.id], ["multiplexer", "Zellij", worktree.id]]);
		expect(shown()?.name).toBe("Zellij");
	});

	test("a multiplexer no longer saved when the dialog submits falls back to the first agent", async () => {
		const { store, pickAgent, controller } = await openedDialog();
		pickAgent("Zellij");
		await store.savePreferences({ multiplexers: [] });
		expect(controller.plan(null)).toMatchObject({ source: "pick", agent: DEFAULT_AGENTS[0]! });
	});
});

describe("creating a worktree with an agent picked", () => {
	test("leaves the new worktree selected with its setup and that agent running side by side, the agent showing", async () => {
		const { engine, store, model, submit, sessions, selected, shown, pickAgent, asked } = await openedDialog();
		// Setup that never ends: the agent still starts, and the dialog has closed.
		engine.endWorktreeSetups(null);
		store.showTab("pull-request");
		pickAgent("Codex");
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		expect(asked).toEqual([{ kind: "new", repository: TIMBER, name: "feat/login", base: null }]);
		const worktree = selected()!;
		expect(worktree.branch).toBe("feat/login");
		expect(sessions()).toHaveLength(2);
		expect(sessions()[0]).toMatchObject({
			kind: "timber", name: "Setup", worktree: worktree.id, state: { kind: "running" },
			command: `${MOCK_BUNDLED_TIMBER} open --setup --no-editor --no-agent -- ${worktree.path}`,
		});
		expect(sessions()[1]).toMatchObject({ kind: "agent", name: "Codex", worktree: worktree.id, path: worktree.path, state: { kind: "running" } });
		expect(shown()?.name).toBe("Codex");
		expect(store.getState().tab).toBe("workspace");
		expect(store.getState().dialog).toBeNull();
	});

	test("setup and the agent wait for a session already starting in that worktree, instead of being dropped", async () => {
		const { engine, store, sessions, pickAgent } = await openedDialog();
		pickAgent(null);
		// A terminal asked for in that worktree whose answer is still on its way.
		let answer = () => {};
		const { openTerminal } = engine;
		let held = true;
		engine.openTerminal = async request => {
			if (held) {
				held = false;
				await new Promise<void>(resolve => (answer = resolve));
			}
			return openTerminal(request);
		};
		const worktree = store.getState().repositories.find(candidate => candidate.path === TIMBER)!.worktrees.find(candidate => candidate.branch === FEATURE_BRANCH)!;
		const before = sessions().length;
		void store.openTerminal({ repository: TIMBER, worktree: worktree.path, cols: 80, rows: 24 });
		await settle();
		expect(store.startSessionsIn(TIMBER, { id: worktree.id, path: worktree.path, branch: worktree.branch }, { setup: true, workflow: "review", agent: { kind: "saved", name: "Codex" } })).toBe(true);
		await settle();
		answer();
		await settle();
		// Setup ended by itself meanwhile and went on as a shell (issue 885), which the late answer of its start does not undo.
		expect(sessions().slice(before).map(session => [session.kind, session.name, session.endedSetup?.exitCode])).toEqual([["terminal", expect.any(String), undefined], ["terminal", "Setup", 0], ["agent", "Codex", undefined]]);
		expect(sessions().at(-2)!.endedSetup!.command).toEndWith(`timber open --setup --workflow review --no-editor --no-agent -- ${worktree.path}`);
	});

	test("None starts only setup", async () => {
		const { model, submit, sessions, selected, pickAgent } = await openedDialog();
		pickAgent(null);
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		expect(selected()?.branch).toBe("feat/login");
		// Setup ended by itself and went on as a shell in the same chip (issue 885).
		expect(sessions().map(session => [session.kind, session.name, session.endedSetup?.exitCode])).toEqual([["terminal", "Setup", 0]]);
	});

	test("a refused name starts nothing", async () => {
		const { engine, model, submit, sessions } = await openedDialog();
		engine.endCommands("refused");
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(false);
		expect(sessions()).toEqual([]);
	});

	test("a setup script that fails does so in its own session, and the agent runs anyway", async () => {
		const { engine, model, submit, sessions } = await openedDialog();
		engine.endCommands("setup-fails");
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		await settle();
		// Setup went on as a shell, and keeps how it failed (issue 885).
		expect(sessions().map(session => [session.name, session.kind, session.state.kind, session.endedSetup?.exitCode])).toEqual([
			["Setup", "terminal", "running", 1],
			["Claude Code", "agent", "running", undefined],
		]);
	});

	test("when Timber stops before setup, Run setup starts setup and the agent without asking Timber again", async () => {
		const { engine, model, submit, sessions, selected, asked, render } = await openedDialog();
		engine.endCommands("stops-after-create");
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(false);
		expect(model.getState().step.kind).toBe("setup");
		expect(sessions()).toEqual([]);
		const path = selected()!.path;
		expect(render()).toContain(`<pre class="dialog-command" aria-label="Command that will run">timber open --setup --no-editor --no-agent -- ${path}</pre>`);

		expect(await submit()).toBe(true);
		expect(asked).toHaveLength(1);
		expect(sessions().map(session => session.name)).toEqual(["Setup", "Claude Code"]);
	});

	test("an agent whose executable is not found shows why in the pane and keeps the worktree and its setup", async () => {
		const { engine, store, model, submit, sessions, selected } = await openedDialog();
		engine.missingExecutables(["claude"]);
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		const worktree = selected()!;
		expect(worktree.branch).toBe("feat/login");
		expect(sessions().map(session => session.name)).toEqual(["Setup"]);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: worktree.id, agent: "Claude Code", command: "claude" });
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Created worktree feat/login"]);
	});

	test("setup that cannot start stays reported after the agent beside it starts", async () => {
		const { engine, store, model, submit, sessions, selected } = await openedDialog();
		const { openTerminal } = engine;
		engine.openTerminal = async request => request.timberWorktreeSetup ? { outcome: "failed", message: "Setup could not start." } : openTerminal(request);
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		expect(sessions().map(session => session.name)).toEqual(["Claude Code"]);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: selected()!.id, agent: "Setup", message: "Setup could not start." });
	});

	test("the toast says setup started only once its session did", async () => {
		const worktree = { id: "id", path: "/work/timber-worktrees/feat-login", branch: "feat/login" };
		const run = async () => ({ outcome: { ok: true as const, toast: "Opened feat/login" }, created: worktree, setup: worktree, startedToast: "Setup started in feat/login" });
		const agent = startingAgent({ source: "pick", agent: { name: "Codex", command: "codex" }, workflow: null, unread: false });
		expect(await runAndStart({ startSessionsIn: () => true }, TIMBER, run, agent)).toEqual({ ok: true, toast: "Setup started in feat/login" });
		expect(await runAndStart({ startSessionsIn: () => false }, TIMBER, run, agent)).toEqual({
			ok: true,
			toast: "Opened feat/login. Setup and Codex did not start: the worktree is not in the list yet. Refresh, then start it from the worktree.",
		});
	});

	test("when the list cannot be read again, starts nothing and the toast says so", async () => {
		const { engine, store, model, submit, sessions } = await openedDialog();
		engine.loadRepository = async () => {
			throw new Error("Git is busy");
		};
		model.edit({ name: "feat/login" });
		expect(await submit()).toBe(true);
		expect(sessions()).toEqual([]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([
			"Created worktree feat/login. Setup and Claude Code did not start: the worktree is not in the list yet. Refresh, then start it from the worktree.",
		]);
	});
});

describe("opening an existing branch with an agent picked", () => {
	test("starts setup and the agent when Timber created the worktree", async () => {
		const { form, submit, sessions, selected, select } = await openedDialog();
		select(1);
		form.setSelector(SPARE_BRANCH);
		expect(await submit()).toBe(true);
		expect(selected()?.branch).toBe(SPARE_BRANCH);
		expect(sessions().map(session => [session.name, session.worktree])).toEqual([["Setup", selected()!.id], ["Claude Code", selected()!.id]]);
	});

	test("starts nothing when the worktree was already there", async () => {
		const { form, submit, sessions, selected, select, store } = await openedDialog();
		select(1);
		form.setSelector(FEATURE_BRANCH);
		expect(await submit()).toBe(true);
		expect(selected()?.branch).toBe(FEATURE_BRANCH);
		expect(sessions()).toEqual([]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([`Opened ${FEATURE_BRANCH}. Its worktree was already there.`]);
	});

	test("after Timber stopped in a worktree it created, the next run starts setup and the agent, even after another failure", async () => {
		const { engine, form, submit, sessions, select, render, store } = await openedDialog();
		select(1);
		engine.endCommands("stops-after-create");
		form.setSelector(SPARE_BRANCH);
		expect(await submit()).toBe(false);
		expect(form.getState().kept?.created).toBe(true);
		expect(render()).toContain('<p class="dialog-note">Then runs setup in a terminal in the worktree, without waiting for it:</p>');
		expect(render()).toContain("The worktree was created, but Timber stopped before setup");
		for (const ending of ["refused", "no-result"] as const) {
			engine.endCommands(ending);
			expect(await submit()).toBe(false);
			// A run that names no worktree does not forget that the dialog created it.
			expect(form.getState().kept?.created).toBe(true);
			expect(render()).toContain('<p class="dialog-note">And starts Claude Code in the new worktree, beside setup, or once setup succeeds if Timber&#x27;s agent settings say wait_for_setup:</p>');
		}
		expect(sessions()).toEqual([]);

		engine.endCommands("succeeds");
		expect(await submit()).toBe(true);
		expect(sessions().map(session => session.name)).toEqual(["Setup", "Claude Code"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([`Setup started in ${SPARE_BRANCH}`]);
	});

	test("an edit after Timber stopped in a worktree it created puts away what the dialog knew", async () => {
		const { engine, form, submit, sessions, select } = await openedDialog();
		select(1);
		engine.endCommands("stops-after-create");
		form.setSelector(SPARE_BRANCH);
		expect(await submit()).toBe(false);
		const path = form.getState().selector;
		// Typed again, the same text now names a worktree that is already there, so it only opens.
		form.setSelector(path);
		engine.endCommands("succeeds");
		expect(await submit()).toBe(true);
		expect(sessions()).toEqual([]);
	});
});

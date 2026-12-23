import { repositoryPick } from "../../store/state";
import type { AppStore } from "../../store/store";
import type { Submission } from "../../store/submission";
import { defaultAgentKnown } from "../../../shared/agent-lookup";
import { SIGN_IN_FRESH_MILLISECONDS } from "../../../shared/agent-sign-in";
import { type AgentPick, type AgentPlan, type WorkflowOverride, defaultAgent, plannedAgent, runAndStart, startingAgent, withEditedPrompt } from "./agent-choice";
import type { WorktreeDialogMode } from "./mode";
import type { WorkflowOptions } from "./workflow-choice";
import { WORK_TAG_ID } from "../../../shared/worktree-tags";

/**
 * What the New worktree dialog does between its modes and its one
 * submission, without React: which mode shows, which agent is picked, the
 * workflows every mode offers, which agent a run starts, the picked one or
 * the workflow's, and how it starts it.
 * ../NewWorktreeDialog.tsx only draws this, so tests drive the same wiring
 * the window uses.
 */

export interface WorktreeDialogChoices {
	/** The position of the mode on screen. */
	selected: number;
	/** The Agent field as the person left it. Kept while a workflow sets the field, so it is back once the workflow is not. */
	pick: AgentPick;
	/**
	 * What the person picked in the Agent field in place of what a workflow
	 * decides, by workflow name (issue 769). A workflow with no entry starts
	 * its own choice, the default; each workflow keeps its own.
	 */
	overrides: Readonly<Record<string, string | null>>;
	/**
	 * The workflow's prompt as the person edited it in the Prompt field, by
	 * workflow name (issues 769 and 1202), whichever agent the field then
	 * picks. A workflow with no entry keeps the prompt read from its
	 * arguments (`workflowPromptOf`).
	 */
	prompts: Readonly<Record<string, string>>;
	/** The repository's workflows for the modes' Workflow fields: undefined until read. */
	workflows: WorkflowOptions;
	/** The id of the tag every mode's Tag field shows, Work to start with (issue 409). */
	tag: string;
}

export interface WorktreeDialogController {
	getState(): WorktreeDialogChoices;
	/** Hear about every change of state. Returns a function that stops listening. */
	subscribe(listener: () => void): () => void;
	/** Show another mode. Never while a command runs. The failure on screen goes. */
	select(index: number): void;
	/**
	 * Pick an agent by name, null for None, or undefined for the workflow's
	 * own choice. With `workflow` set to one that decides the agent, the pick
	 * is that workflow's override; otherwise it is the pick every mode shares.
	 */
	pickAgent(pick: AgentPick, workflow?: string | null): void;
	/** Edit `workflow`'s prompt (see `withEditedPrompt`). */
	editPrompt(text: string, workflow: string): void;
	/** Pick the tag the worktree gets, by id. Kept when another mode shows. */
	pickTag(tag: string): void;
	/** Read the repository's workflows. Only the latest read counts. Never throws. */
	readWorkflows(): Promise<void>;
	/**
	 * Look for the agents' executables again, as the dialog opens, then hold
	 * the agent the field picked on its own (`defaultAgent`) as if the person
	 * had picked it, so a later look never changes the pick under them; it
	 * only changes the marks. Until this look answers, the pick follows what
	 * the app knew, and may change once when it does. Nothing is held when
	 * the look got no answer, or the default agent is still not known. Never throws.
	 */
	locateAgents(): Promise<void>;
	/** Ask whether the agents are signed in, as the dialog opens, unless that was asked within the last minute. It only changes the marks and the hint. */
	readSignIns(): void;
	/**
	 * Where the agent that starts after a worktree is created comes from, for
	 * a run with `workflow` (null for none): the pick, from the agents saved
	 * now, the workflow, as the list read last says, or the override picked
	 * in its place.
	 */
	plan(workflow: string | null): AgentPlan;
	/**
	 * Run a mode through the dialog's submission, then start setup and the
	 * agent its plan names in the worktree it reports (see `runAndStart`). Answers as
	 * `Submission.submit` does. After a run that failed, the workflows are
	 * read again, as a workflow may have left the settings.
	 */
	submit(mode: WorktreeDialogMode): Promise<boolean>;
}

/**
 * The value of the Agent field's option that stands for a workflow's own
 * agent. It starts with a space, so no saved agent can have it as its name
 * (`cleanSessionName`).
 */
export const WORKFLOW_AGENT_OPTION = " workflow";

/** The value of the Agent field's option as a pick: the empty value is None, and `WORKFLOW_AGENT_OPTION` the workflow's own agent. */
export function pickOfOption(value: string): AgentPick {
	if (value === WORKFLOW_AGENT_OPTION) return undefined;
	return value === "" ? null : value;
}

/** The override kept for `workflow`, or undefined for none. A workflow called like an Object member is no exception. */
export function overrideOf(overrides: Readonly<Record<string, string | null>>, workflow: string | null): WorkflowOverride {
	return workflow !== null && Object.hasOwn(overrides, workflow) ? overrides[workflow] : undefined;
}

/** The prompt the person edited for `workflow`, or undefined when they did not. */
export function editedPromptOf(prompts: Readonly<Record<string, string>>, workflow: string | null): string | undefined {
	return workflow !== null && Object.hasOwn(prompts, workflow) ? prompts[workflow] : undefined;
}

/** A pick of the shared field: undefined, the workflow's own agent, changes nothing there. */
const sharedPick = (pick: AgentPick): Partial<WorktreeDialogChoices> | null => (pick === undefined ? null : { pick });

/**
 * What a pick made with `workflow` changes. A workflow that decides the
 * agent keeps it as its own override, and the shared pick stays for the
 * others. While the list cannot say what the workflow sets, the pick is
 * also kept as its override, so the field keeps it once the list does.
 */
function pickChange(overrides: Readonly<Record<string, string | null>>, pick: AgentPick, workflow: string, planned: AgentPlan): Partial<WorktreeDialogChoices> | null {
	if (planned.source !== "pick") return { overrides: withOverride(overrides, workflow, pick) };
	const shared = sharedPick(pick);
	return shared !== null && planned.unread ? { ...shared, overrides: withOverride(overrides, workflow, pick) } : shared;
}

/** The overrides with `workflow`'s set to `pick`, or dropped when `pick` is undefined. */
export function withOverride(overrides: Readonly<Record<string, string | null>>, workflow: string, pick: AgentPick): Readonly<Record<string, string | null>> {
	const { [workflow]: _dropped, ...others } = overrides;
	return pick === undefined ? others : { ...others, [workflow]: pick };
}

/** `repository` is the path of the primary checkout. */
export function createWorktreeDialogController(
	store: Pick<AppStore, "getState" | "startSessionsIn" | "listWorkflows" | "locateAgents" | "loadAgentSignIns"> & Partial<Pick<AppStore, "readSetupWait">>,
	repository: string,
	submission: Pick<Submission, "getState" | "submit" | "clearFailure">,
	/** The mode to start on, by position. The first unless given. */
	selected = 0,
): WorktreeDialogController {
	let state: WorktreeDialogChoices = { selected, pick: undefined, overrides: {}, prompts: {}, workflows: undefined, tag: WORK_TAG_ID };
	const listeners = new Set<() => void>();
	let latestRead = 0;

	function update(change: Partial<WorktreeDialogChoices>): void {
		state = { ...state, ...change };
		for (const listener of [...listeners]) listener();
	}

	async function readWorkflows(): Promise<void> {
		const read = ++latestRead;
		// Whether the agent waits for setup comes from the same settings, so the footer says it (`followUps`).
		void store.readSetupWait?.(repository);
		const workflows = await store.listWorkflows(repository);
		if (read === latestRead) update({ workflows });
	}

	const plan = (workflow: string | null) => {
		const { preferences, agentLocations } = store.getState();
		const planned = plannedAgent(preferences.agents, agentLocations, state.pick, state.workflows, workflow, repositoryPick(store.getState(), repository), preferences.multiplexers, overrideOf(state.overrides, workflow));
		return withEditedPrompt(planned, editedPromptOf(state.prompts, workflow));
	};

	function pickAgent(pick: AgentPick, workflow: string | null = null): void {
		const change = workflow === null ? sharedPick(pick) : pickChange(state.overrides, pick, workflow, plan(workflow));
		if (change !== null) update(change);
	}

	async function locateAgents(): Promise<void> {
		// Held only from an answer this look got: never from what was known before it, which may be out of date.
		if (!(await store.locateAgents())) return;
		const { preferences: { agents }, agentLocations } = store.getState();
		const own = repositoryPick(store.getState(), repository);
		if (state.pick !== undefined || !defaultAgentKnown(agents, agentLocations, own)) return;
		update({ pick: defaultAgent(agents, agentLocations, own)?.name ?? null });
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		select(index) {
			if (submission.getState().running) return;
			update({ selected: index });
			submission.clearFailure();
		},
		pickAgent,
		editPrompt: (text, workflow) => update({ prompts: { ...state.prompts, [workflow]: text } }),
		pickTag: tag => update({ tag }),
		readWorkflows,
		locateAgents,
		readSignIns: () => void store.loadAgentSignIns(SIGN_IN_FRESH_MILLISECONDS),
		plan,
		async submit(mode) {
			// A second submit while one runs does nothing, so it reads nothing either.
			if (submission.getState().running) return false;
			// The agent as planned when the person submitted, not when the command ends. The main process reads a workflow's agent again when it starts.
			const starting = startingAgent(plan(mode.workflow));
			const worked = await submission.submit(() => runAndStart(store, repository, () => mode.run(), starting));
			// Reading runs Timber, so the list is read again only when a failure may have come from the settings.
			if (!worked) await readWorkflows();
			return worked;
		},
	};
}

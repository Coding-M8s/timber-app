import type { ChopOptions } from "../shared/chops";
import type { Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";
import type { Workflow, WorkflowList } from "../shared/workflows";
import { setupThenAgent } from "../shared/setup-wait";
import { worktreeLabel } from "../mainview/format";
import { setsUp } from "../mainview/setup-format";
import { type RunStep, type WorkflowSheetPlan, planWorkflowStart, workflowStart } from "../mainview/workflow-start-format";
import type { DefaultAgentWords } from "../mainview/workflows-panel-format";
import { type WaitingAgent, agentWaits, openSetup, openTerminalIn, setupCommandFor, startOf } from "./action-plan";

/**
 * A repository's named workflows on the phone (issue 918): the sheet that
 * starts one on a worktree that is there already, and the run itself. What
 * the sheet says is planned as the desktop's dialog plans it
 * (`planWorkflowStart`), and every command comes from the desktop's own
 * builders. Pure, apart from
 * `runWorkflow` and `readRepositoryWorkflows`, which take the phone's engine.
 */

/** The repository's default agent by name, or why there is none, in the desktop's words. */
export type FallbackAgent = NonNullable<DefaultAgentWords>;

/** What the phone reads to show workflows: the list, and the agent that starts for one that sets none. */
export interface RepositoryWorkflows {
	list: WorkflowList;
	fallback: FallbackAgent;
}

/** The default agent as the desktop says it for a new agent (`ChopOptions.newAgent`, the one rule there is), or that the repository is not listed. */
function fallbackOf(agent: ChopOptions["newAgent"] | undefined): FallbackAgent {
	if (agent === undefined) return { reason: "This repository is not in the app's list." };
	return agent.name === null ? { reason: agent.reason } : { name: agent.name };
}

/** Reads both at once, so a row never says less than the sheet it opens. */
export async function readRepositoryWorkflows(engine: Pick<PhoneEngine, "listWorkflows" | "readChopOptions">, repository: string): Promise<RepositoryWorkflows> {
	const [list, options] = await Promise.all([engine.listWorkflows(repository), engine.readChopOptions(repository)]);
	return { list, fallback: fallbackOf(options?.newAgent) };
}

/** The workflow a run passes, with the agent that starts when it sets none. */
export interface PickedWorkflow {
	workflow: Workflow;
	fallback: FallbackAgent;
}

/** The list the Workflow field picks from: undefined while it is read, and a failure when the desktop did not answer. */
export function workflowOptions(read: { result: RepositoryWorkflows | null; problem: string | null }): WorkflowList | undefined {
	if (read.result !== null) return read.result.list;
	return read.problem === null ? undefined : { ok: false, message: read.problem };
}

/** The workflow of that name in the list, or null for none, or for one the list does not have. */
export function pickedWorkflow(listed: RepositoryWorkflows | null, pick: string | null): PickedWorkflow | null {
	if (listed === null || !listed.list.ok) return null;
	const workflow = listed.list.workflows.find(each => each.name === pick);
	return workflow === undefined ? null : { workflow, fallback: listed.fallback };
}

/** Why a worktree cannot be made with the workflow picked: the list could not be read, or no longer has it. Null when it can, with none picked, and while the list is read. */
export function pickProblem(options: WorkflowList | undefined, pick: string | null): string | null {
	if (pick === null || options === undefined) return null;
	if (!options.ok) return options.message;
	return options.workflows.some(each => each.name === pick) ? null : `${pick} is not in the repository's workflows any more. Pick another, or None.`;
}

/** The agent's step in the phone's words: a workflow's own with its command, and a saved one by name alone. */
const phoneAgentStep = (setup: boolean) => (name: string, command: string | null): RunStep => {
	const when = setup ? ", once setup succeeds if Timber's agent settings say wait_for_setup, and then only while this page stays open and connected" : "";
	const note = `${setup ? "Then starts" : "Starts"} ${name} in the worktree${when}`;
	return { note: command === null ? `${note}.` : `${note}:`, command };
};

/** The sheet of one workflow on one worktree, with its setup scripts or without them. */
export function workflowSheet(worktree: Worktree, workflow: Workflow, fallback: FallbackAgent, setup: boolean): WorkflowSheetPlan {
	const runs = setup && setsUp(worktree);
	return planWorkflowStart(worktree, workflow, fallback, { setup: runs ? setupCommandFor(worktree.path, workflow.name) : null, agentStep: phoneAgentStep(runs) });
}

/** What Run is asked for. */
export interface WorkflowRunInput {
	repository: string;
	worktree: Worktree;
	workflow: Workflow;
	fallback: FallbackAgent;
	setup: boolean;
}

/** How Run ended: the session to open, with notes for what did not start and an agent that waits for setup, which the page keeps waiting (`followSetup`), or why it stopped and whether setup had started by then, so it is not run again with the next press. */
export type WorkflowRun =
	| { outcome: "started"; session: TerminalSession; notes: string[]; waiting: WaitingAgent | null }
	| { outcome: "not-started"; message: string; setupStarted: boolean };

/**
 * Starts a workflow on a worktree that is there already: its setup scripts
 * when they are on and the worktree takes them (`setsUp`), then its agent, as
 * New worktree does after `timber new`.
 * Setup that does not start holds no agent back (issue 1406), and a note says
 * so. An agent that waits for setup (`wait_for_setup`) is handed back to wait.
 */
export async function runWorkflow(engine: Pick<PhoneEngine, "openTerminal" | "readSetupWait">, input: WorkflowRunInput): Promise<WorkflowRun> {
	const { repository, worktree, workflow, fallback, setup } = input;
	const { name, start } = startOf(workflowStart(workflow, fallback), workflow.name);
	let scripts: TerminalSession | null = null;
	let agent: TerminalSession | null = null;
	let waiting: WaitingAgent | null = null;
	let setupProblem: string | null = null;
	let agentProblem: string | null = null;
	await setupThenAgent({
		openSetup: !(setup && setsUp(worktree)) ? null : async () => {
			const opened = await openSetup(engine, repository, worktree.path, workflow.name);
			if (opened.outcome === "opened") scripts = opened.session;
			else setupProblem = opened.message;
			return scripts;
		},
		hold: start === null ? null : {
			waits: () => agentWaits(engine, repository, workflow.name),
			until: session => {
				waiting = { agent: name, start, repository, worktree: worktree.path, label: worktreeLabel(worktree), setup: session };
			},
		},
		start: async () => {
			if (start === null) return;
			const opened = await openTerminalIn(engine, repository, worktree.path, start);
			if (opened.outcome === "opened") agent = opened.session;
			else agentProblem = opened.message;
		},
	});
	const session: TerminalSession | null = agent ?? scripts;
	if (session !== null && agentProblem === null) {
		return { outcome: "started", session, notes: setupProblem === null ? [] : [`Setup did not start in ${worktreeLabel(worktree)}: ${setupProblem}`], waiting };
	}
	const problems = [
		setupProblem === null ? null : `Setup did not start: ${setupProblem}`,
		agentProblem === null ? null : `The agent did not start: ${agentProblem}${scripts === null ? "" : " Setup is running in its own terminal."}`,
	].filter(problem => problem !== null);
	return { outcome: "not-started", message: problems.join("\n") || "Nothing was started.", setupStarted: scripts !== null };
}

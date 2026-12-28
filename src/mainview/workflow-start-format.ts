import { describeNoDefaultAgent } from "../shared/agent-lookup";
import { describeCommandLine } from "../shared/command-line";
import type { Worktree } from "../shared/model";
import { type Workflow, workflowAgentLabel } from "../shared/workflows";
import { worktreeLabel } from "./format";
import { RUN_SETUP_FOLDER_MISSING } from "./setup-format";
import { type DefaultAgentWords, describeWorkflowAgent } from "./workflows-panel-format";

/**
 * Starting a named workflow on a worktree that is there already: what it
 * starts, each step with its command, and why it cannot run. The phone's
 * sheet (issue 918) and the window's dialog (issue 1415) both plan with this,
 * each passing the setup command and its own words for the agent's step. Pure.
 */

/** A named workflow's own agent: its command as the dialogs show it. The desktop reads it again from Timber when it starts. */
export interface WorkflowStart {
	kind: "workflow";
	workflow: string;
	command: string;
}

/** What a workflow starts: its own agent, a saved agent by name, or nothing. */
export type WorkflowAgentStart = WorkflowStart | { kind: "agent"; name: string } | { kind: "none" };

/** What a workflow starts: its own agent, the default agent when it sets none, or nothing when it turns the agent off or no default is known. */
export function workflowStart(workflow: Workflow, fallback: DefaultAgentWords): WorkflowAgentStart {
	const { agent } = workflow;
	if (agent.kind === "command") return { kind: "workflow", workflow: workflow.name, command: describeCommandLine([agent.command, ...agent.args]) };
	return agent.kind === "not-set" && fallback !== null && "name" in fallback ? { kind: "agent", name: fallback.name } : { kind: "none" };
}

/** A step of what Run does: what it is, and its command when the surface knows it. */
export interface RunStep {
	note: string;
	command: string | null;
}

/** The words of the sheet or dialog that starts a workflow on a worktree. */
export interface WorkflowSheetPlan {
	title: string;
	/** Above the steps. */
	notes: string[];
	steps: RunStep[];
	/** Why Run is off, or null. */
	blocker: string | null;
}

/** What differs between the surfaces that start a workflow. */
export interface WorkflowSurface {
	/** The setup scripts' command, or null when they are not run. */
	setup: string | null;
	/** The agent's step, from what the agent is called and, for a workflow's own agent, its command. */
	agentStep: (name: string, command: string | null) => RunStep;
}

/** Said while setup scripts run: the worktree was set up before, as Run setup says of its own. */
export const WORKFLOW_SETUP_NOTE = "Setup scripts that are not safe to run twice may fail or change files.";

/** Why Run is off while it is not known which agent a workflow that sets none would start. */
export const AGENTS_NOT_KNOWN = describeNoDefaultAgent("not-known");

function agentSteps(start: WorkflowAgentStart, surface: WorkflowSurface): RunStep[] {
	if (start.kind === "none") return [];
	return [start.kind === "workflow" ? surface.agentStep(workflowAgentLabel(start.workflow), start.command) : surface.agentStep(start.name, null)];
}

/** Why Run is off, or null. */
function sheetBlocker(worktree: Worktree, unknown: boolean, steps: readonly RunStep[]): string | null {
	if (!worktree.pathExists) return RUN_SETUP_FOLDER_MISSING;
	if (unknown) return AGENTS_NOT_KNOWN;
	return steps.length === 0 ? "Nothing to start: setup is off and no agent starts." : null;
}

const endSentence = (text: string): string => text.endsWith(".") ? text : `${text}.`;

/** The plan of one workflow on one worktree. `fallback` is null while the default agent is not known. */
export function planWorkflowStart(worktree: Worktree, workflow: Workflow, fallback: DefaultAgentWords, surface: WorkflowSurface): WorkflowSheetPlan {
	const start = workflowStart(workflow, fallback);
	const unknown = fallback === null && workflow.agent.kind === "not-set";
	const scripts: RunStep[] = surface.setup === null ? [] : [{ note: "Runs the ordinary setup scripts and then the workflow's, in a terminal in the worktree:", command: surface.setup }];
	const steps = [...scripts, ...agentSteps(start, surface)];
	const why = start.kind === "none" && !unknown ? endSentence(describeWorkflowAgent(workflow.agent, fallback)) : null;
	const notes = [workflow.description, why, surface.setup === null ? null : WORKFLOW_SETUP_NOTE].filter(note => note !== null);
	return { title: `Start ${workflow.name} in ${worktreeLabel(worktree)}`, notes, steps, blocker: sheetBlocker(worktree, unknown, steps) };
}

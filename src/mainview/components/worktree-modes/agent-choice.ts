import { type AgentSetting, agentCommand, describeAgentCommand, findAgent } from "../../../shared/agent";
import { type AgentLocation, type AgentLookup, type MissingPick, type RepositoryPick, agentFound, agentMark, agentsLocated, defaultAgent, describeMissingPick, isFullPath, lookupOf, whyNoDefaultAgent } from "../../../shared/agent-lookup";
import { type AgentSignIn, isSignedOut, signInOf, signInOffer } from "../../../shared/agent-sign-in";
import { describeCommandLine } from "../../../shared/command-line";
import { replacementPromptProblem } from "../../../shared/open-request";
import { withWorkflowPrompt, workflowPromptOf } from "../../../shared/workflows";
import type { ReportedWorktree } from "../../../shared/model";
import { WORKTREE_PLACEHOLDER, describeTimberCommand } from "../../../shared/timber-result";
import { worktreeSetupArguments } from "../../../shared/worktree-commands";
import type { SessionAgent } from "../../store/state";
import type { AppStore } from "../../store/store";
import type { SubmissionOutcome } from "../../store/submission";
import { agentAfterSetupNote } from "../../setup-format";
import type { WorkflowOptions } from "./workflow-choice";

/**
 * What the New worktree dialog starts after it opened a worktree: setup and
 * the agent. Pure, apart from `runAndStart`, so all of it is tested without
 * a window.
 *
 * Timber always runs with `--no-agent`. The app starts the agent itself, as
 * an agent session through `openTerminal`. That is the picked agent, whose
 * command the main process takes from the saved Settings, or, when the
 * picked workflow sets an agent, that workflow's agent, whose command the
 * main process reads again from Timber, unless the person picked another
 * agent in its place (issue 769). Never a command from the dialog: at most
 * the workflow's prompt as the person edited it (issue 1202).
 */

/**
 * What the person picked in the Agent field: a name, null for None, or
 * undefined while they have not touched it, which means the default agent
 * (`defaultAgent`).
 */
export type AgentPick = string | null | undefined;

/** The agent the Agent field picks on its own: the default agent (`defaultAgent` in ../../../shared/agent-lookup.ts). */
export { defaultAgent };

/**
 * The agent that will start, or null for none. Any saved agent can be
 * picked, found or not. A picked name that is no longer saved falls back to
 * the default agent: the one the repository names, `repositoryAgent`, or the
 * first found.
 */
export function chosenAgent(agents: readonly AgentSetting[], pick: AgentPick, locations: readonly AgentLocation[] | null, repositoryAgent: RepositoryPick, multiplexers: readonly AgentSetting[] = []): AgentSetting | null { // Multiplexers can be picked, never the default
	if (pick === null) return null;
	if (pick !== undefined) {
		const picked = findAgent(agents, pick) ?? findAgent(multiplexers, pick);
		if (picked) return picked;
	}
	return defaultAgent(agents, locations, repositoryAgent);
}

/**
 * What a workflow sets for the agent, when it sets anything: a command, as one
 * line for showing and as Timber reports it apart, or none (`agent = false`).
 */
export type WorkflowDecision = { kind: "command"; command: string; executable: string; args: readonly string[] } | { kind: "none" };

/**
 * Where the agent comes from, for the Agent field and the footer: the pick,
 * the workflow, which then decides, or an agent the person picked in place
 * of what the workflow decides (`override`, issue 769). `command` is the
 * workflow's command as Timber reports it, as one line for showing. A pick
 * made with a workflow names it in `workflow`, so the main process can
 * still start the workflow's agent if Timber reports one when it starts;
 * `unread` is true when the list cannot say yet whether the workflow sets an
 * agent. `multiplexer` is true when the agent picked is a multiplexer, which
 * starts on its own, never as a workflow's agent; a pick leaves it out
 * otherwise. `prompt` is the Prompt field's text: the workflow's prompt, or
 * the person's edit of it, and "" for none.
 */
export type AgentPlan =
	| { source: "pick"; agent: AgentSetting | null; workflow: string | null; unread: boolean; multiplexer?: boolean }
	| ({ source: "workflow"; workflow: string; prompt: string } & WorkflowDecision)
	| { source: "override"; workflow: string; decided: WorkflowDecision; agent: AgentSetting | null; multiplexer: boolean; prompt: string };

/**
 * What the person picked in the Agent field in place of what a workflow
 * decides: a name, null for None, or undefined for the workflow's own
 * choice, which is the default.
 */
export type WorkflowOverride = AgentPick;

/**
 * The agent plan for a run with `workflow`, or with none when null. A
 * workflow that sets a command, or turns the agent off, decides, unless
 * `override` picks another agent, or None in place of a command; a name no
 * longer saved is no override. One that leaves the agent unset leaves it to
 * the pick. A workflow the list does not have, or any workflow while the
 * list is not there, leaves it to the pick too, marked `unread`: the main
 * process reads the workflow when it starts.
 */
export function plannedAgent(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: AgentPick, workflows: WorkflowOptions, workflow: string | null, repositoryAgent: RepositoryPick, multiplexers: readonly AgentSetting[] = [], override: WorkflowOverride = undefined): AgentPlan {
	const agent = chosenAgent(agents, pick, locations, repositoryAgent, multiplexers);
	// Said only when true, as most picks are agents.
	const multiplexer = isMultiplexer(agents, multiplexers, agent) ? { multiplexer: true } : {};
	if (workflow === null) return { source: "pick", agent, workflow: null, unread: false, ...multiplexer };
	const found = workflows?.ok ? workflows.workflows.find(candidate => candidate.name === workflow) : undefined;
	if (found === undefined) return { source: "pick", agent, workflow, unread: true, ...multiplexer };
	if (found.agent.kind === "not-set") return { source: "pick", agent, workflow, unread: false, ...multiplexer };
	const decided: WorkflowDecision = found.agent.kind === "command"
		? { kind: "command", command: describeCommandLine([found.agent.command, ...found.agent.args]), executable: found.agent.command, args: found.agent.args }
		: { kind: "none" };
	const picked = overridingAgent(agents, multiplexers, override, decided);
	const prompt = decided.kind === "command" ? workflowPromptOf(decided.args) : "";
	if (picked === undefined) return { source: "workflow", workflow, prompt, ...decided };
	return { source: "override", workflow, decided, agent: picked, multiplexer: isMultiplexer(agents, multiplexers, picked), prompt };
}

/** Whether a plan sends the workflow's prompt to the agent it starts: an override with a saved agent, not a multiplexer, and a prompt that is not blank. */
export function sendsWorkflowPrompt(plan: AgentPlan): plan is Extract<AgentPlan, { source: "override" }> & { agent: AgentSetting } {
	return plan.source === "override" && plan.agent !== null && !plan.multiplexer && plan.prompt.trim() !== "";
}

/** The prompt in the workflow's own command, when that command is the agent the plan starts, or "". */
function ownPrompt(plan: AgentPlan): string {
	if (plan.source !== "workflow" || plan.kind !== "command") return "";
	const prompt = workflowPromptOf(plan.args);
	return prompt.trim() === "" ? "" : prompt;
}

/**
 * Whether a plan offers the Prompt field: the workflow's own agent with a
 * prompt in its command, or an override with a saved agent, not a
 * multiplexer, of a workflow that sets a command.
 */
export function offersWorkflowPrompt(plan: AgentPlan): plan is Extract<AgentPlan, { source: "workflow" | "override" }> {
	if (plan.source === "override") return plan.agent !== null && !plan.multiplexer && plan.decided.kind === "command";
	return ownPrompt(plan) !== "";
}

/**
 * The plan with the prompt as the person edited it; left out, the one read
 * from the workflow stays. The workflow's own agent takes an edit only when
 * its command has a prompt to replace: one typed for an agent picked in its
 * place has nowhere to go there.
 */
export function withEditedPrompt(plan: AgentPlan, edited: string | undefined): AgentPlan {
	if (edited === undefined || plan.source === "pick") return plan;
	return plan.source === "override" || ownPrompt(plan) !== "" ? { ...plan, prompt: edited } : plan;
}

/** What the request sends in place of the workflow's own prompt, "" to take it out, or undefined while it is unedited. */
export function replacedPrompt(plan: AgentPlan): string | undefined {
	const read = ownPrompt(plan);
	if (read === "" || plan.source !== "workflow" || plan.prompt === read) return undefined;
	return plan.prompt.trim() === "" ? "" : plan.prompt;
}

/**
 * Whether a run must wait for the prompt to be corrected: the agent it starts
 * is the workflow's own, with a prompt that cannot take the old one's place,
 * and the run can start it.
 */
export function promptBlocksRun(agent: Pick<StartingAgent, "session"> | null, start: AgentStart): boolean {
	const session = agent?.session;
	if (start === "never" || session?.kind !== "workflow" || session.override === true || session.prompt === undefined) return false;
	return replacementPromptProblem(session.prompt) !== null;
}

/** Whether `agent` is one of the multiplexers and not a saved agent. */
function isMultiplexer(agents: readonly AgentSetting[], multiplexers: readonly AgentSetting[], agent: AgentSetting | null): boolean {
	return agent !== null && findAgent(agents, agent.name) === null && findAgent(multiplexers, agent.name) !== null;
}

/** The agent an override picks, null for None, or undefined when it changes nothing: no override, a name no longer saved, or None for a workflow that starts none. */
function overridingAgent(agents: readonly AgentSetting[], multiplexers: readonly AgentSetting[], override: WorkflowOverride, decided: WorkflowDecision): AgentSetting | null | undefined {
	if (override === undefined) return undefined;
	if (override === null) return decided.kind === "none" ? undefined : null;
	return findAgent(agents, override) ?? findAgent(multiplexers, override) ?? undefined;
}

const PATH_RESTART = "A change to PATH needs a restart of the app.";

/** An agent's option in the Agent field: its name, marked when its executable was not found or cannot start, or else when it is signed out. */
export function agentOptionLabel(agent: AgentSetting, locations: readonly AgentLocation[] | null, signIns: readonly AgentSignIn[] | null = null): string {
	const mark = agentMark(lookupOf(locations, agent)) ?? (isSignedOut(signIns, agent) ? "signed out" : null);
	return mark === null ? agent.name : `${agent.name} (${mark})`;
}

/**
 * The hint under the Agent field while the pick decides (`plan.source` is
 * "pick"). It names the repository's default agent, `repositoryAgent`, when
 * that one is chosen, and when it cannot start, so none is picked.
 */
export function agentPickHint(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, plan: Extract<AgentPlan, { source: "pick" }>, repositoryAgent: RepositoryPick, signIns: readonly AgentSignIn[] | null = null): string {
	if (agents.length === 0) return "No agents are set up. Add one in Settings, Agents.";
	const chosen = plan.agent;
	if (chosen === null) return noAgentHint(agents, locations, repositoryAgent);
	const blocked = blockedAgentHint(chosen, lookupOf(locations, chosen));
	if (blocked !== null) return blocked;
	const own = chosen.name === repositoryAgent ? "This repository's default agent. " : "";
	// It may still be started: its own screen is where a person signs in.
	const signedOut = isSignedOut(signIns, chosen) ? `${chosen.name} says it is signed out. ` : "";
	// A multiplexer starts on its own, so the workflow's agent never takes its place.
	if (plan.unread && plan.workflow !== null && plan.multiplexer !== true) return `${own}${signedOut}The ${plan.workflow} workflow could not be read yet. If it sets an agent, that one starts instead, once this dialog has created the worktree.`;
	return `${own}${signedOut}Starts in the worktree once this dialog has created it, never in one that was already there.`;
}

/** The pick hint when no agent is chosen: why the default agent cannot be used, or why none of the agents can. */
function noAgentHint(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, repositoryAgent: RepositoryPick): string {
	const why = whyNoDefaultAgent(agents, locations, repositoryAgent);
	if (typeof why === "object") return missingDefaultHint(agents, why);
	if (agents.some(agent => agentFound(locations, agent))) return "No agent starts. Start one later from the worktree.";
	if (!agentsLocated(locations, agents)) return "The app has not found out yet which agents are installed, so none is picked. Pick one to start it.";
	if (agents.every(agent => lookupOf(locations, agent)?.state === "not-found")) {
		return `None of the agents was found on the PATH the app was started with, so none is picked. Install one, or give its full path in Settings, Agents. ${PATH_RESTART}`;
	}
	return "None of the agents can start, so none is picked. Settings, Agents says why for each.";
}

/** The pick hint when the repository's default agent is missing, cannot start, or was not found. */
function missingDefaultHint(agents: readonly AgentSetting[], why: MissingPick): string {
	const missing = describeMissingPick(why);
	if (why.state === "not-saved") return `${missing}, so none is picked. Choose another there.`;
	if (why.state === "unusable") return `${missing}, so none is picked. Settings, Agents says why.`;
	const command = agentCommand(findAgent(agents, why.name)!);
	if (command.ok && isFullPath(command.executable)) return `${missing} at ${command.executable}, so none is picked. Change its command in Settings, Agents.`;
	return `${missing} on the PATH the app was started with, so none is picked. Install it, or give its full path in Settings, Agents. ${PATH_RESTART}`;
}

/** The pick hint when the chosen agent was not found or cannot start, or null when it can start. */
function blockedAgentHint(chosen: AgentSetting, lookup: AgentLookup | null): string | null {
	if (lookup?.state === "not-found") {
		const command = agentCommand(chosen);
		if (command.ok && isFullPath(command.executable)) return `There is no executable file at ${command.executable}, so ${chosen.name} will not start. Change its command in Settings, Agents.`;
		return `${chosen.name} was not found on the PATH the app was started with, so it will not start. Install it, or give its full path in Settings, Agents. ${PATH_RESTART}`;
	}
	if (lookup?.state === "unusable") return `${chosen.name} cannot start: ${lookup.message}`;
	return null;
}

/**
 * The agent the Agent field offers Sign in for (issue 348): the one picked
 * from Settings, when it can start, says it is signed out, and its login is
 * known, with that login as one line. Null otherwise, and while a workflow's
 * own agent starts.
 */
export function signInChoice(plan: AgentPlan, locations: readonly AgentLocation[] | null, signIns: readonly AgentSignIn[] | null): { agent: string; login: string } | null {
	if (plan.source === "workflow" || plan.agent === null) return null;
	const chosen = plan.agent;
	if (blockedAgentHint(chosen, lookupOf(locations, chosen)) !== null || !isSignedOut(signIns, chosen)) return null;
	const login = signInOffer(signInOf(signIns, chosen));
	return login === null ? null : { agent: chosen.name, login };
}

/**
 * The hint under the Agent field while a workflow decides the agent, or the
 * person picked one in its place (`plan.source` is "workflow" or
 * "override"). Each says that the workflow's setup scripts run whatever
 * starts.
 */
export function workflowAgentHint(plan: Exclude<AgentPlan, { source: "pick" }>, locations: readonly AgentLocation[] | null, signIns: readonly AgentSignIn[] | null = null): string {
	const { workflow } = plan;
	const setup = `The ${workflow} workflow's setup scripts still run.`;
	if (plan.source === "workflow") {
		return plan.kind === "command"
			? `Set by the ${workflow} workflow: it starts in place of the app's agents, once this dialog has created the worktree. Pick another agent to start that one instead. ${setup}`
			: `The ${workflow} workflow turns the agent off, so none starts. Pick an agent to start one anyway. ${setup}`;
	}
	const chosen = plan.agent;
	if (chosen === null) return `No agent starts in place of the ${workflow} workflow's agent. ${setup}`;
	const blocked = blockedAgentHint(chosen, lookupOf(locations, chosen));
	if (blocked !== null) return `${blocked} ${setup}`;
	const signedOut = isSignedOut(signIns, chosen) ? `${chosen.name} says it is signed out. ` : "";
	const instead = plan.decided.kind === "command" ? `in place of the ${workflow} workflow's agent` : `although the ${workflow} workflow turns the agent off`;
	return `${signedOut}Starts ${instead}, once this dialog has created the worktree. ${setup}`;
}

/** The agent that starts: what to call it in the footer and toasts, its command for showing, and what the request names. */
export interface StartingAgent {
	label: string;
	command: string;
	session: SessionAgent;
	/** The workflow's prompt sent to it once it is ready, for the footer, when there is one (issue 769). */
	prompt?: string;
}

/** The workflow's own agent, with its command as it will run: the edited prompt in place of the workflow's. Null when the workflow starts none. */
function workflowsOwnAgent(plan: Extract<AgentPlan, { source: "workflow" }>): StartingAgent | null {
	if (plan.kind !== "command") return null;
	const label = `the ${plan.workflow} workflow's agent`;
	const prompt = replacedPrompt(plan);
	if (prompt === undefined) return { label, command: plan.command, session: { kind: "workflow", workflow: plan.workflow } };
	const command = describeCommandLine([plan.executable, ...withWorkflowPrompt(plan.args, prompt) ?? plan.args]);
	return { label, command, session: { kind: "workflow", workflow: plan.workflow, prompt } };
}

/**
 * The agent a plan starts, or null when it starts none. A multiplexer
 * always starts as a saved one: a workflow's agent request cannot name it.
 * An override names the picked agent as one, so the main process starts it
 * without reading the workflow's agent.
 */
export function startingAgent(plan: AgentPlan): StartingAgent | null {
	if (plan.source === "workflow") return workflowsOwnAgent(plan);
	const { agent, workflow } = plan;
	if (agent === null) return null;
	const command = describeAgentCommand(agent) ?? agent.command;
	if (workflow === null || plan.multiplexer === true) return { label: agent.name, command, session: { kind: "saved", name: agent.name } };
	if (plan.source === "override") {
		const prompt = sendsWorkflowPrompt(plan) ? { prompt: plan.prompt } : {};
		return { label: agent.name, command, session: { kind: "workflow", workflow, agent: agent.name, override: true, ...prompt }, ...prompt };
	}
	// Unread, the workflow may still set an agent, which then starts instead: the footer says so.
	const label = plan.unread ? `${agent.name} (or the ${workflow} workflow's agent, if it sets one)` : agent.name;
	return { label, command, session: { kind: "workflow", workflow, agent: agent.name } };
}

/**
 * Whether a mode starts the agent after its next run works:
 * `always` when that run finishes a worktree this dialog created,
 * `if-created` when only Timber's answer can say whether it creates one,
 * and `never` when it cannot create one.
 */
export type AgentStart = "always" | "if-created" | "never";

/** What one run of a mode came to, and what starts in the worktree it opened. */
export interface ModeRun {
	outcome: SubmissionOutcome;
	/** Set only when the run worked and the worktree is one this dialog created. The agent starts here. */
	created: ReportedWorktree | null;
	/** Set only when the run worked and the worktree's setup scripts are to run, in a session of their own. */
	setup: ReportedWorktree | null;
	/** The workflow the run passed, which the setup session passes again: Timber does not remember it. Null or left out for none. */
	workflow?: string | null;
	/** The toast once the sessions have started, in place of the outcome's, which must not claim they did. */
	startedToast?: string;
	/**
	 * True when the sessions start in the background and the issues board
	 * stays open (`StayOption`, issue 701): only Start work sets it.
	 */
	stay?: boolean;
}

/** A line of the footer under the Timber command: what it says, and the command that starts. */
export interface FollowUp {
	note: string;
	command: string;
}

/**
 * Whether a mode runs setup in a session after its next run works, as
 * `AgentStart` says for the agent. `if-skipped` when only Timber's answer
 * can say whether there are setup scripts it left for the app to run, and
 * `if-created` when the run may also find the worktree already there, which
 * counts as set up and gets none (see `setupOwed`).
 */
export type SetupStart = "always" | "if-created" | "if-skipped" | "never";

const SETUP_NOTES: Record<Exclude<SetupStart, "never">, string> = {
	always: "Then runs setup in a terminal in the worktree, without waiting for it:",
	"if-skipped": "Then, if Timber left setup scripts to run, runs them in a terminal in the worktree, without waiting for them:",
	"if-created": "Then, if this creates the worktree and Timber left setup scripts to run, runs them in a terminal in it, without waiting for them:",
};

/** The setup session's command, worded for the footer: with the worktree's path when it is known, and the workflow, if any. */
export function setupCommand(worktree: string | null, workflow: string | null = null): string {
	return describeTimberCommand(worktreeSetupArguments(worktree ?? WORKTREE_PLACEHOLDER, workflow ?? undefined));
}

/**
 * The notes and commands shown under the Timber command, in the order they
 * start: setup, then the agent. `waits` is whether the agent waits for setup
 * (`waitsForSetup`), or null while Timber's settings are not read.
 */
export function followUps(agent: Pick<StartingAgent, "label" | "command" | "prompt"> | null, start: AgentStart, setup: SetupStart, worktree: string | null = null, workflow: string | null = null, waits: boolean | null = null): FollowUp[] {
	const lines: FollowUp[] = [];
	if (setup !== "never") {
		lines.push({ note: SETUP_NOTES[setup], command: setupCommand(worktree, workflow) });
	}
	if (agent !== null && start !== "never") {
		const where = start === "always" ? "in the new worktree" : "in it, if this creates a worktree";
		lines.push({
			note: setup === "never" ? `Then starts ${agent.label} ${where}:` : agentAfterSetupNote(agent.label, where, waits),
			command: agent.command,
		});
		if (agent.prompt !== undefined) lines.push({ note: `Then sends the ${workflow === null ? "" : `${workflow} `}workflow's prompt to ${agent.label} once it is ready, with Enter:`, command: agent.prompt });
	}
	return lines;
}

/**
 * A toast with the agent that starts in the background after it: a sentence
 * of its own, whether the toast ends with a period or not. It does not say
 * when: an agent that waits for setup says so in a toast of its own.
 */
export function backgroundAgentToast(toast: string, agent: string): string {
	const name = `${agent.charAt(0).toUpperCase()}${agent.slice(1)}`;
	return `${toast}${toast.endsWith(".") ? "" : "."} ${name} starts in the new worktree in the background.`;
}

/**
 * Run a mode, then start setup and the agent in the worktree it opened. They
 * start without waiting, so the dialog closes at once. The agent waits for
 * setup only when Timber's agent settings say `wait_for_setup`
 * (`startSessionsIn`). A session that cannot start is shown in the
 * worktree's pane, never as a failure of the dialog: the worktree is there
 * either way. When the list does not have the worktree, so there is no pane,
 * the toast says what did not start. A run with `stay` starts them in the
 * background, and the toast also names the agent that starts.
 */
export async function runAndStart(
	store: Pick<AppStore, "startSessionsIn">,
	repository: string,
	run: () => Promise<ModeRun>,
	agent: StartingAgent | null,
): Promise<SubmissionOutcome> {
	const { outcome, created, setup, workflow = null, startedToast, stay = false } = await run();
	if (!outcome.ok) return outcome;
	const startsAgent = created !== null && agent !== null;
	const worktree = setup ?? (startsAgent ? created : null);
	if (worktree === null) return outcome;
	// Setup and the agent start in the same worktree: the one the run reported.
	if (store.startSessionsIn(repository, worktree, { setup: setup !== null, ...(workflow === null ? {} : { workflow }), agent: startsAgent ? agent.session : null }, stay ? { stay } : undefined)) {
		const toast = startedToast ?? outcome.toast;
		// In the background, the toast is all the person sees of the agent.
		return { ...outcome, toast: stay && startsAgent ? backgroundAgentToast(toast, agent.label) : toast };
	}
	const joined = [setup !== null ? "Setup" : null, startsAgent ? agent.label : null].filter(name => name !== null).join(" and ");
	const missed = `${joined.charAt(0).toUpperCase()}${joined.slice(1)}`;
	// A problem the outcome already had, such as an issue that could not be assigned, stays marked.
	return { ...outcome, toast: `${outcome.toast}. ${missed} did not start: the worktree is not in the list yet. Refresh, then start it from the worktree.` };
}

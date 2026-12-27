import { type AgentSetting, findAgent } from "./agent";
import { type ModelChoice, applyModelChoice, choiceOf } from "./agent-model";
import { type AgentRuleChoices, type AgentSignInKinds, type TakeOver, type UsedAccount, providerOf, whyAgentMayNot } from "./agent-rules";
import { type AgentId, agentById } from "./agent-registry";
import { describeCommandLine } from "./command-line";
import type { Role } from "./crews";
import { type ProgramOf, savedCommand, whySettingNotInRole } from "./dispatch-offer";
import type { FollowUpSession } from "./follow-up";
import { type LowPlan, type PlanReading, judgePlan } from "./plan-hold";
import type { PullRequestState } from "./pull-requests";
import type { TerminalSession } from "./terminal";
import { isFields } from "./timber-record";

/**
 * A worker whose agent stopped at its plan limit, and who can take over
 * (issue 1247). Pure: what "at a limit" is, which agents are offered, and
 * what is kept of a worker's switches. The work is ./worker-limit-runner.ts.
 */

/** Whether the account is used up, for the model asked for: its plan's limit, or null. */
export function usedUp(plan: PlanReading | null, model: string | null, apart: boolean, now: number): LowPlan | null {
	// Less than 1% left is none: a percent is what the clients give.
	const judged = judgePlan(plan, { model, apart, floor: 1, reserve: 0 }, now);
	return judged.state === "low" ? judged : null;
}

/** Whether an agent typed into a terminal runs in the worktree: a shell there that reports a status. */
export const typedAgentIn = (session: Pick<TerminalSession, "kind" | "path" | "state" | "status">, worktree: string): boolean =>
	session.kind === "terminal" && session.path === worktree && session.state.kind === "running" && session.status !== null;

/** Why `fallback` cannot take over from `agent`, or null. */
export function fallbackProblem(agent: string, fallback: Role, rules: { agents: readonly AgentSetting[]; programOf: ProgramOf; kinds: AgentSignInKinds }): string | null {
	const setting = findAgent(rules.agents, fallback.agent);
	if (setting === null) return `There is no agent named ${fallback.agent} in Settings, Agents.`;
	const from = findAgent(rules.agents, agent);
	const provider = (of: AgentSetting) => providerOf(agentOfSetting(of, rules.programOf), rules.kinds);
	const next = provider(setting);
	if (next === null) return `Timber cannot tell whose account ${setting.name} uses, so it cannot take over.`;
	return from !== null && provider(from) === next ? `${setting.name} is of the same provider as ${from.name}, so it cannot take over.` : null;
}

/** What may be done for a worker whose account is used up. */
export interface Stopped {
	/** It also shows a question. */
	asks: boolean;
	/** Whether the app may switch by itself, where the plan names who takes over: only an agent that said it failed, with no pull request and no question. */
	byItself: boolean;
}

export interface StopFacts {
	session: Pick<FollowUpSession, "state" | "worked" | "asks" | "block">;
	/** Its pull request's state, or null with none. */
	pull: PullRequestState | null;
	/** Whether it left a report. */
	reported: boolean;
}

/**
 * Whether a used-up account stopped this worker's agent, or null. An agent
 * that works, never worked, or says nothing did not stop at a limit, and one
 * that wrote its report and ended its turn finished. A merged or closed pull
 * request ends the work.
 */
export function stoppedBy({ session, pull, reported }: StopFacts): Stopped | null {
	const { state, worked, block } = session;
	if (!worked || state === null || state === "working" || block === "starting") return null;
	if (pull === "merged" || pull === "closed") return null;
	const asks = session.asks || state === "blocked";
	if (!asks && state !== "error" && reported) return null;
	return { asks, byItself: state === "error" && !asks && pull === null };
}

/** Who took over, or is to: a saved agent's name with its model and effort. */
export type SwitchTarget = Role;

/** An agent that worked on a worker, with whose account it ran on then. */
export interface WorkedOn extends UsedAccount {
	agent: string;
	/** The model picked for it, when it took over with one. */
	model?: string;
}

/** What is kept of a worker's switches, by its worktree's path. */
export interface SwitchRecord {
	worktree: string;
	/** The agents that worked here, in order. The one that stopped is added before it is closed, the next once it started. */
	history: WorkedOn[];
	/** A switch that began and did not finish: the app was closed, or it runs now. */
	/** `from` is the session that was closed, where the same agent takes over: its name alone would not tell a switch that happened from one that did not. */
	pending?: { to: SwitchTarget; handover: string; from?: string };
	/** What the agent that has it now was sent, kept to copy where it was not ready for it. */
	handover?: string;
	/** Why the last switch started no agent. Its handover is kept in `pending`. */
	failed?: string;
}

/** The saved agent a worker's plan now means: the one that took over last, or null with no switch that finished. */
export function takenOverBy(records: readonly SwitchRecord[] | undefined, worktree: string): string | null {
	const record = records?.find(each => each.worktree === worktree);
	if (record === undefined || record.history.length < 2) return null;
	return record.history.at(-1)!.agent;
}

/** An agent that can take over, as the card offers it. */
export interface WorkerOffer extends SwitchTarget {
	/** What would start, as one line. */
	command: string;
	/** The crew's or the plan's fallback. */
	fallback?: true;
	/** What the person should know before picking it. */
	note?: string;
}

export interface OfferSources extends AgentRuleChoices {
	agents: readonly AgentSetting[];
	programOf: ProgramOf;
	/** Whether the agent's program is there to start. */
	installed(setting: AgentSetting): boolean;
	accountFor(row: AgentSetting): string | null;
}

/** The sources of an offer: the saved agents as the settings have them, asked of the engine's own parts. No follow-up is judged here. */
export function offerSources(
	{ agents, agentSignInKinds }: Pick<OfferSources, "agents" | "agentSignInKinds">,
	{ programOf, installed, accountFor }: Pick<OfferSources, "programOf" | "installed" | "accountFor">,
): OfferSources {
	return { agents, agentSignInKinds, agentFollowUpsOff: [], programOf, installed: setting => installed(setting), accountFor: row => accountFor(row) };
}

/** What was read of one agent that may take over. */
export interface Candidate {
	setting: AgentSetting;
	choice: ModelChoice;
	/** Its plan's limit with too little left, or null when it has room or cannot be read. */
	plan: LowPlan | null;
}

/** The registry agent a saved row runs, or null. */
export function agentOfSetting(setting: AgentSetting, programOf: ProgramOf): AgentId | null {
	const command = savedCommand(setting);
	return command === null ? null : programOf(command.executable, command.arguments, command.chosen ?? null);
}

/** Whether the person's say on how it is signed in leaves whose key it uses open, as with an API key of any provider. */
export function providerUncertain(agent: AgentId | null, { agentSignInKinds }: Pick<AgentRuleChoices, "agentSignInKinds">): boolean {
	if (agent === null) return true;
	return agentById(agent).terms?.signInKinds?.find(kind => kind.id === agentSignInKinds[agent])?.ownKey === true;
}

/** Why it cannot start as chosen, or cannot hold the role, or null. */
function whyNotStarted({ setting, choice }: Candidate, sources: OfferSources): string | null {
	const command = savedCommand(setting);
	if (command === null) return `The command for ${setting.name} cannot be read.`;
	if (!sources.installed(setting)) return `${setting.name} is not installed.`;
	const { problem } = applyModelChoice(command.executable, command.arguments, command.chosen, choice);
	return problem === null ? whySettingNotInRole("implementer", setting, sources.programOf, sources.agentSignInKinds) : `${setting.name} cannot start as chosen: ${problem}.`;
}

/**
 * Why an agent may not take over, or null. A person's press is judged as
 * their pick in Dispatch is; with `byItself`, as the app's own start inside
 * the approved plan.
 */
export function whyNoTakingOver(candidate: Candidate, takesOver: Omit<TakeOver, "account">, sources: OfferSources, byItself = false): string | null {
	const { setting, plan } = candidate;
	const started = whyNotStarted(candidate, sources);
	if (started !== null) return started;
	const agent = agentOfSetting(setting, sources.programOf);
	const may = whyAgentMayNot({
		agent, name: setting.name, act: "start", by: byItself ? "app" : "dispatch", inApprovedPlan: byItself, plan,
		takesOver: { ...takesOver, account: sources.accountFor(setting) },
	}, sources);
	if (may !== null || !byItself) return may;
	const open = providerUncertain(agent, sources) || takesOver.used.some(one => one.open === true);
	return open ? "Timber cannot tell whose key one of them uses, so it asks first." : null;
}

/**
 * Why an agent may not go on with a worker whose review it did not pass
 * (issue 1245), or null. The agent the worker has now may go on with another
 * model: no second account is involved.
 */
export function whyNoStronger(candidate: Candidate, current: string, takesOver: Omit<TakeOver, "account">, sources: OfferSources): string | null {
	const { setting, plan } = candidate;
	if (setting.name !== current) return whyNoTakingOver(candidate, takesOver, sources);
	return whyNotStarted(candidate, sources)
		?? whyAgentMayNot({ agent: agentOfSetting(setting, sources.programOf), name: setting.name, act: "start", by: "dispatch", inApprovedPlan: false, plan }, sources);
}

/** An offer for an agent that may take over. */
export function offerOf({ setting, choice }: Candidate, sources: OfferSources, fallback: boolean): WorkerOffer {
	const command = savedCommand(setting)!;
	const { arguments: args } = applyModelChoice(command.executable, command.arguments, command.chosen, choice);
	const agent = agentOfSetting(setting, sources.programOf);
	const note = providerUncertain(agent, sources) ? "Timber cannot tell whose key it uses." : null;
	return { agent: setting.name, ...choiceOf(choice), command: describeCommandLine([command.executable, ...args]), ...(fallback ? { fallback: true as const } : {}), ...(note === null ? {} : { note }) };
}

/** What a saved agent runs on, as it is kept and compared. */
export function workedOn(name: string, sources: Pick<OfferSources, "agents" | "programOf" | "accountFor" | "agentSignInKinds">): WorkedOn {
	const setting = findAgent(sources.agents, name);
	const agent = setting === null ? null : agentOfSetting(setting, sources.programOf);
	const open = providerUncertain(agent, sources);
	return {
		agent: name, provider: providerOf(agent, sources.agentSignInKinds), account: setting === null ? null : sources.accountFor(setting),
		...(open ? { open: true as const } : {}),
	};
}

/** Why a worker's card shows no way to wait, or null. */
export const whyNoWait = (resetsAt: string | null) => resetsAt === null ? "Its client does not say when the limit resets, so Timber cannot wait for it." : null;

/** A worker's card as it is told: what stopped it, who can take over, and who worked on it. */
export interface WorkerLimit {
	worktree: string;
	/** What the agent that took over was sent. */
	handover?: string;
	/** The saved agents that worked on it, in order, once one took over. */
	worked: string[];
	stopped?: {
		agent: string;
		why: string;
		resetsAt: string | null;
		/** It also shows a question. */
		asks?: true;
		offers: WorkerOffer[];
		/** Why no agent can take over. */
		noOffer?: string;
		/** Why the plan's fallback did not take over by itself. */
		asksFirst?: string;
		/** The session a wait is for, and the words it would be sent, or left out with `noWait`. */
		wait?: { session: string; message: string; waiting?: true };
		noWait?: string;
	};
	/** A switch that runs now. */
	switching?: string;
	/** A switch that started no agent, or that the app was closed in the middle of. */
	unfinished?: { to: string; why: string; offers: WorkerOffer[] };
	/** An agent sleeps here, so it is woken or closed first. */
	asleep?: string;
}

export interface WorkerLimitList {
	repository: string;
	workers: WorkerLimit[];
}

/** What is sent once the limit reset, shown before the press. */
export const RESET_MESSAGE = "Your plan limit has reset. Continue the task from where you stopped.";

export const CUT_SHORT = "The app closed before it started.";

export type WorkerLimitChange =
	| { kind: "switch"; agent: string }
	| { kind: "wait" }
	/** Drop a switch that did not finish. */
	| { kind: "dismiss" };

export interface WorkerLimitRequest {
	repository: string;
	worktree: string;
	change: WorkerLimitChange;
}

export type WorkerLimitAnswer = { outcome: "done" } | { outcome: "refused"; message: string };

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

function readChange(value: unknown): WorkerLimitChange | null {
	if (!isFields(value)) return null;
	const { kind, agent } = value;
	if (kind === "wait" || kind === "dismiss") return { kind };
	return kind === "switch" && isText(agent) ? { kind, agent } : null;
}

/** A change as it crossed the bridge, its shape checked, or null. */
export function readWorkerLimitRequest(value: unknown): WorkerLimitRequest | null {
	if (!isFields(value) || !isText(value.repository) || !isText(value.worktree)) return null;
	const change = readChange(value.change);
	return change === null ? null : { repository: value.repository, worktree: value.worktree, change };
}

const textOrNull = (value: unknown) => isText(value) ? value : null;

function readWorkedOn(value: unknown): WorkedOn | null {
	if (!isFields(value) || !isText(value.agent)) return null;
	const { agent, provider, account, open, model } = value;
	return { agent, provider: textOrNull(provider), account: textOrNull(account), ...(open === true ? { open: true as const } : {}), ...(isText(model) ? { model } : {}) };
}

function readPending(value: unknown): SwitchRecord["pending"] {
	if (!isFields(value) || !isFields(value.to) || !isText(value.to.agent) || typeof value.handover !== "string") return undefined;
	const { agent, model, effort } = value.to;
	const { from } = value;
	return { to: { agent, ...(isText(model) ? { model } : {}), ...(isText(effort) ? { effort } : {}) }, handover: value.handover, ...(isText(from) ? { from } : {}) };
}

function readRecord(value: unknown): SwitchRecord | null {
	if (!isFields(value) || !isText(value.worktree) || !Array.isArray(value.history)) return null;
	const history = value.history.flatMap(entry => readWorkedOn(entry) ?? []);
	const pending = readPending(value.pending);
	const { worktree, handover, failed } = value;
	return { worktree, history, ...(pending === undefined ? {} : { pending }), ...(isText(handover) ? { handover } : {}), ...(isText(failed) ? { failed } : {}) };
}

/** A repository's switches from the settings file. One that cannot be read is dropped on its own. */
export function readSwitches(value: unknown): SwitchRecord[] {
	return Array.isArray(value) ? value.flatMap(entry => readRecord(entry) ?? []) : [];
}

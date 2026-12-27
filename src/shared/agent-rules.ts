import { AGENTS, type AgentId, type AgentRule, agentById, isAgentId } from "./agent-registry";
import type { RoleName } from "./crews";
import type { LowPlan } from "./plan-hold";

/**
 * What Timber may do by itself with each agent (issue 1227): the registry's
 * record of its provider's terms (./agent-registry.ts, `terms`), what the
 * person chose in Settings, Orchestration, and the one check that says why an
 * agent may not be started or sent a follow-up. Pure.
 */

/** How each agent whose rule differs by sign-in is signed in, as the person said: an id of its `signInKinds`. */
export type AgentSignInKinds = Readonly<Partial<Record<AgentId, string>>>;

/** The two preferences the check reads. */
export interface AgentRuleChoices {
	agentFollowUpsOff: readonly AgentId[];
	agentSignInKinds: AgentSignInKinds;
}

export interface AgentAsk {
	/** The registry's id, or null for a command no row of it knows. */
	agent: AgentId | null;
	/** The name the reason says, such as the saved agent's. */
	name: string;
	/** `role` is holding a role of a crew (issues 1229 and 1231), which a person chooses. */
	act: "start" | "follow-up" | "role";
	/** The role asked for, read only when `act` is `role`. */
	role?: RoleName;
	/**
	 * Who does it: `person` opens a session by hand, `dispatch` is a person's
	 * pick in Dispatch or its queue, which an agent that is `not-offered`
	 * gets no place in, and `app` is the orchestrator, a bot, or the app by
	 * itself.
	 */
	by: "person" | "dispatch" | "app";
	/** Whether it is part of a plan the person approved, as a bot's approval is. Read only when `by` is `app`. */
	inApprovedPlan: boolean;
	/** Whether someone other than the bot's owner asked for it in Slack (issue 1254). Read only when `by` is `app`. */
	forTeammate?: boolean;
	/** The plan limit that holds a start back (issue 1230, ./plan-hold.ts). A person who opens a session by hand is not held to it. */
	plan?: LowPlan | null;
	/** Set where the agent would take over a worker from others (issue 1247). Read only when `act` is `start`. */
	takesOver?: TakeOver;
}

/** A provider's account a worker ran on. */
export interface UsedAccount {
	provider: string | null;
	/** Which account, as the plan limits' reader tells them apart, or null when it cannot be told. */
	account: string | null;
	/** Set where its provider is not certain, as with a key of any provider. */
	open?: true;
}

export interface TakeOver {
	/** Every account the worker ran on, the one it runs on now too. */
	used: readonly UsedAccount[];
	/** The account the agent would run on, or null when it cannot be told. */
	account: string | null;
	/** Who is taken over from, a worker unless said (issue 1249). */
	of?: "orchestrator";
}

/** Whose account an agent runs on, as it is signed in, or null when it is not certain. */
export function providerOf(agent: AgentId | null, kinds: AgentSignInKinds): string | null {
	if (agent === null) return null;
	const { provider, terms } = agentById(agent);
	return terms?.signInKinds?.find(kind => kind.id === kinds[agent])?.provider ?? provider;
}

/** That a fallback never uses a second account of the same provider, or why that cannot be ruled out. */
function whyNoTakeOver({ agent, name, takesOver }: AgentAsk, { agentSignInKinds }: AgentRuleChoices): string | null {
	if (takesOver === undefined) return null;
	const provider = providerOf(agent, agentSignInKinds);
	if (provider === null) return `Timber cannot tell whose account ${name} uses, so it cannot take over.`;
	const whom = takesOver.of ?? "worker";
	if (takesOver.used.some(one => one.provider === null)) return `Timber cannot tell whose account this ${whom} uses now, so no other agent can take over.`;
	const same = takesOver.used.filter(one => one.provider === provider);
	// Going back to the very account it ran on before is no second one.
	const back = takesOver.account !== null && same.every(one => one.account === takesOver.account);
	return same.length === 0 || back ? null : `${name} would use a second account of a provider this ${whom} used already.`;
}

/** "Claude Code's Weekly limit for Fable has 6% left." */
const describeLowPlan = (name: string, { label, model, percentLeft, reserved }: LowPlan) =>
	`${name}'s ${label} limit${model === null ? "" : ` for ${model}`} has ${percentLeft}% left${reserved ? ", kept for the orchestrator" : ""}.`;

const whyPlanHolds = ({ act, name, plan }: AgentAsk) => act === "start" && plan ? describeLowPlan(name, plan) : null;

/** The rule for an agent as it is signed in, or null when no terms are recorded for it. */
export function ruleInForce(agent: AgentId | null, kinds: AgentSignInKinds): AgentRule | null {
	const terms = agent === null ? null : agentById(agent).terms;
	if (agent === null || terms === null) return null;
	return terms.signInKinds?.find(kind => kind.id === kinds[agent]) ?? terms;
}

/** That an agent may not hold a role, with its provider's reason. */
export const describeNotInRole = (name: string, role: RoleName, why: string) => `${name} cannot be the ${role}. ${why}`;

/** That Dispatch and its queue do not start an agent, with its provider's reason. */
export const describeNotDispatched = (names: string, why: string) => `Dispatch does not start ${names}. ${why}`;

/**
 * That nothing starts by itself for a teammate: a plan sign-in answers only
 * its owner (see docs/architecture.md, "Slack"). Said in the Bots view and in
 * the Slack thread, so it names nobody.
 */
export const TEAMMATE_ASKED = "Someone other than the bot's owner asked for this in Slack, so no agent starts by itself. The owner can start it in the Bots view.";

/**
 * Why the agent may not be started, or sent a follow-up, in plain words, or
 * null when it may. Every reason belongs here: what else holds an agent back
 * is added to this check, not to one of its own.
 */
export function whyAgentMayNot(ask: AgentAsk, choices: AgentRuleChoices): string | null {
	if (ask.act === "role") return whyNotInRole(ask, choices);
	const takeOver = ask.act === "start" ? whyNoTakeOver(ask, choices) : null;
	if (takeOver !== null) return takeOver;
	if (ask.by === "person") return null;
	const what = ask.act === "start" ? `start ${ask.name}` : `send ${ask.name} a follow-up`;
	const rule = ruleInForce(ask.agent, choices.agentSignInKinds);
	if (ask.by === "dispatch") return rule?.allows === "not-offered" ? describeNotDispatched(ask.name, rule.why) : whyPlanHolds(ask);
	if (rule === null) return `Timber cannot ${what} by itself. No terms are recorded for it.`;
	if (rule.allows !== "automatic") return `Timber cannot ${what} by itself. ${rule.why}`;
	if (!ask.inApprovedPlan) return `Timber can ${what} by itself only inside a plan you approve.`;
	if (ask.act === "follow-up" && choices.agentFollowUpsOff.includes(ask.agent!)) return `Automatic follow-ups for ${ask.name} are off in Settings, Orchestration.`;
	// Last, so an agent its provider holds back shows that lasting reason.
	return ask.forTeammate === true ? TEAMMATE_ASKED : whyPlanHolds(ask);
}

/**
 * A role is refused only to an agent whose rule bars it, whoever starts it:
 * never with this sign-in, or not offered for roles. One by hand, or with no
 * record, may hold a role a person starts.
 */
function whyNotInRole(ask: AgentAsk, choices: AgentRuleChoices): string | null {
	const rule = ruleInForce(ask.agent, choices.agentSignInKinds);
	return rule === null || (rule.allows !== "never" && rule.allows !== "not-offered") ? null : describeNotInRole(ask.name, ask.role!, rule.why);
}

/** The agents with follow-ups off, as saved, each once, or undefined when the value is not a list of the registry's ids. */
export function readFollowUpsOff(value: unknown): AgentId[] | undefined {
	return Array.isArray(value) && value.every(isAgentId) ? [...new Set(value)] : undefined;
}

/**
 * What is kept of a list that cannot be read whole: the ids it knows. A value
 * that is no list turns every agent off, so it never turns follow-ups back on.
 */
export function salvageFollowUpsOff(value: unknown): AgentId[] {
	return Array.isArray(value) ? [...new Set(value.filter(isAgentId))] : AGENTS.map(agent => agent.id);
}

export function sameFollowUpsOff(one: readonly AgentId[], other: readonly AgentId[]): boolean {
	return one.length === other.length && one.every(agent => other.includes(agent));
}

/**
 * The sign-ins as saved, or undefined when one of them is not a sign-in of its
 * agent. Nothing needs salvaging: not said is by hand.
 */
export function readSignInKinds(value: unknown): AgentSignInKinds | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const entries = Object.entries(value);
	const known = entries.every(([agent, kind]) => isAgentId(agent) && (agentById(agent).terms?.signInKinds?.some(one => one.id === kind) ?? false));
	return known ? Object.fromEntries(entries) as AgentSignInKinds : undefined;
}

export function sameSignInKinds(one: AgentSignInKinds, other: AgentSignInKinds): boolean {
	return AGENTS.every(agent => one[agent.id] === other[agent.id]);
}

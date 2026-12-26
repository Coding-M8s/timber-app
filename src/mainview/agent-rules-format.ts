import { AGENTS, type AgentId, type AgentRule, type AgentTerms } from "../shared/agent-registry";
import { type AgentAsk, type AgentRuleChoices, ruleInForce, whyAgentMayNot } from "../shared/agent-rules";

/**
 * What Settings, Orchestration says of each agent's provider rule (issue
 * 1227). Pure, so it is tested without a window. Whether an agent may start
 * or be followed up is the check's answer (../shared/agent-rules.ts), never
 * a rule of its own here.
 */

export const AGENT_RULES_TEXT = {
	group: "Provider rules",
	groupDescription: "What Timber may do by itself with each agent, as it orchestrates work and as your bots start agents.",
	more: "What these rules cover",
	moreText: "Opening an agent yourself works whatever its rule says. Picking it in Dispatch does too, unless the rule says not from Dispatch. The orchestrator and the roles of a crew are held back too: an agent signed in as never by itself, or not offered, cannot hold one. Timber does not change an agent's program, and never reads, stores or passes on a sign-in. An agent not listed here is by hand only.",
	signInHint: "With more than one, pick the strictest one you use.",
	notSaid: "Not said",
	noTerms: "No terms are recorded for it.",
} as const;

/** The rule in force, in a few words. */
export const AGENT_RULE_WORDS = {
	automatic: "May start and follow up by itself, inside a plan you approve",
	noFollowUps: "May start by itself inside a plan you approve. No automatic follow-ups.",
	byHand: "By hand only",
	notOffered: "By hand only, not from Dispatch",
	never: "Never by itself with this sign-in",
} as const;

export const followUpsLabel = (name: string) => `Automatic follow-ups for ${name}`;
export const signInLabel = (name: string) => `How ${name} signs in`;

export interface AgentRuleCard {
	agent: AgentId;
	name: string;
	/** Whether Timber may start it by itself, so its switch can be changed. */
	mayStart: boolean;
	/** Whether its switch shows on. */
	followUps: boolean;
	rule: string;
	why: string;
	/** The provider's page and when it was read, or null with no terms recorded. */
	source: { url: string; label: string; date: string } | null;
	/** The sign-ins to choose from and the one said, "" for none, or null when one rule covers every sign-in. */
	signIns: { chosen: string; options: readonly { id: string; label: string }[] } | null;
}

/** A page's address as it is read: without the scheme and the last slash. */
const addressWords = (url: string) => url.replace(/^https:\/\//, "").replace(/\/$/, "");

function ruleWords(mayStart: boolean, followUps: boolean, rule: AgentRule | null): string {
	if (mayStart) return followUps ? AGENT_RULE_WORDS.automatic : AGENT_RULE_WORDS.noFollowUps;
	if (rule?.allows === "not-offered") return AGENT_RULE_WORDS.notOffered;
	return rule?.allows === "never" ? AGENT_RULE_WORDS.never : AGENT_RULE_WORDS.byHand;
}

function sourceOf(terms: AgentTerms | null, rule: AgentRule | null): AgentRuleCard["source"] {
	if (terms === null || rule === null) return null;
	return { url: rule.source, label: addressWords(rule.source), date: `${terms.read ? "read" : "not read, tried"} ${terms.date}` };
}

function signInsOf(terms: AgentTerms | null, chosen = ""): AgentRuleCard["signIns"] {
	const kinds = terms?.signInKinds;
	return kinds === undefined ? null : { chosen, options: kinds.map(({ id, label }) => ({ id, label })) };
}

function cardOf({ id, name, terms }: (typeof AGENTS)[number], choices: AgentRuleChoices): AgentRuleCard {
	const rule = ruleInForce(id, choices.agentSignInKinds);
	const ask: AgentAsk = { agent: id, name, act: "start", by: "app", inApprovedPlan: true };
	const mayStart = whyAgentMayNot(ask, choices) === null;
	const followUps = mayStart && whyAgentMayNot({ ...ask, act: "follow-up" }, choices) === null;
	return {
		agent: id,
		name,
		mayStart,
		followUps,
		rule: ruleWords(mayStart, followUps, rule),
		why: rule?.why ?? AGENT_RULES_TEXT.noTerms,
		source: sourceOf(terms, rule),
		signIns: signInsOf(terms, choices.agentSignInKinds[id]),
	};
}

/** One card for each agent the app knows, in the registry's order. */
export function agentRuleCards(choices: AgentRuleChoices): AgentRuleCard[] {
	return AGENTS.map(agent => cardOf(agent, choices));
}

/** The choices with one agent's follow-ups turned on or off. */
export function withFollowUps(off: readonly AgentId[], agent: AgentId, on: boolean): AgentId[] {
	const others = off.filter(one => one !== agent);
	return on ? others : [...others, agent];
}

/** The choices with one agent's sign-in said, or unsaid with "". */
export function withSignInKind(kinds: AgentRuleChoices["agentSignInKinds"], agent: AgentId, kind: string): AgentRuleChoices["agentSignInKinds"] {
	const { [agent]: _was, ...others } = kinds;
	return kind === "" ? others : { ...others, [agent]: kind };
}

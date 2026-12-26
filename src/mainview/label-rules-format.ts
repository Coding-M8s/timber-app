import { type AgentSetting, findAgent } from "../shared/agent";
import { type AgentLocation, lookupOf } from "../shared/agent-lookup";
import { ruleFor } from "../shared/crews";
import type { ImplementerRule } from "../shared/dispatch";

/**
 * Which of the crew's label rules an issue follows in Dispatch (issue 1240),
 * and what the row says of it. Pure.
 */

/** What an issue's labels come to. */
export interface LabelMatch {
	/** The first rule whose label the issue has, or null. */
	rule: ImplementerRule | null;
	/** Why that rule's agent cannot be used, as sentences, or null. */
	why: string | null;
	/** Whether the labels could not be read while there are rules to try. */
	unread: boolean;
}

/** For what has no labels to match. */
export const NO_LABEL_MATCH: LabelMatch = { rule: null, why: null, unread: false };

export interface LabelSources {
	labelRules?: readonly ImplementerRule[] | undefined;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
}

/**
 * Why a rule's agent cannot be used, or null. While the app has not looked
 * yet, the rule stands, and the row waits.
 */
function whyUnusable({ agent, why, deleted }: ImplementerRule, { agents, locations }: LabelSources): string | null {
	if (why !== undefined) return why;
	if (deleted) return `${agent} is not saved in Settings, Agents.`;
	if (locations === null) return null;
	const saved = findAgent(agents, agent);
	if (saved === null) return `${agent} is not an agent the desktop can start.`;
	const state = lookupOf(locations, saved)?.state;
	if (state === undefined || state === "found") return null;
	return `${agent} ${state === "not-found" ? "was not found" : "cannot start"}.`;
}

/** The rule an issue follows. A later rule never takes the place of one whose agent cannot be used. */
export function matchLabelRule(labels: readonly string[] | null, sources: LabelSources): LabelMatch {
	const rules = sources.labelRules ?? [];
	const rule = ruleFor(rules, labels);
	return { rule, why: rule === null ? null : whyUnusable(rule, sources), unread: labels === null && rules.length > 0 };
}

const INSTEAD = {
	implementer: "The crew's implementer is used.",
	workflow: "The workflow's choice stands.",
	default: "The default agent is used.",
} as const;

/** What a row says of its labels, or null for nothing. `instead` is what it starts without a rule. */
export function describeLabelMatch({ rule, why, unread }: LabelMatch, instead: keyof typeof INSTEAD): string | null {
	if (unread) return "The issue's labels could not be read, so no label rule applies.";
	if (rule === null) return null;
	return why === null ? `Label "${rule.label}" chose ${rule.agent}.` : `Label "${rule.label}" asks for ${rule.agent}. ${why} ${INSTEAD[instead]}`;
}

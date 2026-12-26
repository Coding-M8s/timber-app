import { type AgentRuleChoices, whyAgentMayNot } from "./agent-rules";
import type { AgentId } from "./agent-registry";
import { PAUSED } from "./crew-plan";
import { whyOutsidePlan } from "./crew-outside-plan";
import type { SavedDispatches } from "./dispatch-queue";

/**
 * Who answers the questions workers ask with `timber crew ask` (issue 1242):
 * the setting, and the one check that says why the orchestrator may not. Pure:
 * the plan runner (./crew-plan-runner.ts) reads what it judges.
 */

export const CREW_ANSWERERS = ["both", "orchestrator", "person"] as const;
/** Who may answer. There is no value for nobody, so one is always ticked. */
export type CrewAnswerers = typeof CREW_ANSWERERS[number];

/** Which boxes of the setting are ticked. */
export const answererBoxes = (answerers: CrewAnswerers) => ({ orchestrator: answerers !== "person", person: answerers !== "orchestrator" });

/** The setting with one box changed. Unticking the only ticked one changes nothing. */
export function withAnswerer(answerers: CrewAnswerers, box: "orchestrator" | "person", ticked: boolean): CrewAnswerers {
	const boxes = { ...answererBoxes(answerers), [box]: ticked };
	if (boxes.orchestrator && boxes.person) return "both";
	if (boxes.orchestrator) return "orchestrator";
	return boxes.person ? "person" : answerers;
}

/** What the orchestrator sends in place of an answer, to leave the question to the person. */
export const PASS_WORDS = "ASK THE PERSON";

/** Whether the orchestrator's words pass the question on, answer it, or start as a pass and say more, which a worker must not get as an answer. */
export function readAnswer(text: string): "pass" | "unclear" | "answer" {
	const said = text.trim().toUpperCase();
	if (!said.startsWith(PASS_WORDS)) return "answer";
	return /^[\s.!:;,-]*$/.test(said.slice(PASS_WORDS.length)) ? "pass" : "unclear";
}

export const PERSON_ANSWERS = "Settings, Orchestration lets only the person answer workers' questions.";

export interface AnswerAsk {
	answerers: CrewAnswerers;
	saved: SavedDispatches;
	/** The asking session's worktree, by its path. */
	worktree: string;
	/** The asking session's saved agent, or null. */
	name: string | null;
	agent: AgentId | null;
	rules: AgentRuleChoices;
}

/**
 * Why the orchestrator may not answer a worker's question, or null. An answer
 * reaches the worker with nobody's key press, so it is held to the same rules
 * as a follow-up of its own.
 */
export function whyOrchestratorMayNotAnswer({ answerers, saved, worktree, name, agent, rules }: AnswerAsk): string | null {
	if (answerers === "person") return PERSON_ANSWERS;
	if (saved.crewPlan?.paused) return PAUSED;
	const outside = whyOutsidePlan(saved, worktree, name);
	if (outside !== null) return `${outside} The person answers on the card.`;
	return whyAgentMayNot({ agent, name: name ?? "this agent", act: "follow-up", by: "app", inApprovedPlan: true }, rules);
}

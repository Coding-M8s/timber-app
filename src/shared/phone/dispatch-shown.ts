import nacl from "tweetnacl";
import type { AgentSetting } from "../agent";
import { applyModelChoice } from "../agent-model";
import { type DispatchIssue, dispatchPrompt } from "../dispatch";
import { dispatchedCommand } from "../dispatch-offer";
import { raceRunsOf } from "../race";
import type { Workflow } from "../workflows";

/** The words of the command a dispatched issue starts, the model and effort chosen among them, or null when nothing would start. */
export function startedWords(issue: DispatchIssue, agents: readonly AgentSetting[], workflow: Workflow | null): string[] | null {
	const command = dispatchedCommand(issue, agents, workflow);
	return command === null ? null : [command.executable, ...applyModelChoice(command.executable, command.arguments, command.chosen, issue).arguments];
}

/**
 * What a dispatched issue starts, in short (issue 1237): a digest of the
 * agent's command with the model and effort chosen, and of the workflow's
 * prompt where an agent takes the place of the workflow's own. The phone sends
 * the digest of what it showed, and the desktop refuses the dispatch when its
 * own settings and workflows now come to another. A digest, so that the
 * largest dispatch still fits one message. A race's (issue 1324) is of the
 * tool, model, and effort of each of its attempts, which is what its `timber
 * arena new` says. Null when nothing would start, which the dispatch is
 * refused for in its own words. Pure.
 */
export function shownStart(issue: DispatchIssue, agents: readonly AgentSetting[], workflow: Workflow | null): string | null {
	if (issue.racers !== undefined) {
		const runs = raceRunsOf(issue.racers, agents);
		return runs === null ? null : digestOf(runs);
	}
	const words = startedWords(issue, agents, workflow);
	if (words === null) return null;
	return digestOf([words, issue.agent === null ? "" : dispatchPrompt(workflow)]);
}

/** A short digest of a value, which a phone sends back to say what it was shown. */
export function digestOf(value: unknown): string {
	const hash = nacl.hash(new TextEncoder().encode(JSON.stringify(value)));
	return Array.from(hash.slice(0, SHOWN_BYTES), byte => byte.toString(16).padStart(2, "0")).join("");
}

const SHOWN_BYTES = 8;

/** The length of a digest as text. */
export const SHOWN_LENGTH = SHOWN_BYTES * 2;

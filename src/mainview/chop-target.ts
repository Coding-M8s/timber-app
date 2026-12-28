import { defaultAgent, defaultAgentName, type MissingPick, whyNoDefaultAgent } from "../shared/agent-lookup";
import type { ListedChop } from "../shared/chops";
import type { TerminalSession } from "../shared/terminal";
import { type PromptTarget, promptTarget } from "./agent-sessions";
import { type ChopAction, chopAction } from "./chop-format";
import { type AppState, offeredChops, repositoryPick, selectedWorktree } from "./store/state";

/**
 * What choosing a chop does now and where a prompt goes, in words: for the
 * rows of the chop search (./run-chop-format.ts) and the chops panel's card
 * (./chops-panel-format.ts). Pure.
 */

/** Why a prompt is copied with agents saved: none was found, or the repository's default agent cannot start. Null for no such reason. */
export type CopiedFor = "none-found" | MissingPick | null;

/**
 * Why a prompt that names no agent is copied now, as the store does
 * (`runChop`), or null when it is not: it would start a new agent in the
 * selected worktree, and every saved agent was looked for and none was
 * found, or the repository's default agent cannot start.
 */
function copiedForNoAgent(state: AppState, chop: ListedChop): CopiedFor {
	const selection = selectedWorktree(state);
	if (chop.kind !== "prompt" || chop.agent !== null || selection === null) return null;
	const { agents } = state.preferences;
	const pick = repositoryPick(state, selection.repository.path);
	if (defaultAgent(agents, state.agentLocations, pick) !== null || promptTarget(state.terminals, selection.worktree.id).kind !== "new") return null;
	const why = whyNoDefaultAgent(agents, state.agentLocations, pick);
	return why === "none-found" || typeof why === "object" ? why : null;
}

/** What choosing a chop does now: with no default agent to start, a prompt that would start it is copied, as the store does. */
export function chopActionNow(state: AppState, chop: ListedChop): { action: ChopAction; copied: CopiedFor } {
	const copied = copiedForNoAgent(state, chop);
	return { action: copied !== null ? "copy" : chopAction(chop.kind, state.preferences.agents.length), copied };
}

/** The agent a prompt goes to now, as it is called: the one running there, a new one, or the one the person picks. */
export function promptAgentWords(state: AppState, chop: ListedChop): string {
	const selection = selectedWorktree(state);
	const repository = selection?.repository.path ?? offeredChops(state)?.repository;
	// The chop's agent, or the default agent: the repository's, or the first saved one found, or, while not known, whichever that turns out to be.
	const found = chop.agent ?? (repository === undefined ? null : defaultAgentName(state.preferences.agents, state.agentLocations, repositoryPick(state, repository)));
	if (selection === null) return found ?? "the first agent found";
	return targetWords(state.terminals, promptTarget(state.terminals, selection.worktree.id), found);
}

/** Why a prompt is copied rather than sent, in a few words. */
export function whyCopied(why: CopiedFor): string {
	if (why === null) return "no agent is saved";
	if (why === "none-found") return "no agent was found";
	return `${why.name} ${why.state === "unusable" ? "cannot start" : why.state === "not-saved" ? "is not saved" : "was not found"}`;
}

/** Where a prompt goes in the selected worktree: the one agent running there, a new session of `found`, or the agent the person picks. */
export function targetWords(terminals: readonly Pick<TerminalSession, "id" | "name">[], target: PromptTarget, found: string | null): string {
	switch (target.kind) {
		case "session":
			return terminals.find(session => session.id === target.session)?.name ?? found ?? "the agent running";
		case "new":
			return found === null ? "a new session of the first agent found" : `a new ${found}`;
		case "ask":
			return "the agent you pick";
	}
}

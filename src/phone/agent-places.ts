import { type PromptTarget, promptTarget, runningAgents, waitsOnPerson } from "../mainview/agent-sessions";
import type { TerminalSession } from "../shared/terminal";

/**
 * Where text for an agent goes from a phone's sheet, without React: a prompt
 * chop (./chops-view.ts) and a review's decisions (./review-send-view.ts).
 */

/** The choice of a new agent. No session id has this form. */
export const NEW_AGENT = "\0new";

/** Where a prompt would go if nobody is asked: a session's id, `NEW_AGENT`, or null when the person must choose. */
function placeOf(target: PromptTarget): string | null {
	return target.kind === "new" ? NEW_AGENT : target.kind === "session" ? target.session : null;
}

/** Where a prompt goes when its sheet opens, by the desktop's own rule (`promptTarget`). */
export const firstPlace = (sessions: readonly TerminalSession[], worktree: string): string | null => placeOf(promptTarget(sessions, worktree));

export interface PromptPlaces {
	choices: { id: string; label: string; blocked: string | null }[];
	/** The choice marked now, or null. */
	chosen: string | null;
	/** Why the prompt cannot be sent yet, or null. */
	blocker: string | null;
	/** What to know before sending to the chosen agent, or null. */
	warning: string | null;
}

export interface AgentPlacesAsked {
	sessions: readonly TerminalSession[];
	worktree: string;
	/** The choice of a new agent, or null to offer none. */
	newAgent: { label: string; blocked: string | null } | null;
	/** Why nothing can be chosen with no agent running, or null. */
	alone: string | null;
	/** Where it went by the desktop's rule when the sheet opened (`firstPlace`). */
	first: string | null;
	/** The person's own choice. */
	tapped: string | null;
	/** What to say while nothing is chosen. */
	unchosen: string;
}

/**
 * Where text for an agent can go, and where it goes now: the worktree's running
 * agents and a new one. `tapped` is the person's own choice; without one,
 * `first` holds only while the desktop's rule still gives it, so an agent that
 * starts to wait on the person, or ends, is never sent to, or replaced by
 * another, without a tap. `waiting` is the chosen agent when it waits on the person.
 */
export function agentPlaces({ sessions, worktree, newAgent, alone, first, tapped, unchosen }: AgentPlacesAsked) {
	const running = runningAgents(sessions, worktree);
	const choices = [
		...running.map(session => ({ id: session.id, label: session.name, blocked: null })),
		...(newAgent === null ? [] : [{ id: NEW_AGENT, ...newAgent }]),
	];
	const wanted = tapped ?? (first === firstPlace(sessions, worktree) ? first : null);
	const chosen = choices.find(choice => choice.id === wanted && choice.blocked === null)?.id ?? null;
	return {
		choices, chosen,
		blocker: chosen !== null ? null : running.length === 0 && alone !== null ? alone : unchosen,
		waiting: running.find(session => session.id === chosen && waitsOnPerson(session)) ?? null,
	};
}

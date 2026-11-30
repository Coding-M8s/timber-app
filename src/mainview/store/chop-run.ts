import type { MissingPick, NoDefaultAgent } from "../../shared/agent-lookup";
import type { RunChopResult } from "../../shared/chops";
import type { TerminalSession } from "../../shared/terminal";
import { promptTarget } from "../agent-sessions";

/** Where a prompt chop goes without being told: a new agent, the one running agent, or null when the person is asked. */
export function promptPlace(sessions: readonly TerminalSession[], worktree: string): { session: string | null } | null {
	const chosen = promptTarget(sessions, worktree);
	return chosen.kind === "new" ? { session: null } : chosen.kind === "session" ? { session: chosen.session } : null;
}

/** Why there is no default agent, when the prompt is copied instead of sent for it; null when the main process decides. */
export function copiedFor(why: NoDefaultAgent | null): "none-found" | MissingPick | null {
	return why === "none-found" || (why !== null && typeof why === "object") ? why : null;
}

/** The problem a run of a chop that did not start shows, and the command it ran, when there was one. */
export function chopRunProblem(result: Exclude<RunChopResult, { outcome: "opened" | "sent" | "needs-approval" }>): { message: string; command: string | null } {
	const command = (result.outcome === "not-found" || result.outcome === "failed") && result.command !== undefined ? result.command : null;
	return { message: result.message, command };
}

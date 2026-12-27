import type { TerminalSession } from "../shared/terminal";

/**
 * Ending the sessions of one worktree before Timber removes it (issue 1367).
 * Windows does not delete a folder that a running process has as its current
 * folder, so a shell left in the worktree makes the removal stop halfway.
 * Every platform ends them first, so there is one rule.
 */

/** How long one session may take to end before Done gives up on it. Closing waits a moment and then kills, so this is only reached when that hangs. */
export const END_SESSION_LIMIT_MS = 15_000;

/** What ending asks of the terminal sessions (src/bun/terminals.ts). */
export interface SessionsToEnd {
	list(): readonly Pick<TerminalSession, "id" | "name" | "repository" | "path" | "state">[];
	/** End a session, kept ones included, and answer once its shell has ended. */
	close(id: string): Promise<void>;
}

/**
 * End every session of the worktree at `path` in `repository`, all at once,
 * and wait for each to exit. Answers the names of the running sessions that
 * did not end: their close failed or took longer than `limitMs`.
 */
export async function endWorktreeSessions(terminals: SessionsToEnd, repository: string, path: string, limitMs = END_SESSION_LIMIT_MS): Promise<string[]> {
	const inside = terminals.list().filter(session => session.repository === repository && session.path === path);
	const ended = await Promise.all(inside.map(session => endedWithin(terminals.close(session.id), limitMs)));
	return inside.filter((session, index) => !ended[index] && session.state.kind === "running").map(session => session.name);
}

/** Whether `closing` ended well within `limitMs`. */
async function endedWithin(closing: Promise<void>, limitMs: number): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<false>(resolve => {
		timer = setTimeout(() => resolve(false), limitMs);
	});
	try {
		return await Promise.race([closing.then(() => true, () => false), late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The refusal when sessions did not end, so nothing was run. */
export function describeSessionsNotEnded(names: readonly string[], worktree: string): string {
	const which = names.length === 1 ? `The session ${names[0]} in ${worktree} did not end` : `These sessions in ${worktree} did not end: ${names.join(", ")}`;
	const close = names.length === 1 ? "Close it" : "Close them";
	return `${which}, and the worktree cannot be removed while a session runs in it. Nothing was run, and this preview is used up. ${close}, then remove the worktree again.`;
}

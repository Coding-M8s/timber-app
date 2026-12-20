import type { RemoveRepositoryResult } from "../model";

/**
 * Nothing runs in a repository that left the list, or in a worktree that was
 * removed (issues 458 and 914). Kept once for the desktop's phone rules
 * (src/bun/phone-handlers.ts) and the demo (src/phone/demo-engine.ts), issue
 * 1080. Browser-safe.
 */

/** The sessions a removal ends, and how one is ended. */
export interface SessionsToEnd {
	listTerminals(): Promise<readonly { id: string; repository: string; path: string }[]>;
	closeTerminal(id: string): Promise<void>;
}

/** Close every session that runs in a repository, or only in one worktree of it, one at a time. A close that fails does not stop the others. */
export async function closeSessionsOf(terminals: SessionsToEnd, repository: string, worktree?: string): Promise<void> {
	for (const session of await terminals.listTerminals()) {
		if (session.repository !== repository || (worktree !== undefined && session.path !== worktree)) continue;
		try {
			await terminals.closeTerminal(session.id);
		} catch {
			// The others still close.
		}
	}
}

/** Remove a repository from the list and end its sessions. They are never closed before, so a removal that is refused or fails ends nothing. */
export async function removeWithSessions(parts: SessionsToEnd & { removeRepository(path: string): Promise<RemoveRepositoryResult> }, path: string): Promise<RemoveRepositoryResult> {
	const result = await parts.removeRepository(path);
	if (result.outcome === "removed") await closeSessionsOf(parts, path);
	return result;
}

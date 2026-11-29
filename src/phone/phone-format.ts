import type { Repository, Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { folderName } from "../mainview/format";

/** What the phone's rows say, kept pure so it is tested without a page. */

export const worktreeName = (worktree: Worktree): string => folderName(worktree.path);

export const branchLabel = (worktree: Worktree): string => worktree.branch ?? "detached";

/** `↑n` and `↓n`, each only when not zero, and only for a branch that tracks an upstream. */
export function syncMarks(worktree: Worktree): { ahead: string | null; behind: string | null } {
	const sync = worktree.sync;
	if (sync?.kind !== "tracking") return { ahead: null, behind: null };
	return { ahead: sync.ahead > 0 ? `↑${sync.ahead}` : null, behind: sync.behind > 0 ? `↓${sync.behind}` : null };
}

/** Why a repository shows no worktrees, or null when it listed. */
export function repositoryProblem(repository: Repository): string | null {
	if (repository.failure !== null) return repository.failure;
	if (!repository.available) return "The folder is missing, or Git no longer reads it as a repository.";
	return null;
}

export const sessionKindLabel = (session: TerminalSession): "Agent" | "Shell" => session.kind === "agent" ? "Agent" : "Shell";

export const sessionsIn = (sessions: readonly TerminalSession[], worktree: Worktree): TerminalSession[] =>
	sessions.filter(session => session.worktree === worktree.id);

/** What this phone calls itself when it pairs, from its user agent. */
export function phoneName(userAgent: string): string {
	if (/iPhone/i.test(userAgent)) return "iPhone";
	if (/iPad/i.test(userAgent)) return "iPad";
	if (/Android/i.test(userAgent)) return "Android phone";
	return "Phone";
}

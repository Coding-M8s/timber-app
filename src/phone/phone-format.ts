import type { Repository, Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { folderName } from "../mainview/format";
import { type ShownStatus, type ShownStatusKind, alertStatus, describeShownStatus, hasStatusMark, urgencyRank } from "../shared/session-status";
import { type SidebarTags, type Tag, tagOf, worktreeTagId } from "../shared/worktree-tags";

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

/**
 * A session's status as the desktop shows it: the status that counts for
 * alerts (`alertStatus`, so a child that needs you counts), or null for a
 * session the desktop gives no mark, such as a plain shell (`hasStatusMark`).
 */
export function sessionStatus(session: TerminalSession): ShownStatus | null {
	return hasStatusMark(session) ? alertStatus(session).status : null;
}

/** The class that colors a status, as on the desktop: `status-working`, `status-needs-you`, and so on. */
export const statusClass = (kind: ShownStatusKind): string => `status-${kind}`;

/** A status's word on a row, as the desktop says it, without the progress, the reason, or the exit code. */
export function statusWord(status: ShownStatus): string {
	switch (status.kind) {
		case "working":
			return describeShownStatus({ kind: "working", progress: null });
		case "needs-you":
			return describeShownStatus({ kind: "needs-you", reason: null });
		case "crashed":
			return describeShownStatus({ kind: "crashed", exitCode: null, signal: null });
		default:
			return describeShownStatus(status);
	}
}

/**
 * The status a worktree's row shows: the most urgent of its sessions', in the
 * desktop's order (`urgencyRank`: needs you, crashed, error, working, done,
 * idle, then the rest). Null when none of its sessions has a status.
 */
export function worktreeStatus(sessions: readonly TerminalSession[], worktree: Worktree): ShownStatus | null {
	let best: ShownStatus | null = null;
	for (const session of sessionsIn(sessions, worktree)) {
		const status = sessionStatus(session);
		if (status !== null && (best === null || urgencyRank(status.kind) < urgencyRank(best.kind))) best = status;
	}
	return best;
}

/** What the banner above the repositories says: the session that has waited longest, its worktree, and how many more wait. */
export interface WaitingBanner {
	session: TerminalSession;
	repository: Repository;
	worktree: Worktree;
	more: number;
}

/**
 * The banner, from the waiting order (`withWaitingOrder`, oldest first):
 * only sessions whose worktree is listed count, so Open always has a
 * worktree to go to. Null when none of them needs you.
 */
export function waitingBanner(order: readonly string[], sessions: readonly TerminalSession[], repositories: readonly Repository[] | null): WaitingBanner | null {
	if (repositories === null) return null;
	const found: Omit<WaitingBanner, "more">[] = [];
	for (const id of order) {
		const session = sessions.find(each => each.id === id);
		if (session === undefined) continue;
		for (const repository of repositories) {
			const worktree = repository.worktrees.find(each => each.id === session.worktree);
			if (worktree) {
				found.push({ session, repository, worktree });
				break;
			}
		}
	}
	const [first] = found;
	return first === undefined ? null : { ...first, more: found.length - 1 };
}

/** A worktree's tag, by the saved tags and which tag each worktree has. Work when it has none. */
export function worktreeTag(tags: readonly Tag[], sidebarTags: SidebarTags, repository: Repository, worktree: Worktree): Tag {
	return tagOf(tags, worktreeTagId(sidebarTags, repository.path, worktree.path));
}

/** Where a pull to refresh starts: the touch's height, only while the list is scrolled to its top; else null. */
export function pullStart(scrollTop: number | undefined, touchY: number | undefined): number | null {
	if ((scrollTop ?? 0) > 0) return null;
	return touchY ?? null;
}

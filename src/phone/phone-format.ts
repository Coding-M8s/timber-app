import { type DiffSection, type FileChange, type FileChangeTarget, type FileChangesResult, type FileDiff, type FileDiffResult, MAX_LISTED_FILES } from "../shared/file-changes";
import type { Repository, Worktree } from "../shared/model";
import { type TerminalSession, describeTerminalExit } from "../shared/terminal";
import { describeDiffNotice, splitPath } from "../mainview/changes-format";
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

/** The `+n` and `−n` beside a file, each only when it is more than zero. A binary file has none. */
export function changeCounts(file: Pick<FileChange, "added" | "removed"> | null): { added: string | null; removed: string | null } {
	return {
		added: file?.added ? `+${file.added}` : null,
		removed: file?.removed ? `\u2212${file.removed}` : null,
	};
}

/** The list's label: "Changed · 3", or "Changed · 5,000+" when the list is cut off. */
export function changedLabel(count: number, more: boolean): string {
	return `Changed \u00b7 ${more ? `${MAX_LISTED_FILES.toLocaleString("en-US")}+` : count}`;
}

/** The label of one group of the list, such as "Staged · 2". */
export const groupLabel = (title: string, count: number): string => `${title} \u00b7 ${count}`;

/** Said at the end of a list that was cut off. */
export const MORE_CHANGED_NOTE = `Only the first ${MAX_LISTED_FILES.toLocaleString("en-US")} changed files are listed.`;

/** The phone's own line for a diff that has no lines to draw, or the desktop's title for an empty file. Null for a diff with lines or one drawn from its header lines. */
export function diffNotice(result: FileDiffResult, target: FileChangeTarget): string | null {
	if (result.outcome !== "read") return result.message;
	const { diff } = result;
	switch (diff.kind) {
		case "binary":
			return "Binary file, not shown";
		case "too-large":
			return "Too large to show";
		case "unchanged":
			return "No longer changed";
		case "text": {
			// The desktop words these from the file's kind; only that and the target's area matter here.
			const file = result.file ?? { area: target.area, kind: target.area === "untracked" ? "untracked" : "modified", path: target.path, previousPath: target.previousPath, added: null, removed: null, version: "" } satisfies FileChange;
			return describeDiffNotice(diff, file)?.title ?? null;
		}
	}
}

/** A small colored word beside a title or a file, such as `↑2` or `+3`. */
export interface Mark {
	className: string;
	text: string;
}

/** `↑n` and `↓n` of a worktree as marks. */
export function syncMarkList(worktree: Worktree): Mark[] {
	const { ahead, behind } = syncMarks(worktree);
	return [
		...(ahead !== null ? [{ className: "ahead", text: ahead }] : []),
		...(behind !== null ? [{ className: "behind", text: behind }] : []),
	];
}

/** `+n` and `\u2212n` of a file as marks. */
export function countMarks(file: Pick<FileChange, "added" | "removed"> | null): Mark[] {
	const { added, removed } = changeCounts(file);
	return [
		...(added !== null ? [{ className: "count-added", text: added }] : []),
		...(removed !== null ? [{ className: "count-removed", text: removed }] : []),
	];
}

/** A file row's name, and its folder and the path it was renamed from on one line, or null when it has neither. */
export function fileRowText(file: Pick<FileChange, "path" | "previousPath">): { name: string; detail: string | null } {
	const { name, folder } = splitPath(file.path);
	const parts = [folder, file.previousPath !== null ? `from ${file.previousPath}` : ""].filter(part => part !== "");
	return { name, detail: parts.length > 0 ? parts.join(" \u00b7 ") : null };
}

/** What the Changes tab shows from its read: the files if listed, and why not if not. */
export interface ChangesView {
	refreshing: boolean;
	problem: string | null;
	loading: boolean;
	files: FileChange[] | null;
	more: boolean;
}

export function changesView(read: { result: FileChangesResult | null; problem: string | null; reading: boolean }): ChangesView {
	const { result } = read;
	const listed = result !== null && result.outcome === "read" ? result : null;
	return {
		refreshing: read.reading && result !== null,
		problem: read.problem ?? (result !== null && result.outcome !== "read" ? result.message : null),
		loading: result === null && read.reading,
		files: listed !== null ? listed.files : null,
		more: listed !== null && listed.more,
	};
}

/** What the diff screen shows from its read. */
export interface DiffView {
	/** The file is no longer changed. */
	gone: boolean;
	counts: Mark[];
	/** The one line shown instead of the lines, when there are none. */
	notice: string | null;
	/** The notice says what went wrong. */
	failed: boolean;
	loading: boolean;
	/** The diff's lines are drawn. */
	showing: boolean;
	/** Why a re-read failed, shown above the diff that stays. */
	kept: string | null;
	role: "alert" | "status" | undefined;
	sections: DiffSection[];
}

/** The status or alert role of the one line, or none. */
const noticeRole = (failed: boolean, gone: boolean): "alert" | "status" | undefined => failed ? "alert" : gone ? "status" : undefined;

const sectionsOf = (diff: FileDiff): DiffSection[] => diff.kind === "text" ? diff.sections : [];

export function diffView(result: FileDiffResult | null, problem: string | null, target: FileChangeTarget): DiffView {
	const read = result !== null && result.outcome === "read" ? result : null;
	const resultNotice = result !== null ? diffNotice(result, target) : null;
	const showing = read !== null && resultNotice === null;
	const failed = problem !== null || (result !== null && result.outcome !== "read");
	const gone = read !== null && read.diff.kind === "unchanged";
	return {
		gone,
		counts: countMarks(read !== null ? read.file : null),
		notice: problem ?? resultNotice,
		failed,
		loading: result === null && problem === null,
		showing,
		kept: showing ? problem : null,
		role: noticeRole(failed, gone),
		sections: read !== null ? sectionsOf(read.diff) : [],
	};
}

/** How tall the pull-to-refresh strip is: fixed while refreshing, else it follows the pull. */
export const pullHeight = (refreshing: boolean, pull: number): number => refreshing ? 28 : Math.min(pull / 2, 48);

/** The words in the pull-to-refresh strip. */
export function pullLabel(refreshing: boolean, pull: number, release: number): string | null {
	if (refreshing) return "Refreshing\u2026";
	if (pull >= release) return "Release to refresh";
	return pull > 0 ? "Pull to refresh" : null;
}

/** Under a Terminal screen's name: "worktree · Agent" or "worktree · Shell". A later issue puts the live status here. */
export const terminalSubtitle = (worktree: Worktree, session: TerminalSession): string => `${worktreeName(worktree)} · ${sessionKindLabel(session)}`;

/** What the Terminal screen knows of following its session: still asking, following, or why it cannot. */
export type FollowState = { kind: "waiting" } | { kind: "following" } | { kind: "gone" } | { kind: "unsupported"; message: string } | { kind: "failed"; message: string };

/**
 * The line over a Terminal screen's pane, or null: how the session ended, the desktop's reason where terminals
 * cannot run, or why following it failed. Not connected is said by the header, and turns the keys off too.
 */
export function terminalNotice(session: TerminalSession, follow: FollowState): string | null {
	if (follow.kind === "unsupported" || follow.kind === "failed") return follow.message;
	if (session.state.kind === "exited") return `The session ended. ${describeTerminalExit(session.state)}.`;
	if (follow.kind === "gone") return "The session is no longer on the desktop.";
	return null;
}

/** Whether the keys, the field, and Stop can send anything: only to a running session that is followed, while connected or in the demo. */
export const terminalTakesInput = (session: TerminalSession, follow: FollowState, live: boolean): boolean =>
	live && session.state.kind === "running" && follow.kind === "following";

/** What the Worktree screen says after the session that was open on the phone was closed on the desktop. */
export const SESSION_CLOSED_NOTE = "The session was closed on the desktop.";

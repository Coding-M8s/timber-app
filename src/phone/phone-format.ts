import { type DiffSection, type FileChange, type FileChangeTarget, type FileChangesResult, type FileDiff, type FileDiffResult, MAX_LISTED_FILES } from "../shared/file-changes";
import type { Repository, Worktree } from "../shared/model";
import { type TerminalSession, describeTerminalExit } from "../shared/terminal";
import { describeDiffNotice, splitPath } from "../mainview/changes-format";
import { NESTED_REPOSITORY_LABEL, isNestedRepository, nestedRepositoryFolder, nestedRepositoryNoDiff } from "../shared/nested-repository";
import { folderName } from "../mainview/format";
import { fuzzy } from "../mainview/fuzzy";
import { type ShownStatus, type ShownStatusKind, alertStatus, canBeSeen, countStatuses, hasStatusMark, summaryParts } from "../shared/session-status";
import { seenIn, unseenStatuses } from "../mainview/seen-status";
import { type SidebarTags, type Tag, tagOf, worktreeTagId } from "../shared/worktree-tags";

/** What the phone's rows say, kept pure so it is tested without a page. */

export const worktreeName = (worktree: Worktree): string => folderName(worktree.path);

/** `↑n` and `↓n`, each only when not zero, and only for a branch that tracks an upstream. */
export function syncMarks(worktree: Worktree): { ahead: string | null; behind: string | null } {
	const sync = worktree.sync;
	if (sync?.kind !== "tracking") return { ahead: null, behind: null };
	return { ahead: sync.ahead > 0 ? `↑${sync.ahead}` : null, behind: sync.behind > 0 ? `↓${sync.behind}` : null };
}

/**
 * Why a repository shows no worktrees, or null when it listed. Folded, it shows no worktrees anyway, so only a
 * failure to list them is still said: a missing folder is not worth the room.
 */
export function repositoryProblem(repository: Repository, folded = false): string | null {
	if (repository.failure !== null) return repository.failure;
	if (!repository.available && !folded) return "The folder is missing, or Git no longer reads it as a repository.";
	return null;
}

export const sessionKindLabel = (session: TerminalSession): "Agent" | "Shell" => session.kind === "agent" ? "Agent" : "Shell";

export const sessionsIn = (sessions: readonly TerminalSession[], worktree: Worktree): TerminalSession[] =>
	sessions.filter(session => session.worktree === worktree.id);

/**
 * What this phone calls itself when it pairs, from its user agent. `apple` is whether it is an iPhone or iPad, since an
 * iPad's browser calls itself a Mac; `ownApp` is whether the page is its home-screen app, which pairs on its own.
 */
export function phoneName(userAgent: string, { apple, ownApp }: { apple: boolean; ownApp: boolean }): string {
	if (apple) return `${/iPhone/i.test(userAgent) ? "iPhone" : "iPad"}${ownApp ? " app" : ""}`;
	return /Android/i.test(userAgent) ? "Android phone" : "Phone";
}

/** The name a computer's Name field starts with (issue 1647), from its user agent: a browser cannot read the computer's own. */
export function computerName(userAgent: string): string {
	if (/Windows/i.test(userAgent)) return "Windows computer";
	if (/Macintosh/i.test(userAgent)) return "Mac";
	return /Linux/i.test(userAgent) && !/Android/i.test(userAgent) ? "Linux computer" : "Computer";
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

/** The state of a session's own status mark when it can be read: Done, Error, or crashed (a task that needs you is not the session's own status, and Needs you is never read). Null otherwise. */
function readableKind(session: TerminalSession): NonNullable<TerminalSession["seen"]> | null {
	if (!hasStatusMark(session)) return null;
	const counted = alertStatus(session);
	return counted.child === null && canBeSeen(counted.status.kind) ? counted.status.kind : null;
}

/** Whether a session is unread (issue 815): its own Done, Error, or crash, which the person has not seen, on the desktop or a phone. */
export function isUnread(session: TerminalSession): boolean {
	const kind = readableKind(session);
	return kind !== null && session.seen !== kind;
}

/** Whether a session's Done, Error, or crash was read, on the desktop or a phone. */
export function isRead(session: TerminalSession): boolean {
	const kind = readableKind(session);
	return kind !== null && session.seen === kind;
}

/** Whether a session runs an agent: an agent session, one with an agent typed into it, or any running one that reported a status. */
function runsAgent(session: TerminalSession): boolean {
	return session.state.kind === "running" && (session.kind === "agent" || session.typed !== undefined || session.status !== null);
}

/** What the summary above the repositories says (issue 815). */
export interface AgentsSummary {
	/** One part per kind, most urgent first, such as "1 needs you" and `needs-you`. */
	parts: { kind: ShownStatusKind; words: string }[];
	/** The counts in one line, such as "1 needs you, 2 working, 1 done". */
	words: string;
	/** The session a tap opens, the first that needs you, or null while the banner has none. */
	open: WaitingBanner | null;
	/** What a screen reader hears for the counts, with what a tap does. */
	label: string;
	/** The sessions Mark all read marks: every listed one that is unread. */
	unread: string[];
}

/**
 * The summary of the agents in every listed worktree, folded repositories
 * included: each session counted once, as the folded header counts it
 * (`unseenStatuses`), so a read Done drops out and a Done agent with a task
 * that needs you counts as needing you only. Null when the words are empty,
 * or no agent runs.
 */
export function agentsSummary(sessions: readonly TerminalSession[], repositories: readonly Repository[] | null, banner: WaitingBanner | null): AgentsSummary | null {
	if (repositories === null) return null;
	const worktrees = new Set(repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	const listed = sessions.filter(session => worktrees.has(session.worktree));
	const parts = summaryParts(countStatuses(unseenStatuses(listed, seenIn(listed))));
	if (parts.length === 0 || !listed.some(runsAgent)) return null;
	const words = parts.map(part => part.words).join(", ");
	const label = banner === null ? `Agents: ${words}.` : `Agents: ${words}. Opens ${banner.session.name} in ${worktreeName(banner.worktree)}, which needs you.`;
	return { parts, words, open: banner, label, unread: listed.filter(isUnread).map(session => session.id) };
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
export const areaLabel = (title: string, count: number): string => `${title} \u00b7 ${count}`;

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
export function fileRowText(file: Pick<FileChange, "area" | "path" | "previousPath">): { name: string; detail: string | null } {
	// A nested repository is a folder: named without Git's trailing slash, and said for what it is.
	const nested = isNestedRepository(file);
	const { name, folder } = splitPath(nested ? nestedRepositoryFolder(file.path) : file.path);
	const parts = [folder, file.previousPath !== null ? `from ${file.previousPath}` : "", nested ? NESTED_REPOSITORY_LABEL : ""].filter(part => part !== "");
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
	// Git has no diff of a folder that is a checkout of its own: the screen says what it is, whatever the engine answered.
	if (isNestedRepository(target)) {
		return { gone: false, counts: [], notice: nestedRepositoryNoDiff(target.path).text, failed: false, loading: false, showing: false, kept: null, role: "status", sections: [] };
	}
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

/** What the Worktree screen says after the session that was open on the phone was closed, on the desktop or from another phone. */
export const SESSION_CLOSED_NOTE = "The session was closed.";

/** The close sheet's title (issue 813). */
export const closeSessionTitle = (session: Pick<TerminalSession, "name">): string => `Close ${session.name}?`;

/**
 * The close sheet's one note: what closing does. A multiplexer's session is only hung up on. A Timber command's
 * session may be setup, and a session's name can be changed, so setup is not told from a rebase's resolve session:
 * both say that an agent waiting for it will not start.
 */
export function closeSessionNote(session: Pick<TerminalSession, "kind">): string {
	if (session.kind === "multiplexer") return "This closes it on the desktop. Its multiplexer sessions keep running.";
	const note = "This ends the session and its processes on the desktop.";
	return session.kind === "timber" ? `${note} An agent that waits for it will not start.` : note;
}

/** Whether the x closes the session without asking: only a session that is not running, as the desktop's Dismiss does. */
export const closesAtOnce = (session: Pick<TerminalSession, "state">): boolean => session.state.kind !== "running";

/** A session the Workspace list's search found, and the listed worktree it is in. */
export interface FoundSession {
	session: TerminalSession;
	repository: Repository;
	worktree: Worktree;
}

/**
 * The sessions of listed worktrees whose names hold the letters typed, best first (issue 1493), matched as the desktop's
 * command palette matches: in order, apart or together, whatever the case and the spaces. Null while nothing is typed.
 */
export function findSessions(sessions: readonly TerminalSession[], repositories: readonly Repository[], typed: string): FoundSession[] | null {
	const needle = typed.trim().toLowerCase().replace(/\s+/g, "");
	if (needle === "") return null;
	const places = new Map(repositories.flatMap(repository => repository.worktrees.map(worktree => [worktree.id, { repository, worktree }] as const)));
	return sessions.flatMap(session => {
		const place = places.get(session.worktree);
		const match = place === undefined ? null : fuzzy(session.name, needle);
		return place === undefined || match === null ? [] : [{ found: { session, ...place }, score: match.score }];
	}).sort((a, b) => b.score - a.score).map(each => each.found);
}

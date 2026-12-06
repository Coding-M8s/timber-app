/**
 * What a sidebar row shows of an agent's activity beside its mark (issue 559):
 * its subagents, a subagent that reviews, and the files changed this turn.
 * Each mark has its tooltip and a sentence for the row's description, so none
 * is told by its glyph or color alone. Everything here is pure.
 */
import type { ChildStatus } from "../shared/program-status";
import type { TerminalSession } from "../shared/terminal";
import { type ShownStatus, childBadge, childName, describeShownStatus, notableChildren, reviewChildren, shortMessage, shownChildStatus, summarizeStatuses, urgencyRank } from "../shared/session-status";

type Children = Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>;

/** The subagents mark: how many children are counted, the most urgent one's status, and its words. */
export interface RowSubagents {
	count: number;
	status: ShownStatus;
	/** Its tooltip: a line that sums them up, then a line for each, such as "review: needs you: approval". */
	title: string;
	/** For the row's description, such as "2 subagents running: review working; tests working". */
	sentence: string;
}

/** The review mark: the most urgent reviewing child's status, and its words. */
export interface RowReview {
	status: ShownStatus;
	/** Its tooltip, such as "Issue lookup: reviewing." then "review: working, Reading the diff". */
	title: string;
	/** For the row's description: "Reviewing" or "The review needs you". */
	sentence: string;
}

/** A child's status in lower case, as in the middle of a line: "working", "needs you: approval", "error". */
function childStateWords(child: ChildStatus): string {
	const words = describeShownStatus(shownChildStatus(child));
	return words.charAt(0).toLowerCase() + words.slice(1);
}

/** How many subagents, and how the urgent ones stand: "2 subagents running" when all work, else such as "3 subagents, 1 needs you". */
function subagentsHead(children: readonly ChildStatus[]): string {
	const count = children.length === 1 ? "1 subagent" : `${children.length} subagents`;
	const urgent = children.map(shownChildStatus).filter(status => status.kind !== "working");
	return urgent.length === 0 ? `${count} running` : `${count}, ${summarizeStatuses(urgent)}`;
}

/**
 * The subagents mark of a session named `name`: its children that run or
 * reported an error, counted as the chip counts them (`childBadge`). Null
 * when there are none. A child is called by its title, or its path without
 * one. A child record can be a background task as well as a subagent: the
 * protocol does not say which, and the row calls them all subagents.
 */
export function describeSubagents(name: string, session: Children): RowSubagents | null {
	const badge = childBadge(session);
	if (badge === null) return null;
	const children = notableChildren(session);
	const head = subagentsHead(children);
	return {
		count: badge.count,
		status: badge.status,
		title: [`${name}: ${head}.`, ...children.map(child => `${childName(child)}: ${childStateWords(child)}`)].join("\n"),
		// Apart by semicolons: a status can hold a comma, such as "working, 40%".
		sentence: `${head}: ${children.map(child => `${childName(child)} ${childStateWords(child)}`).join("; ")}`,
	};
}

/** One reviewing child's line: its name, status, and what it said, such as "review: working, Reading the diff". */
function reviewLine(child: ChildStatus): string {
	const words = `${childName(child)}: ${childStateWords(child)}`;
	return child.message === null ? words : `${words}, ${shortMessage(child.message)}`;
}

/**
 * The review mark of a session named `name`: its running children named as
 * reviewers (`reviewChildren`), in the most urgent one's status. Null when
 * none runs.
 */
export function describeReview(name: string, session: Children): RowReview | null {
	const reviewers = reviewChildren(session);
	if (reviewers.length === 0) return null;
	const status = reviewers.map(shownChildStatus).reduce((most, next) => urgencyRank(next.kind) < urgencyRank(most.kind) ? next : most);
	const waiting = status.kind === "needs-you";
	return {
		status,
		title: [waiting ? `${name}: the review needs you.` : `${name}: reviewing.`, ...reviewers.map(reviewLine)].join("\n"),
		sentence: waiting ? "The review needs you" : "Reviewing",
	};
}

/** The editing mark: how many files changed this turn, and its words. */
export interface RowEditing {
	count: number;
	title: string;
	sentence: string;
}

/** What the editing mark says, under its first line: the watcher cannot tell whose edit it is. */
export const EDITING_CAVEAT = "While an agent works, every change in the worktree counts as its edits: Timber cannot tell them from yours.";

/** The editing mark for `count` files changed this turn, or null for none. */
export function describeEditing(count: number | null): RowEditing | null {
	if (count === null || count <= 0) return null;
	const sentence = `Editing: ${count === 1 ? "1 file" : `${count} files`} changed this turn`;
	return { count, title: `${sentence}.\n${EDITING_CAVEAT}`, sentence };
}

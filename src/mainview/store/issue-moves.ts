import type { MoveSupportResult } from "../../shared/issue-moves";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import type { IssueTracker } from "../../shared/model";
import { type MoveInputs, asMoving } from "../issue-move-format";
import { learnStatuses, trackerStatuses } from "../issue-view-format";

/**
 * What the issues board keeps about moving cards (issue 631). Pure. Which
 * moves the Timber found makes is read once per board for the run; where a
 * Jira or Linear issue can move is read when a card is picked up, and kept
 * until the board is read again, since a move changes the transitions an
 * issue offers. A move shows the card in its new place while it runs.
 */
export interface BoardMoves {
	/** Which moves the Timber found makes. Undefined until read. */
	moveSupport: MoveSupportResult | undefined;
	/** Where each Jira or Linear issue can move, by `moveStatusKey`, as last read. */
	moveStatuses: Readonly<Record<string, IssueStatusesResult>>;
	/** The moves running now: the status each card goes to, by issue address. */
	moving: Readonly<Record<string, AllowedStatus>>;
	/** The line about the latest move: that it went through, or why not. */
	moveNote: { text: string; failed: boolean } | null;
	/**
	 * The statuses of each Jira or Linear board learned this run, which its
	 * Board has columns for (`trackerStatuses`). `ordered` once a read of
	 * where an issue can move gave their order. Kept across Refresh, so a
	 * column never goes away or moves after a move.
	 */
	trackerStatuses: Readonly<Partial<Record<IssueTracker, { statuses: readonly AllowedStatus[]; ordered: boolean }>>>;
}

export const noMoves = (): BoardMoves => ({ moveSupport: undefined, moveStatuses: {}, moving: {}, moveNote: null, trackerStatuses: {} });

/** Whether the board moves this tracker's issues at all: GitHub's only through a Project. */
export function movesOn(board: { trackers?: { ok: boolean; githubProject?: string | null } | undefined }, tracker: IssueTracker): boolean {
	return tracker !== "github" || (board.trackers?.ok === true && (board.trackers.githubProject ?? null) !== null);
}

/** The board with the statuses of a list learned: each new one after those known. */
export function withStatusesSeen<Board extends BoardMoves>(board: Board, tracker: IssueTracker, statuses: readonly AllowedStatus[]): Board {
	const known = board.trackerStatuses[tracker] ?? { statuses: [], ordered: false };
	return { ...board, trackerStatuses: { ...board.trackerStatuses, [tracker]: { ...known, statuses: learnStatuses(known.statuses, statuses) } } };
}

/**
 * The board with the statuses Timber said an issue can move to learned.
 * The first such read gives the order, as the tracker keeps it (Linear's
 * workflow order), ahead of those only listed before; after it, new ones
 * come after those known, so nothing shown moves.
 */
export function withStatusesRead<Board extends BoardMoves>(board: Board, tracker: IssueTracker, statuses: readonly AllowedStatus[]): Board {
	const known = board.trackerStatuses[tracker] ?? { statuses: [], ordered: false };
	const learned = known.ordered ? learnStatuses(known.statuses, statuses) : learnStatuses(statuses, known.statuses);
	return { ...board, trackerStatuses: { ...board.trackerStatuses, [tracker]: { statuses: learned, ordered: true } } };
}

/** The line after a drop that moved nothing, with why. */
export function withMoveRefused<Board extends BoardMoves>(board: Board, why: string): Board {
	return { ...board, moveNote: { text: why, failed: true } };
}

/** The reading key of which moves the Timber found makes. */
export const MOVE_SUPPORT_KEY = "move-support";

/** Where an issue's statuses are kept and read under: by tracker and key, a Jira or Linear key in upper case as Timber checks it. */
export const moveStatusKey = (tracker: IssueTracker, key: string) => `move ${tracker} ${tracker === "github" ? key : key.toUpperCase()}`;

/**
 * Whether the board reads an issue's own statuses to offer its moves: on
 * Jira and Linear always, since each issue has its own transitions; on
 * GitHub only while the Project's options were not read for the Board, and
 * only with a Project set, since Timber moves GitHub issues only there.
 */
export const needsOwnStatuses = (tracker: IssueTracker, projectStatuses: readonly AllowedStatus[] | null, githubProject: string | null) =>
	tracker !== "github" || (githubProject !== null && (projectStatuses === null || projectStatuses.length === 0));

/** What `moveChoices` needs for one issue, from what the board keeps. */
export function moveInputs(
	board: BoardMoves & { reading: readonly string[] }, tracker: IssueTracker, issue: Pick<SuggestedIssue, "key">,
	github: { repository: string | null; project: string | null }, statuses: readonly AllowedStatus[] | null,
): MoveInputs {
	const key = moveStatusKey(tracker, issue.key);
	const allowed = board.moveStatuses[key] ?? (board.reading.includes(key) ? "reading" : undefined);
	return { tracker, support: board.moveSupport, githubProject: github.project, statuses, allowed, githubRepository: github.repository };
}

/** The statuses a Board's columns stand for, and its issues move to: a GitHub Project's options, or those a Jira or Linear board learned and lists now. */
export function boardStatuses(
	board: BoardMoves & { foundStatuses: readonly AllowedStatus[] | null }, tracker: IssueTracker, listed: readonly Pick<SuggestedIssue, "status">[],
): readonly AllowedStatus[] | null {
	return tracker === "github" ? board.foundStatuses : trackerStatuses(board.trackerStatuses[tracker]?.statuses ?? [], listed);
}

/** The board after a Refresh: where issues can move is read again, and so is which moves Timber makes, unless it moves both ways, since a newer Timber may have been installed. */
export function withMovesForgotten<Board extends BoardMoves>(board: Board): Board {
	const support = board.moveSupport;
	return { ...board, moveStatuses: {}, moveSupport: support?.ok === true && support.support === "any-direction" ? support : undefined };
}

/** The issues as the board shows them while moves run: each one moving already in the status it goes to. */
export function withMovesShown(issues: readonly SuggestedIssue[], moving: Readonly<Record<string, AllowedStatus>>): SuggestedIssue[] {
	return issues.map(issue => moving[issue.url] === undefined ? issue : asMoving(issue, moving[issue.url]!));
}

/** The board with one move started: the card shows in its new place, and the line about the move before goes. */
export function withMoveStarted<Board extends BoardMoves>(board: Board, url: string, target: AllowedStatus): Board {
	return { ...board, moving: { ...board.moving, [url]: target }, moveNote: null };
}

/** The board with one move done: the card is no longer shown as moving, and the line says how it went. */
export function withMoveEnded<Board extends BoardMoves>(board: Board, url: string, note: BoardMoves["moveNote"]): Board {
	const { [url]: _done, ...moving } = board.moving;
	return { ...board, moving, moveNote: note };
}

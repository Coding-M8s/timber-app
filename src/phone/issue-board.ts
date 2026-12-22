import { messageOf } from "../shared/error-message";
import type { IssueUpdateResult } from "../shared/bots";
import { type IssueList, type IssueListRequest, type IssueListResult } from "../shared/issue-lists";
import { moveUpdate, readMove } from "../shared/issue-moves";
import type { IssuePeopleResult } from "../shared/issue-people";
import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus } from "../shared/issue-statuses";
import type { IssueTracker } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { READS_BUSY } from "../shared/phone/protocol";
import { type QuickFilters, noQuickFilters } from "../shared/quick-filters";
import { type AssigneeChoice, describeAssigned } from "../mainview/issue-assign-format";
import { issueKeyLabel } from "../mainview/issue-format";
import { describeMoved } from "../mainview/issue-move-format";
import { projectIssueKey } from "../mainview/issue-view-format";
import { listedIssues } from "../mainview/issue-board-body";
import { type IssueBoard, STATUSES_KEY, assignKey, boardKey, boardView, emptyBoard, labelRead, listsToRead, peopleKey, withAssigning, withPeople, withRead, withReading, withStatuses } from "../mainview/store/issue-board";
import { type DetailsTarget, openedPanel, withDetails } from "../mainview/store/issue-details";
import { MOVE_SUPPORT_KEY, moveStatusKey, movesOn, needsOwnStatuses, withMoveEnded, withMoveStarted, withMovesForgotten, withStatusesRead, withStatusesSeen } from "../mainview/store/issue-moves";
import { isWriteUnknown } from "./socket-engine";

/**
 * The issues board of one repository on the phone (issue 919): what was read
 * and what is chosen, with the reads that fill it. No React here, so it is
 * tested on its own. The board itself is the window's own (`IssueBoard` and
 * its functions), read in the window's order, so the two show the same of
 * the same list; what is chosen (the toggles, filters, tracker, and column)
 * is this phone's, and is never saved.
 *
 * The bridge answers "busy" past 8 reads in flight, so the board asks for one
 * thing after another, not in one burst, and asks again after that answer.
 * A connection made again is another engine: the answers of the one before
 * are dropped, and everything is read again.
 */

export interface PhoneBoard {
	board: IssueBoard;
	/** The list chosen with the toggles. Undefined until one is. */
	list: IssueList | undefined;
	quick: QuickFilters;
	/** The column chosen, by id, or null for the first with issues. */
	column: string | null;
}

export type BoardEngine = Pick<PhoneEngine, "readIssueTrackers" | "listIssues" | "readIssueStatuses" | "readMoveSupport" | "readIssueDetails" | "updateIssue" | "listIssuePeople">;

export interface PhoneIssueBoard {
	getState: () => PhoneBoard;
	subscribe: (listener: () => void) => () => void;
	/** Read the board again. While one read of it runs, the same one is answered. */
	refresh: () => Promise<void>;
	/** Read the board again after a change of its own: a read that runs already may be from before it, so it ends first. */
	readAgain: () => Promise<void>;
	pickList: (list: IssueList) => Promise<void>;
	pickTracker: (tracker: IssueTracker) => Promise<void>;
	setQuick: (quick: QuickFilters) => Promise<void>;
	pickColumn: (column: string) => void;
	openIssue: (target: DetailsTarget) => Promise<void>;
	closeIssue: () => void;
	/** Read where an issue can move, before its statuses are offered, and again after each refresh until `endMove`. */
	prepareMove: (issue: SuggestedIssue) => Promise<void>;
	/** The statuses are not offered any more. */
	endMove: () => void;
	/** Move an issue, then read the board again. Answers why it did not move, or null. */
	move: (issue: SuggestedIssue, target: AllowedStatus) => Promise<string | null>;
	/** Read who the tracker's issues can be assigned to (issue 1166), before they are offered. */
	readPeople: (tracker: IssueTracker) => Promise<void>;
	/** Assign an issue, then read the board again. Answers why it was not assigned, or null. */
	assign: (issue: SuggestedIssue, choice: AssigneeChoice) => Promise<string | null>;
}

/** The engine changed while a read ran: its answer is of another connection, and what asked for it stops. */
class Replaced extends Error {}

/** How often a read the bridge was too busy for is asked again, and how long it waits more each time. */
const BUSY_TRIES = 6;
const BUSY_WAIT_MS = 400;

const viewOf = ({ board, list }: PhoneBoard) => boardView(board, list);

export function createPhoneIssueBoard(repository: string, engine: () => BoardEngine | null, busyWait = BUSY_WAIT_MS): PhoneIssueBoard {
	let state: PhoneBoard = { board: emptyBoard(), list: undefined, quick: noQuickFilters(), column: null };
	const listeners = new Set<() => void>();
	const set = (change: Partial<PhoneBoard>) => {
		state = { ...state, ...change };
		for (const listener of listeners) listener();
	};
	const change = (changed: (board: IssueBoard) => IssueBoard) => set({ board: changed(state.board) });
	/** The engine the last refresh read, and that refresh while it runs. */
	let read: BoardEngine | null = null;
	let refreshing: Promise<void> | null = null;
	/** The list a toggle was turned to, and the one shown before: that one shows again when the new one is not set up. */
	let turned: { list: IssueList; back: IssueList } | null = null;
	/** The issue whose statuses are offered now. A refresh forgets where issues can move, so it reads that again. */
	let offered: SuggestedIssue | null = null;

	/** One read. One that fails is answered by `failed`; one of an engine replaced since stops everything that waits for it. */
	async function ask<T>(reading: (engine: BoardEngine) => Promise<T>, failed: (message: string) => T): Promise<T> {
		const asked = engine();
		if (asked === null) throw new Replaced();
		for (let attempt = 1; ; attempt += 1) {
			let answer: { ok: true; value: T } | { ok: false; message: string };
			try {
				answer = { ok: true, value: await reading(asked) };
			} catch (error) {
				answer = { ok: false, message: messageOf(error) };
			}
			if (engine() !== asked) throw new Replaced();
			if (answer.ok) return answer.value;
			if (answer.message !== READS_BUSY || attempt === BUSY_TRIES) return failed(answer.message);
			await new Promise(resolve => setTimeout(resolve, busyWait * attempt));
		}
	}

	/** Run reads that stop when the engine is replaced: the refresh that follows reads everything again. */
	const whileConnected = (reads: () => Promise<void>): Promise<void> => reads().catch((error: unknown) => {
		if (!(error instanceof Replaced)) throw error;
	});

	const listIssues = (request: Omit<IssueListRequest, "repository">) =>
		ask<IssueListResult>(from => from.listIssues({ repository, ...request }), message => ({ ok: false, unsupported: false, message }));

	/** Show the list from before a toggle was turned, when the one it was turned to turns out not to be set up. */
	function turnBack(list: IssueList): void {
		if (turned?.list !== list) return;
		const { back } = turned;
		turned = null;
		const { list: shown, hidden } = viewOf(state);
		if (state.list === list && shown !== list && !hidden.includes(back)) set({ list: back });
	}

	/** Read one list, and then what its columns need. */
	async function readList(tracker: IssueTracker, list: IssueList): Promise<void> {
		const key = boardKey(tracker, list);
		if (state.board.reading.includes(key)) return;
		change(board => withReading(board, key));
		const result = await listIssues({ tracker, list });
		const before = viewOf(state);
		change(board => withRead(board, key, { result, at: Date.now() }));
		turnBack(list);
		const after = viewOf(state);
		// The list shown changed, since this one is not set up: the one in its place is read when it never was.
		if (after.list !== null && after.list !== before.list && after.tracker === tracker && after.latest === null) return readList(tracker, after.list);
		await readColumns();
	}

	/** What the list shown needs past its issues: a Project's Status options, the statuses its columns stand for, and a label's own issues. */
	async function readColumns(): Promise<void> {
		await readProjectStatuses();
		await readMoves();
		await readLabel();
	}

	async function readProjectStatuses(): Promise<void> {
		const { board } = state;
		const view = viewOf(state);
		const { trackers } = board;
		if (view.tracker !== "github" || !trackers?.ok || trackers.githubProject === null) return;
		if ((board.statusesFresh && board.statuses !== undefined) || board.reading.includes(STATUSES_KEY)) return;
		const key = projectIssueKey(listedIssues(view), trackers.githubRepository);
		if (key === null) return;
		change(current => withReading(current, STATUSES_KEY));
		const result = await readStatuses("github", key);
		change(current => withStatuses(current, result));
	}

	const readStatuses = (tracker: IssueTracker, key: string) =>
		ask<Awaited<ReturnType<BoardEngine["readIssueStatuses"]>>>(from => from.readIssueStatuses({ repository, tracker, key }), message => ({ ok: false, unsupported: false, message }));

	/** As the window does once a list is read: learn the statuses it holds, which moves Timber makes, and, until one read gave their order, where its first issue can move. */
	async function readMoves(): Promise<void> {
		const view = viewOf(state);
		const { tracker } = view;
		const issues = listedIssues(view);
		if (tracker === null || view.good?.result.outcome !== "found" || !movesOn(state.board, tracker)) return;
		if (tracker !== "github") change(board => withStatusesSeen(board, tracker, issues.map(issue => issue.status)));
		await readMoveSupport(tracker);
		const first = tracker === "github" || state.board.trackerStatuses[tracker]?.ordered === true ? undefined : issues[0];
		if (first !== undefined) await readMoveStatuses(tracker, first.key);
	}

	async function readMoveSupport(tracker: IssueTracker): Promise<void> {
		if (state.board.moveSupport?.ok === true || state.board.reading.includes(MOVE_SUPPORT_KEY)) return;
		change(board => withReading(board, MOVE_SUPPORT_KEY));
		const result = await ask<Awaited<ReturnType<BoardEngine["readMoveSupport"]>>>(from => from.readMoveSupport(repository, tracker), message => ({ ok: false, message }));
		change(board => ({ ...board, moveSupport: result, reading: board.reading.filter(key => key !== MOVE_SUPPORT_KEY) }));
	}

	/** What Move to offers for one issue: which moves Timber makes, and its own statuses where the board's do not stand for them. */
	async function readWhereItMoves(issue: SuggestedIssue): Promise<void> {
		const { trackers, foundStatuses } = state.board;
		await readMoveSupport(issue.tracker);
		if (needsOwnStatuses(issue.tracker, foundStatuses, trackers?.ok ? trackers.githubProject : null)) await readMoveStatuses(issue.tracker, issue.key);
	}

	async function readMoveStatuses(tracker: IssueTracker, issueKey: string): Promise<void> {
		const key = moveStatusKey(tracker, issueKey);
		if (state.board.moveStatuses[key] !== undefined || state.board.reading.includes(key)) return;
		change(board => withReading(board, key));
		const result = await readStatuses(tracker, issueKey);
		change(board => {
			const answered = { ...board, moveStatuses: { ...board.moveStatuses, [key]: result }, reading: board.reading.filter(one => one !== key) };
			return tracker !== "github" && result.ok && result.outcome === "found" ? withStatusesRead(answered, tracker, result.statuses) : answered;
		});
	}

	/** The open issues carrying the chosen label, asked of the tracker when the open issues were cut off. */
	async function readLabel(again = false): Promise<void> {
		const view = viewOf(state);
		const label = labelRead(state.board, view, state.quick);
		if (label === null || view.tracker === null || label.reading || (label.latest !== null && !again)) return;
		change(board => withReading(board, label.key));
		const result = await listIssues({ tracker: view.tracker, list: "open", label: label.label });
		change(board => withRead(board, label.key, { result, at: Date.now() }));
	}

	/** Every list the board shows or offers again, one after another. */
	async function readLists(): Promise<void> {
		const { tracker } = viewOf(state);
		if (tracker === null) return;
		for (const { list } of listsToRead(state.board, state.list)) await readList(tracker, list);
		await readLabel(true);
	}

	async function readAll(): Promise<void> {
		change(board => withReading(board, "trackers"));
		const trackers = await ask<NonNullable<IssueBoard["trackers"]>>(from => from.readIssueTrackers(repository), message => ({ ok: false, message }));
		// A read that failed keeps the trackers read before, so the last list stays on screen.
		change(board => withMovesForgotten({ ...board, trackers: !trackers.ok && board.trackers?.ok ? board.trackers : trackers, statusesFresh: false, reading: board.reading.filter(key => key !== "trackers") }));
		await readLists();
		// After the lists: the desktop answers for an issue only once it listed it.
		const open = state.board.details;
		if (open !== null) await readDetails(open.target);
		if (offered !== null) await readWhereItMoves(offered);
	}

	function refresh(): Promise<void> {
		const now = engine();
		if (now === null) return Promise.resolve();
		if (refreshing !== null && read === now) return refreshing;
		// What the engine before was still reading is never answered.
		if (read !== now) change(board => ({ ...board, reading: [] }));
		read = now;
		const mine = whileConnected(readAll).finally(() => {
			if (refreshing === mine) refreshing = null;
		});
		refreshing = mine;
		return mine;
	}

	async function readDetails(target: DetailsTarget): Promise<void> {
		change(board => ({ ...board, details: openedPanel(board.details, target) }));
		const number = state.board.details!.read;
		const { tracker, key } = target;
		const result = await ask<Awaited<ReturnType<BoardEngine["readIssueDetails"]>>>(from => from.readIssueDetails({ repository, tracker, key }), message => ({ ok: false, unsupported: false, message }));
		change(board => ({ ...board, details: withDetails(board.details, number, result) }));
	}

	async function readAgain(): Promise<void> {
		await refreshing;
		await refresh();
	}

	/** People that were read stay when a later read fails (`withPeople`), so each opening may ask again. */
	async function readPeople(tracker: IssueTracker): Promise<void> {
		if (state.board.reading.includes(peopleKey(tracker))) return;
		change(board => withReading(board, peopleKey(tracker)));
		const result = await ask<IssuePeopleResult>(from => from.listIssuePeople({ repository, tracker }), message => ({ ok: false, unsupported: false, message }));
		change(board => withPeople(board, tracker, result));
	}

	async function assign(issue: SuggestedIssue, choice: AssigneeChoice): Promise<string | null> {
		const { tracker, key } = issue;
		const at = assignKey(tracker, key);
		const asked = engine();
		if (asked === null) return "Not connected to Timber.";
		if (state.board.assigning.includes(at)) return `${issueKeyLabel(tracker, key)} is being assigned.`;
		change(board => withAssigning({ ...board, moveNote: null }, at, true));
		// Only a write that was sent and got no answer may have been made: every other error comes before it.
		const result = await asked.updateIssue(repository, key, { tracker, assignee: choice.assignee })
			.catch((error: unknown): IssueUpdateResult => ({ outcome: "failed", reason: isWriteUnknown(messageOf(error)) ? "stopped" : "refused", message: messageOf(error), detail: null }));
		change(board => withAssigning(board, at, false));
		const said = describeAssigned(result, tracker, key, choice);
		// Read again whatever happened, so the row and the issue show who has it now.
		await readAgain();
		if (said.problem) return said.text;
		change(board => ({ ...board, moveNote: { text: said.text, failed: false } }));
		return null;
	}

	/** Why an issue cannot be moved now, or null. */
	function cannotMove(issue: SuggestedIssue): string | null {
		const { moveSupport, moving } = state.board;
		if (moveSupport?.ok !== true || moveSupport.support === "unsupported") return "Timber has not said which moves it makes.";
		return moving[issue.url] === undefined ? null : `${issueKeyLabel(issue.tracker, issue.key)} is being moved.`;
	}

	async function move(issue: SuggestedIssue, target: AllowedStatus): Promise<string | null> {
		const support = state.board.moveSupport;
		const asked = engine();
		const refused = cannotMove(issue);
		if (refused !== null || asked === null || support?.ok !== true) return refused ?? "Not connected to Timber.";
		change(board => withMoveStarted(board, issue.url, target));
		const result = await asked.updateIssue(repository, issue.key, moveUpdate(issue.tracker, target.name, support.support))
			.catch((error: unknown): IssueUpdateResult => ({ outcome: "failed", reason: "failed", message: messageOf(error), detail: null }));
		const outcome = readMove(result, issueKeyLabel(issue.tracker, issue.key), target.name);
		// A Timber swapped for an older one since the read: which moves it makes is read again.
		if (result.outcome === "failed" && result.reason === "unsupported") change(board => ({ ...board, moveSupport: undefined }));
		if (!outcome.moved) change(board => withMoveEnded(board, issue.url, { text: outcome.message, failed: true }));
		// Read again whatever happened: a move with no answer may have landed.
		await readAgain();
		if (!outcome.moved) return outcome.message;
		change(board => withMoveEnded(board, issue.url, { text: describeMoved(issue, target.name), failed: false }));
		return null;
	}

	return {
		getState: () => state,
		subscribe: listener => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		refresh,
		readAgain,
		async pickList(list) {
			const shown = viewOf(state).list;
			set({ list, column: null });
			const { tracker, list: now } = viewOf(state);
			turned = shown === null || shown === list ? null : { list, back: shown };
			if (tracker !== null && now === list) await whileConnected(() => readList(tracker, list));
		},
		async pickTracker(tracker) {
			set({ board: { ...state.board, picked: tracker }, column: null });
			await whileConnected(readLists);
		},
		async setQuick(quick) {
			set({ quick });
			await whileConnected(() => readLabel());
		},
		pickColumn: column => set({ column }),
		async openIssue(target) {
			change(board => ({ ...board, moveNote: null }));
			await whileConnected(() => readDetails(target));
		},
		closeIssue: () => change(board => ({ ...board, details: null })),
		prepareMove: issue => {
			offered = issue;
			return whileConnected(() => readWhereItMoves(issue));
		},
		endMove: () => {
			offered = null;
		},
		move,
		readPeople: tracker => whileConnected(() => readPeople(tracker)),
		assign,
	};
}

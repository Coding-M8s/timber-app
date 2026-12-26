import { messageOf } from "../shared/error-message";
import type { IssueUpdateResult } from "../shared/bots";
import type { IssueList } from "../shared/issue-lists";
import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus } from "../shared/issue-statuses";
import { defaultLayout } from "../shared/layout";
import type { IssueTracker } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { type QuickFilters, noQuickFilters } from "../shared/quick-filters";
import { type AssigneeChoice, describeAssigned } from "../mainview/issue-assign-format";
import { issueKeyLabel } from "../mainview/issue-format";
import { type IssueBoard, assignKey, emptyBoard } from "../mainview/store/issue-board";
import { type BoardRequests, createIssueBoardSession } from "../mainview/store/issue-board-session";
import type { DetailsTarget } from "../mainview/store/issue-details";
import { ISSUES_TEXT } from "./issue-screen-format";
import { NOT_CONNECTED, isWriteUnknown } from "./socket-engine";

/**
 * The issues board of one repository on the phone (issue 919): what was read
 * and what is chosen. No React here, so it is tested on its own. The reads
 * and changes are the window's own (`createIssueBoardSession`, issue 1289),
 * so the two show the same of the same list; what is chosen (the toggles,
 * filters, tracker, and column) is this phone's, and is never saved. The
 * phone has no custom filters, saved filters, or milestones.
 *
 * The page's engine paces the reads and asks a busy desktop again. A
 * connection made again is another engine: the answers of the one before are
 * dropped, and everything is read again.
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
	/** Read the board again. A list that is being read is not asked twice. */
	refresh: () => Promise<void>;
	/** Read the board again after a change of its own: a list read that runs already may be from before it, so it is asked once more. */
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

/** One read. The socket's engine throws what did not come; the board takes it as the read's answer. */
async function heard<T>(reading: () => Promise<T>, failed: (message: string) => T): Promise<T> {
	try {
		return await reading();
	} catch (error) {
		return failed(messageOf(error));
	}
}

const notRead = (message: string) => ({ ok: false as const, unsupported: false, message });

/** Only a write that was sent and got no answer may have been made: every other error comes before it. */
const notWritten = (message: string): IssueUpdateResult => ({ outcome: "failed", reason: isWriteUnknown(message) ? "stopped" : "refused", message, detail: null });

/** What the board asks one connection: the phone's methods only, so nothing else is ever asked, whatever the engine holds. */
function requestsOf(engine: BoardEngine): BoardRequests {
	return {
		readIssueTrackers: repository => heard(() => engine.readIssueTrackers(repository), message => ({ ok: false, message })),
		listIssues: request => heard(() => engine.listIssues(request), notRead),
		readIssueStatuses: request => heard(() => engine.readIssueStatuses(request), notRead),
		readMoveSupport: (repository, tracker) => heard(() => engine.readMoveSupport(repository, tracker), message => ({ ok: false, message })),
		readIssueDetails: request => heard(() => engine.readIssueDetails(request), notRead),
		listIssuePeople: request => heard(() => engine.listIssuePeople(request), notRead),
		updateIssue: (repository, key, update) => heard(() => engine.updateIssue(repository, key, update), notWritten),
	};
}

export function createPhoneIssueBoard(repository: string, engine: () => BoardEngine | null): PhoneIssueBoard {
	let state: PhoneBoard = { board: emptyBoard(), list: undefined, quick: noQuickFilters(), column: null };
	const listeners = new Set<() => void>();
	const set = (change: Partial<PhoneBoard>) => {
		state = { ...state, ...change };
		for (const listener of listeners) listener();
	};
	/** One for each engine, since another object means another connection. */
	const connections = new WeakMap<BoardEngine, BoardRequests>();
	/** What is chosen, kept in memory only. */
	let choices = defaultLayout();
	const session = createIssueBoardSession({
		engine: () => {
			const now = engine();
			if (now === null) return null;
			const made = connections.get(now) ?? requestsOf(now);
			connections.set(now, made);
			return made;
		},
		boards: { read: () => state.board, write: (_repository, board) => set({ board }) },
		choices: {
			read: () => choices,
			save: layout => {
				choices = layout;
				set({ list: layout.issueLists[repository] });
			},
		},
		listsFirst: true,
	});

	/** The issue whose statuses are offered now. A read of the board forgets where issues can move, so it reads that again. */
	let offered: SuggestedIssue | null = null;
	const readOffered = () => offered === null ? Promise.resolve() : session.prepareMove(repository, offered);
	const refresh = () => session.refreshBoard(repository).then(readOffered);

	async function assign(issue: SuggestedIssue, choice: AssigneeChoice): Promise<string | null> {
		const { tracker, key } = issue;
		const busy = `${issueKeyLabel(tracker, key)} is being assigned.`;
		if (engine() === null) return NOT_CONNECTED;
		if (state.board.assigning.includes(assignKey(tracker, key))) return busy;
		set({ board: { ...state.board, moveNote: null } });
		const written = await session.assignIssue(repository, issue, choice);
		if (written === null) return busy;
		// Said on the board once it was read again, so the row and the issue show who has it by then.
		await written.settled;
		const said = describeAssigned(written.result, tracker, key, choice);
		if (said.problem) return said.text;
		set({ board: { ...state.board, moveNote: { text: said.text, failed: false } } });
		return null;
	}

	/** Why an issue cannot be moved now, or null. */
	function cannotMove(issue: SuggestedIssue): string | null {
		const { moveSupport, moving } = state.board;
		if (moveSupport?.ok !== true || moveSupport.support === "unsupported") return "Timber has not said which moves it makes.";
		if (moving[issue.url] !== undefined) return `${issueKeyLabel(issue.tracker, issue.key)} is being moved.`;
		return engine() === null ? NOT_CONNECTED : null;
	}

	async function move(issue: SuggestedIssue, target: AllowedStatus): Promise<string | null> {
		const refused = cannotMove(issue);
		if (refused !== null) return refused;
		const outcome = await session.moveIssue(repository, issue, target);
		// Nothing was sent: the board shows another tracker than the issue's by now.
		if (outcome === null) return ISSUES_TEXT.gone;
		await readOffered();
		return outcome.moved ? null : outcome.message;
	}

	return {
		getState: () => state,
		subscribe: listener => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		refresh,
		readAgain() {
			session.changed(repository);
			return refresh();
		},
		pickList(list) {
			set({ column: null });
			return session.pickBoardList(repository, list);
		},
		pickTracker(tracker) {
			set({ column: null });
			return session.pickBoardTracker(repository, tracker);
		},
		setQuick(quick) {
			// Kept as typed: a layout forgets a search of only spaces.
			set({ quick });
			return session.setQuickFilters(repository, quick);
		},
		pickColumn: column => set({ column }),
		openIssue(target) {
			// What was said of another issue does not stand over this one.
			set({ board: { ...state.board, moveNote: null } });
			return session.openIssueDetails(repository, target);
		},
		closeIssue: () => session.closeIssueDetails(repository),
		prepareMove: issue => {
			offered = issue;
			return session.prepareMove(repository, issue);
		},
		endMove: () => {
			offered = null;
		},
		move,
		readPeople: tracker => session.readIssuePeople(repository, tracker, true),
		assign,
	};
}

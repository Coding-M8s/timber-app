import type { IssueUpdateResult } from "../../shared/bots";
import type { BoardFiltersResult, FilterRef } from "../../shared/board-filters";
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { IssueCreateRequest, IssueCreateResult } from "../../shared/issue-create";
import { type IssueList, type IssueListResult, issueListFailed } from "../../shared/issue-lists";
import { moveUpdate, readMove } from "../../shared/issue-moves";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import { type Layout, type PickedMilestone, chooseIssueFilters, chooseIssueList, chooseIssueMilestone, chooseQuickFilters, chooseSavedIssueFilters } from "../../shared/layout";
import type { IssueTracker } from "../../shared/model";
import { type QuickFilters, noQuickFilters } from "../../shared/quick-filters";
import type { SavedFiltersResult } from "../../shared/saved-filters";
import type { AssigneeChoice } from "../issue-assign-format";
import { type IssueFieldChange, fieldUpdate } from "../issue-fields-format";
import { issueKeyLabel } from "../issue-format";
import { describeMoved } from "../issue-move-format";
import { projectIssueKey } from "../issue-view-format";
import { DASHBOARD_KEY, FILTERS_KEY, type IssueBoard, type ListFilters, NO_FILTERS, SAVED_FILTERS_KEY, STATUSES_KEY, assignKey, boardKey, boardView, emptyBoard, fieldKey, goneFilters, goneSavedFilters, isMilestoneGone, labelRead, listsToRead, milestonesKey, peopleKey, toggledFilters, toggledSavedFilters, viewFilters, withAssigning, withChanging, withFilters, withMilestones, withPeople, withRead, withReading, withSavedFilters, withStatuses } from "./issue-board";
import { boardTracker } from "../issue-board-format";
import { type DetailsTarget, commentOutcome, openedPanel, showsIssue, showsListed, withDetails, withPosted, withPosting } from "./issue-details";
import { MOVE_SUPPORT_KEY, moveStatusKey, movesOn, needsOwnStatuses, withMoveEnded, withMoveRefused, withMoveStarted, withMovesForgotten, withStatusesRead, withStatusesSeen } from "./issue-moves";

/**
 * The issues board of every repository: the order in which it reads and
 * changes things. What it holds and shows is `./issue-board.ts`, which is
 * pure. Nothing here needs the window: the phone's board
 * (`src/phone/issue-board.ts`) runs on it too.
 *
 * A change to an issue never leaves a list as it was before (issue 1282): a
 * read of a list that runs may be from before the change, so the list is
 * asked once more after it, however many changes came in meanwhile.
 *
 * A connection made again is another engine. What the one before was still
 * reading lands nowhere, and the reads that waited for it stop. A write's
 * outcome is returned whatever engine is there by then, since it is what
 * happened to the tracker. Nothing is read by itself on a new engine: the
 * caller refreshes.
 */

/**
 * What every host asks, and what only the window does: an engine without one
 * of the latter is never asked for it, as the phone's has no custom filters,
 * saved filters, or milestones, and makes its issues itself.
 */
export type BoardRequests =
	& Pick<Engine, "readIssueTrackers" | "listIssues" | "listIssuePeople" | "readIssueStatuses" | "readMoveSupport" | "readIssueDetails" | "updateIssue">
	& Partial<Pick<Engine, "listBoardFilters" | "listSavedFilters" | "listMilestones" | "createIssue">>;

export interface IssueBoardHost {
	/** The engine to ask now, or null while there is none. A connection made again must be another object. */
	engine(): BoardRequests | null;
	/**
	 * Read the open issue only after the lists, not beside them: the desktop
	 * answers a phone for an issue only once it listed it to a phone.
	 */
	listsFirst?: boolean;
	/** The boards as shown, to read and change. */
	boards: {
		read(repository: string): IssueBoard | undefined;
		write(repository: string, board: IssueBoard): void;
	};
	/** What the person chose: the list, filters, and milestone of each board, to read and save. Saving what was read changes nothing. */
	choices: {
		read(): Layout;
		save(layout: Layout): void;
	};
}

/**
 * How one change to an issue went. It comes as soon as the tracker answered,
 * so it can be said at once; `settled` ends when the board's lists, and the
 * panel when it shows the issue, were read again.
 */
export interface IssueWrite {
	result: IssueUpdateResult;
	settled: Promise<void>;
}

/** How many repositories the dashboard reads at a time. */
export const DASHBOARD_AT_ONCE = 3;

/** One engine, and the reads of it that run now. */
interface Connection {
	engine: BoardRequests;
	/** The list reads, by repository and board key, each with the count of changes it was asked after. */
	listReads: Map<string, { changes: number; done: Promise<unknown> }>;
	trackerReads: Map<string, Promise<void>>;
	/** The refreshes still reading the trackers. Their lists are not asked yet, so a second caller waits for the same one. */
	refreshing: Map<string, Promise<void>>;
}

/** The engine was replaced while a read ran: its answer lands nowhere, and what asked for it stops. */
class Replaced extends Error {}

const NOT_CONNECTED = "Timber is not connected";

/** Where each kind of ticked filter is remembered, and where the board names the gone ones. */
const FILTER_KINDS = {
	board: { ticked: (layout: Layout) => layout.issueFilters, choose: chooseIssueFilters, gone: "goneFilters" },
	saved: { ticked: (layout: Layout) => layout.savedIssueFilters, choose: chooseSavedIssueFilters, gone: "goneSavedFilters" },
} as const;
type FilterKind = keyof typeof FILTER_KINDS;

/** A list request narrowed by these filters, naming each kind only when one is set, so an older Timber is never sent an option it lacks. */
const narrowedBy = (filters: ListFilters) => ({
	...(filters.board.length === 0 ? {} : { boardFilters: [...filters.board] }),
	...(filters.saved.length === 0 ? {} : { savedFilters: [...filters.saved] }),
	...(filters.milestone === null ? {} : { milestone: filters.milestone }),
});

const unheard = (what: string, error: unknown) => notHeard(`back about ${what}`, messageOf(error));

export function createIssueBoardSession(host: IssueBoardHost) {
	/** The repositories whose board was changed here, so their marks can be cleared when the engine is replaced. */
	const touched = new Set<string>();
	const boardOf = (repository: string): IssueBoard => host.boards.read(repository) ?? emptyBoard();
	function changeBoard(repository: string, change: (board: IssueBoard) => IssueBoard): void {
		touched.add(repository);
		host.boards.write(repository, change(boardOf(repository)));
	}
	const choices = () => host.choices.read();

	let latest: Connection | null = null;

	/** The connection to the engine there now, or null. A new engine starts with no read running. */
	function connected(): Connection | null {
		const engine = host.engine();
		if (engine === null) return null;
		if (latest?.engine === engine) return latest;
		const before = latest;
		// Set before the boards are written, so a listener that calls back finds this connection.
		const made: Connection = { engine, listReads: new Map(), trackerReads: new Map(), refreshing: new Map() };
		latest = made;
		// What the engine before was still reading is never answered, so its marks go.
		if (before !== null) for (const repository of touched) changeBoard(repository, board => ({ ...board, reading: [], details: board.details === null ? null : { ...board.details, reading: false } }));
		return made;
	}

	/** Stop what reads an engine that was replaced. */
	function check(on: Connection): void {
		if (host.engine() !== on.engine) throw new Replaced();
	}

	/** One read. An error is answered by `failed` when given, and is the caller's when not. */
	async function ask<T>(on: Connection, reading: (engine: BoardRequests) => Promise<T>, failed?: (error: unknown) => T): Promise<T> {
		check(on);
		try {
			return await reading(on.engine);
		} catch (error) {
			if (failed === undefined) throw error;
			return failed(error);
		} finally {
			// Whatever the answer or error, one of an engine replaced since is dropped.
			check(on);
		}
	}

	/** Run reads on the engine there now. With none, nothing is read; reads of one replaced since end quietly. */
	function whileConnected(reads: (on: Connection) => Promise<void>): Promise<void> {
		const on = connected();
		if (on === null) return Promise.resolve();
		return reads(on).catch((error: unknown) => {
			if (!(error instanceof Replaced)) throw error;
		});
	}

	/** Mark a read as running. */
	function markReading(on: Connection, repository: string, key: string): void {
		check(on);
		changeBoard(repository, board => withReading(board, key));
	}

	/** How many changes were made to the issues of each repository. A list asked before the latest may answer with an issue as it was. */
	const issueChanges = new Map<string, number>();
	const changesOf = (repository: string) => issueChanges.get(repository) ?? 0;
	const issuesChanged = (repository: string) => void issueChanges.set(repository, changesOf(repository) + 1);

	/** What the board of a repository shows now, with the list, the custom and saved filters, and the milestone remembered for it. */
	function boardNow(repository: string) {
		const layout = choices();
		return boardView(boardOf(repository), layout.issueLists[repository], layout.issueFilters[repository], layout.savedIssueFilters[repository], layout.issueMilestones[repository]);
	}

	/** The lists the board shows or offers now, each with its filters. */
	function listsNow(repository: string) {
		const layout = choices();
		return listsToRead(boardOf(repository), layout.issueLists[repository], layout.issueFilters[repository], layout.savedIssueFilters[repository], layout.issueMilestones[repository]);
	}

	/** The board's key of the filters shown, to tell whether they changed. */
	const shownFiltersKey = (view: ReturnType<typeof boardNow>) => boardKey("jira", "open", viewFilters(view));

	/** Untick the filters of a kind that are gone, those still ticked, and say on the board which they were. */
	function forgetGoneFilters(repository: string, kind: FilterKind, gone: readonly FilterRef[]): void {
		const ticked = FILTER_KINDS[kind].ticked(choices())[repository] ?? [];
		const left = ticked.filter(filter => !gone.some(one => one.id === filter.id));
		if (left.length === ticked.length) return;
		host.choices.save(FILTER_KINDS[kind].choose(choices(), repository, left));
		const names = ticked.filter(filter => !left.includes(filter)).map(filter => filter.name);
		changeBoard(repository, board => ({ ...board, [FILTER_KINDS[kind].gone]: names }));
	}

	/** Remember the ticked filters' names of a kind as Jira names them now, when one was renamed. */
	function renameFilters(repository: string, kind: FilterKind, named: readonly FilterRef[]): void {
		const ticked = FILTER_KINDS[kind].ticked(choices())[repository];
		if (ticked === undefined) return;
		const renamed = ticked.map(filter => named.find(one => one.id === filter.id && one.name !== filter.name) ?? filter);
		if (renamed.every((filter, index) => filter === ticked[index])) return;
		host.choices.save(FILTER_KINDS[kind].choose(choices(), repository, renamed));
	}

	/**
	 * Remember the filters a list applied by the names Timber gave them, when
	 * one was renamed. Only the filters' own reads say one is gone: a list's
	 * not-found can be the filter's, the board's, or the site's.
	 */
	function renameFromList(repository: string, result: IssueListResult): void {
		if (!result.ok || result.outcome !== "found") return;
		if (result.boardFilters !== undefined) renameFilters(repository, "board", result.boardFilters);
		if (result.savedFilters !== undefined) renameFilters(repository, "saved", result.savedFilters);
	}

	/**
	 * Read one list onto the board under `key`. While a read of it runs, no
	 * other is made: a call waits for it, and reads after it only when a change
	 * was made since it was asked. So any number of changes made during one read
	 * cause one more. Answers what it read and what the board showed just
	 * before, or null when the read it waited for is new enough.
	 */
	async function keepList(on: Connection, repository: string, key: string, reading: (engine: BoardRequests) => Promise<IssueListResult>): Promise<{ result: IssueListResult; before: ReturnType<typeof boardNow> } | null> {
		const id = JSON.stringify([repository, key]);
		const needed = changesOf(repository);
		for (let running = on.listReads.get(id); running !== undefined; running = on.listReads.get(id)) {
			// A read that failed is its own caller's to report.
			await running.done.catch(() => {});
			check(on);
			if (running.changes >= needed) return null;
		}
		check(on);
		const changes = changesOf(repository);
		const read = (async () => {
			try {
				const result = await ask(on, reading);
				const before = boardNow(repository);
				changeBoard(repository, board => withRead(board, key, { result, at: Date.now(), changes }));
				return { result, before };
			} finally {
				// Gone before anyone waiting goes on, so none of them waits for it twice.
				on.listReads.delete(id);
			}
		})();
		on.listReads.set(id, { changes, done: read });
		// Marked once the read is listed, so whoever hears of it here waits for this one.
		markReading(on, repository, key);
		return read;
	}

	/** A toggle turned to a list that turned out not to be set up goes back to the one shown before, which is remembered again. */
	function turnBack(repository: string, { tracker, list, filters, back }: { tracker: IssueTracker; list: IssueList; filters: ListFilters; back: IssueList }, before: ReturnType<typeof boardNow>): void {
		const after = boardNow(repository);
		const wasShown = before.list === list && boardKey(tracker, list, viewFilters(before)) === boardKey(tracker, list, filters);
		if (wasShown && after.list !== list && choices().issueLists[repository] === list && !after.hidden.includes(back)) host.choices.save(chooseIssueList(choices(), repository, back));
	}

	/**
	 * Read one list onto the board, narrowed by custom and saved filters when
	 * `filters` names their IDs. `back` is the list shown before a toggle was turned to
	 * this one: when this one turns out not to be set up, the board comes
	 * back to it, and it is remembered again.
	 */
	async function listOnBoard(on: Connection, repository: string, tracker: IssueTracker, list: IssueList, back: IssueList | null = null, filters: ListFilters = NO_FILTERS): Promise<void> {
		// Kept under its own tracker, list, and filters, so an answer that comes late never shows on another list.
		const key = boardKey(tracker, list, filters);
		const shown = boardNow(repository);
		// Null when a read waited for is new enough. What follows a list still runs: that
		// read may be the dashboard's, which does none of it, and each part skips what is done.
		const read = await keepList(on, repository, key, engine => engine.listIssues({ repository, list, tracker, ...narrowedBy(filters) }));
		const before = read?.before ?? shown;
		if (read !== null) renameFromList(repository, read.result);
		if (back !== null) turnBack(repository, { tracker, list, filters, back }, before);
		await readShownWhenChanged(on, repository, tracker, before);
		await statusesOnBoard(on, repository);
		await movesOnBoard(on, repository);
		await labelOnBoard(on, repository);
	}

	/**
	 * Read the open issues carrying the chosen label onto the board, when
	 * the board asks the tracker about it (`labelRead`) and it was never
	 * read, or `again`, as on Refresh.
	 */
	async function labelOnBoard(on: Connection, repository: string, again = false): Promise<void> {
		const view = boardNow(repository);
		const { tracker } = view;
		const read = labelRead(boardOf(repository), view, choices().quickFilters[repository] ?? noQuickFilters());
		if (read === null || tracker === null || (!again && (read.reading || read.latest !== null))) return;
		await keepList(on, repository, read.key, engine => engine.listIssues({ repository, list: "open", tracker, label: read.label, ...narrowedBy(viewFilters(view)) }));
	}

	/**
	 * Read the GitHub Project's Status options onto the board, once per
	 * Refresh, when the list shown carries Project statuses: they are the
	 * Board's columns. They are read from the details of an issue of this
	 * repository on the Project (`projectIssueKey`); with none, nothing is
	 * read and the Board shows Open and Done.
	 */
	async function statusesOnBoard(on: Connection, repository: string, shown: Pick<ReturnType<typeof boardNow>, "tracker" | "good"> = boardNow(repository)): Promise<void> {
		const board = boardOf(repository);
		const { tracker, good } = shown;
		const trackers = board.trackers;
		if (tracker !== "github" || !trackers?.ok || trackers.githubProject === null || good?.result.outcome !== "found") return;
		if ((board.statusesFresh && board.statuses !== undefined) || board.reading.includes(STATUSES_KEY)) return;
		const key = projectIssueKey(good.result.issues, trackers.githubRepository);
		if (key === null) return;
		markReading(on, repository, STATUSES_KEY);
		const result = await ask<IssueStatusesResult>(on, engine => engine.readIssueStatuses({ repository, tracker, key }), error => ({ ok: false, unsupported: false, message: unheard("the Project's statuses", error) }));
		changeBoard(repository, current => withStatuses(current, result));
	}

	/**
	 * The list shown changed: a list that turned out not to be set up leaves,
	 * a sprint set up again brings both sprint lists back, or custom filters
	 * that are gone or no longer offered leave. The new one is read when it
	 * never was, or when its own answer still says it is not set up.
	 */
	async function readShownWhenChanged(on: Connection, repository: string, tracker: IssueTracker, before: ReturnType<typeof boardNow>): Promise<void> {
		const after = boardNow(repository);
		const stale = after.latest === null || (after.latest.result.ok && after.latest.result.outcome === "failed" && after.latest.result.reason === "not-configured");
		const changed = after.list !== before.list || shownFiltersKey(after) !== shownFiltersKey(before);
		if (after.list !== null && changed && after.tracker === tracker && stale) {
			await listOnBoard(on, repository, after.tracker, after.list, null, viewFilters(after));
		}
	}

	/**
	 * Read the Jira board's custom filters onto the board. A ticked filter
	 * that is not among them is gone. With `follow`, a list shown that
	 * changed is read at once; without, the caller reads it.
	 */
	async function filtersOnBoard(on: Connection, repository: string, tracker: IssueTracker, follow = true): Promise<void> {
		if (tracker !== "jira" || on.engine.listBoardFilters === undefined || boardOf(repository).reading.includes(FILTERS_KEY)) return;
		markReading(on, repository, FILTERS_KEY);
		const result = await ask(on, engine => engine.listBoardFilters!({ repository, tracker }));
		const before = boardNow(repository);
		changeBoard(repository, board => withFilters(board, result));
		const ticked = choices().issueFilters[repository] ?? [];
		forgetGoneFilters(repository, "board", goneFilters(boardOf(repository), ticked));
		if (result.ok && result.outcome === "found") renameFilters(repository, "board", result.filters);
		if (follow) await readShownWhenChanged(on, repository, tracker, before);
	}

	/**
	 * Whether to read the saved filters now: not while a read is under way,
	 * and, after an unsupported answer, only when this round's custom
	 * filters read (`boardRead`) did not say unsupported too.
	 */
	async function savedFiltersWanted(repository: string, boardRead: Promise<void>): Promise<boolean> {
		const older = (result: BoardFiltersResult | SavedFiltersResult | undefined) => result !== undefined && !result.ok && result.unsupported;
		const busy = () => boardOf(repository).reading.includes(SAVED_FILTERS_KEY);
		if (busy()) return false;
		if (!older(boardOf(repository).savedFilters)) return true;
		await boardRead;
		return !older(boardOf(repository).filters) && !busy();
	}

	/**
	 * Read the saved Jira filters onto the board. A ticked one that is not
	 * in a whole list is gone. A Timber that answered it cannot list them,
	 * and cannot list custom filters either, is 0.4.0 or older, whose
	 * `filters` asks Jira for an older list the board cannot use: it is not
	 * asked again while both answers stand. That is decided once this
	 * round's custom filters (`boardRead`) answered, so a Timber updated
	 * since shows its saved filters on the first Refresh. `follow` as for
	 * `filtersOnBoard`.
	 */
	async function savedFiltersOnBoard(on: Connection, repository: string, tracker: IssueTracker, boardRead: Promise<void>, follow = true): Promise<void> {
		if (tracker !== "jira" || on.engine.listSavedFilters === undefined || !(await savedFiltersWanted(repository, boardRead))) return;
		markReading(on, repository, SAVED_FILTERS_KEY);
		const result = await ask(on, engine => engine.listSavedFilters!({ repository, tracker }));
		const before = boardNow(repository);
		changeBoard(repository, current => withSavedFilters(current, result));
		const ticked = choices().savedIssueFilters[repository] ?? [];
		forgetGoneFilters(repository, "saved", goneSavedFilters(boardOf(repository), ticked));
		if (result.ok && result.outcome === "found") renameFilters(repository, "saved", result.filters);
		if (follow) await readShownWhenChanged(on, repository, tracker, before);
	}

	/**
	 * Remember the picked milestone as its tracker names it now, or forget
	 * it, with a hint naming it, when it is no longer open. True when it was
	 * forgotten.
	 */
	function followPickedMilestone(repository: string, tracker: IssueTracker): boolean {
		const picked = choices().issueMilestones[repository];
		if (picked === undefined || picked.tracker !== tracker) return false;
		const board = boardOf(repository);
		if (isMilestoneGone(board, picked)) {
			host.choices.save(chooseIssueMilestone(choices(), repository, null));
			changeBoard(repository, current => ({ ...current, goneMilestone: picked.name }));
			return true;
		}
		const named = board.foundMilestones[tracker]?.find(one => one.id === picked.id);
		if (named !== undefined && named.name !== picked.name) host.choices.save(chooseIssueMilestone(choices(), repository, { ...picked, name: named.name }));
		return false;
	}

	/**
	 * Read a tracker's open milestones onto the board. A picked one that is
	 * not in a whole list is gone. `follow` as for `filtersOnBoard`.
	 */
	async function milestonesOnBoard(on: Connection, repository: string, tracker: IssueTracker, follow = true): Promise<void> {
		if (on.engine.listMilestones === undefined || boardOf(repository).reading.includes(milestonesKey(tracker))) return;
		markReading(on, repository, milestonesKey(tracker));
		const result = await ask(on, engine => engine.listMilestones!({ repository, tracker }));
		const before = boardNow(repository);
		changeBoard(repository, board => withMilestones(board, tracker, result));
		const gone = followPickedMilestone(repository, tracker);
		if (!follow) return;
		const after = boardNow(repository);
		// A list kept from before the pick is not fresh: the list is read again without it.
		if (gone && after.tracker === tracker && after.list !== null) await listOnBoard(on, repository, tracker, after.list, null, viewFilters(after));
		else await readShownWhenChanged(on, repository, tracker, before);
	}

	/**
	 * Read every list the board shows now, the tracker's milestones, and the
	 * custom and saved filters on a Jira board. Ticked filters of a kind apply only once that kind
	 * was read this run, so when either kind has ticks and was never read,
	 * both reads are awaited first, and the list is read after both, not as
	 * each lands: a Timber without them, or a filter gone, never shows a
	 * failed list on the way, and the list is read once, with every option.
	 */
	async function readBoardLists(on: Connection, repository: string): Promise<void> {
		const tracker = boardNow(repository).tracker;
		if (tracker === null) return;
		const board = boardOf(repository);
		const layout = choices();
		const unread = (result: unknown, ticked: readonly FilterRef[] | undefined) => result === undefined && (ticked?.length ?? 0) > 0;
		// A milestone picked on this tracker applies once its milestones were read, so the list waits for them too.
		const milestoneUnread = layout.issueMilestones[repository]?.tracker === tracker && board.milestones[tracker] === undefined;
		const first = milestoneUnread || (tracker === "jira" && (unread(board.filters, layout.issueFilters[repository]) || unread(board.savedFilters, layout.savedIssueFilters[repository])));
		const started = Date.now();
		const changes = changesOf(repository);
		const boardRead = filtersOnBoard(on, repository, tracker, !first);
		const filters = Promise.all([boardRead, savedFiltersOnBoard(on, repository, tracker, boardRead, !first), milestonesOnBoard(on, repository, tracker, !first)]);
		if (first) await filters;
		if (boardNow(repository).tracker !== tracker) return;
		// The filters reads already read the list they narrowed, when the ticks applied then.
		const readSince = (read: { list: IssueList; filters: ListFilters }) => {
			const kept = boardOf(repository).latest[boardKey(tracker, read.list, read.filters)];
			// One that landed since may still have been asked before a change.
			return kept !== undefined && kept.at >= started && (kept.changes ?? 0) >= changes;
		};
		const reads = listsNow(repository).filter(read => !first || !readSince(read));
		await Promise.all([filters, ...reads.map(read => listOnBoard(on, repository, tracker, read.list, null, read.filters))]);
		await labelOnBoard(on, repository, true);
		await panelListOnBoard(on, repository);
	}

	/** Read a list with no filters, one the board may not show. An engine that does not answer is that list's failure. */
	async function plainOnBoard(on: Connection, repository: string, tracker: IssueTracker, list: "open" | "sprint"): Promise<void> {
		await keepList(on, repository, boardKey(tracker, list), engine => engine.listIssues({ repository, list, tracker }).catch((error: unknown) => issueListFailed(unheard(`the ${list === "open" ? "open issues" : "sprint"}`, error))));
	}

	/**
	 * The panel's issue may be one the list shown leaves out, as one opened
	 * from the dashboard can be. The panel then takes what it offers from the
	 * open issues, so they are read again with the list.
	 */
	async function panelListOnBoard(on: Connection, repository: string): Promise<void> {
		const { details, good } = boardOf(repository);
		if (details === null) return;
		const holds = (result: IssueListResult | undefined) => result?.ok === true && result.outcome === "found" && result.issues.some(issue => showsListed(details, issue));
		const { tracker } = details.target;
		if (holds(boardNow(repository).good?.result) || !holds(good[boardKey(tracker, "open")]?.result)) return;
		await plainOnBoard(on, repository, tracker, "open");
	}

	/**
	 * What the dashboard shows of one repository: its trackers, the open issues,
	 * and the statuses, which say which of them are in progress. Timber's GitHub
	 * open list carries no Project Status, so with a Project the sprint is read
	 * too: it does.
	 */
	async function dashboardOnBoard(on: Connection, repository: string): Promise<void> {
		await trackersOnBoard(on, repository);
		const { trackers, picked } = boardOf(repository);
		const tracker = boardTracker(trackers, picked);
		if (tracker === null) return;
		changeBoard(repository, board => ({ ...board, statusesFresh: false }));
		await plainOnBoard(on, repository, tracker, "open");
		if (tracker !== "github" || !trackers?.ok || trackers.githubProject === null) return;
		await plainOnBoard(on, repository, tracker, "sprint");
		await statusesOnBoard(on, repository, { tracker, good: boardOf(repository).good[boardKey(tracker, "sprint")] ?? null });
	}

	/** The repositories the dashboard still has to read, and those it reads now. One queue, so no two openings read more at once. */
	const waiting = new Set<string>();
	const reading = new Set<string>();
	const marked = (repository: string, mark: boolean) => changeBoard(repository, board => {
		const others = board.reading.filter(key => key !== DASHBOARD_KEY);
		return { ...board, reading: mark ? [...others, DASHBOARD_KEY] : others };
	});

	function readWaiting(): void {
		for (const repository of waiting) {
			if (reading.size >= DASHBOARD_AT_ONCE) return;
			if (reading.has(repository)) continue;
			waiting.delete(repository);
			reading.add(repository);
			void whileConnected(on => dashboardOnBoard(on, repository)).finally(() => {
				reading.delete(repository);
				if (!waiting.has(repository)) marked(repository, false);
				readWaiting();
			});
		}
	}

	/** Read the dashboard's repositories, a few at a time. One being read already is read once more after. */
	function readDashboard(repositories: readonly string[]): void {
		if (connected() === null) return;
		for (const repository of repositories) {
			waiting.add(repository);
			marked(repository, true);
		}
		readWaiting();
	}

	/** Read the list shown, under the filters chosen now. */
	async function readShown(on: Connection, repository: string): Promise<void> {
		const view = boardNow(repository);
		if (view.tracker !== null && view.list !== null) await listOnBoard(on, repository, view.tracker, view.list, null, viewFilters(view));
	}

	/** After a tick: the gone hints go, and the list shown is read under the filters ticked now. */
	function readTicked(repository: string): Promise<void> {
		const board = boardOf(repository);
		if (board.goneFilters.length > 0 || board.goneSavedFilters.length > 0) changeBoard(repository, current => ({ ...current, goneFilters: [], goneSavedFilters: [] }));
		return whileConnected(on => readShown(on, repository));
	}

	// The Dispatch dialog and the issues board may ask at once: both then wait for the one read.
	function trackersOnBoard(on: Connection, repository: string): Promise<void> {
		const running = on.trackerReads.get(repository) ?? readTrackersOnBoard(on, repository).finally(() => on.trackerReads.delete(repository));
		on.trackerReads.set(repository, running);
		return running;
	}

	async function readTrackersOnBoard(on: Connection, repository: string): Promise<void> {
		markReading(on, repository, "trackers");
		const trackers = await ask(on, engine => engine.readIssueTrackers(repository), error => ({ ok: false as const, message: unheard("the issue trackers", error) }));
		// A read that failed keeps the trackers read before, so the last list stays on screen.
		changeBoard(repository, board => ({ ...board, trackers: !trackers.ok && board.trackers?.ok ? board.trackers : trackers, reading: board.reading.filter(key => key !== "trackers") }));
	}

	function refreshOn(on: Connection, repository: string): Promise<void> {
		const running = on.refreshing.get(repository);
		if (running !== undefined) return running;
		const refresh = trackersOnBoard(on, repository)
			.finally(() => on.refreshing.delete(repository))
			.then(() => readRefreshedBoard(on, repository));
		on.refreshing.set(repository, refresh);
		return refresh;
	}

	/** What a Refresh reads once it knows the trackers. */
	async function readRefreshedBoard(on: Connection, repository: string): Promise<void> {
		// The Project's statuses are read again with the next list.
		changeBoard(repository, board => withMovesForgotten({ ...board, statusesFresh: false }));
		const { people } = boardOf(repository);
		// People read before are read again; the others wait until a menu asks for them.
		const peopleReads = (Object.keys(people) as IssueTracker[]).map(tracker => peopleOnBoard(on, repository, tracker, true));
		await Promise.all([readListsAndPanel(on, repository, () => boardOf(repository).details?.target ?? null), ...peopleReads]);
	}

	/**
	 * Read the board's lists, and the panel's issue when `panel` names one: at
	 * once, or the issue after the lists, as `listsFirst` asks. It is asked
	 * which one only then, so a panel closed meanwhile stays closed.
	 */
	async function readListsAndPanel(on: Connection, repository: string, panel: () => DetailsTarget | null): Promise<void> {
		const lists = readBoardLists(on, repository);
		if (host.listsFirst) await lists;
		const target = panel();
		await Promise.all([lists, target === null ? null : detailsOnBoard(on, repository, target)]);
	}

	const refreshBoard = (repository: string) => whileConnected(on => refreshOn(on, repository));

	/** Open an issue on a board that opens now: the panel names it at once, and the Refresh that follows reads its details. */
	function openBoardIssue(repository: string, target: DetailsTarget): Promise<void> {
		changeBoard(repository, board => ({ ...board, details: openedPanel(board.details, target) }));
		return refreshBoard(repository);
	}

	/** Read a tracker's people onto the board, unless they were read or are being read; `again` reads them anyway, as on Refresh. */
	async function peopleOnBoard(on: Connection, repository: string, tracker: IssueTracker, again = false): Promise<void> {
		const board = boardOf(repository);
		if (board.reading.includes(peopleKey(tracker)) || (!again && board.people[tracker] !== undefined)) return;
		markReading(on, repository, peopleKey(tracker));
		const result = await ask(on, engine => engine.listIssuePeople({ repository, tracker }));
		changeBoard(repository, current => withPeople(current, tracker, result));
	}

	/** Read the details of the issue in the panel. An answer about an issue no longer shown lands nowhere. */
	async function detailsOnBoard(on: Connection, repository: string, target: DetailsTarget): Promise<void> {
		const { tracker, key } = target;
		check(on);
		changeBoard(repository, board => ({ ...board, details: openedPanel(board.details, target) }));
		const read = boardOf(repository).details!.read;
		const result = await ask(on, engine => engine.readIssueDetails({ repository, tracker, key }));
		changeBoard(repository, board => ({ ...board, details: withDetails(board.details, read, result) }));
	}

	const openIssueDetails = (repository: string, target: DetailsTarget) => whileConnected(on => detailsOnBoard(on, repository, target));

	/** One `updateIssue`, run once. A request that was not answered is a failure that says so. */
	async function sendUpdate(on: Connection, repository: string, key: string, change: Parameters<BoardRequests["updateIssue"]>[2], what: string): Promise<IssueUpdateResult> {
		try {
			return await on.engine.updateIssue(repository, key, change);
		} catch (error) {
			return { outcome: "failed", reason: "failed", message: unheard(what, error), detail: null };
		}
	}

	const notSent = (what: string): IssueWrite => ({
		result: { outcome: "failed", reason: "refused", message: `${NOT_CONNECTED}, so ${what}.`, detail: null },
		settled: Promise.resolve(),
	});

	/** A change of an issue was made: what follows is the same whatever came of it. */
	function written(repository: string, issue: { tracker: IssueTracker; key: string }, result: IssueUpdateResult): IssueWrite {
		issuesChanged(repository);
		// Read again whatever happened, so the card, the List, and the panel show the issue as it is now.
		const settled = whileConnected(on => readListsAndPanel(on, repository, () => {
			const details = boardOf(repository).details;
			return showsIssue(details, issue.tracker, issue.key) ? details.target : null;
		}));
		return { result, settled };
	}

	/** Assign an issue, one change at a time per issue. Null when one already runs. */
	async function assignIssue(repository: string, issue: { tracker: IssueTracker; key: string }, choice: AssigneeChoice): Promise<IssueWrite | null> {
		const { tracker, key } = issue;
		const at = assignKey(tracker, key);
		const on = connected();
		if (on === null) return notSent("the issue was not assigned");
		if (boardOf(repository).assigning.includes(at)) return null;
		changeBoard(repository, board => withAssigning(board, at, true));
		const result = await sendUpdate(on, repository, key, { tracker, assignee: choice.assignee }, "the assignment");
		changeBoard(repository, board => withAssigning(board, at, false));
		return written(repository, issue, result);
	}

	/** Set one field of an issue, one change of it at a time. Null when one already runs. */
	async function changeIssueField(repository: string, issue: { tracker: IssueTracker; key: string }, change: IssueFieldChange): Promise<IssueWrite | null> {
		const { tracker, key } = issue;
		const at = fieldKey(tracker, key, change.field);
		const on = connected();
		if (on === null) return notSent(`the ${change.field} was not changed`);
		if (boardOf(repository).changing.includes(at)) return null;
		changeBoard(repository, board => withChanging(board, at, true));
		const result = await sendUpdate(on, repository, key, fieldUpdate(tracker, change), `the ${change.field} change`);
		changeBoard(repository, board => withChanging(board, at, false));
		return written(repository, issue, result);
	}

	async function createBoardIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult> {
		const on = connected();
		if (on === null) return { outcome: "failed", reason: "refused", message: `${NOT_CONNECTED}, so no issue was made.` };
		if (on.engine.createIssue === undefined) return { outcome: "failed", reason: "refused", message: "This connection makes no issues, so none was made." };
		let result: IssueCreateResult;
		try {
			result = await on.engine.createIssue(repository, request);
		} catch (error) {
			result = { outcome: "failed", reason: "unreadable", message: `${unheard("the new issue", error)}. The issue may have been made; look in the tracker before trying again.` };
		}
		if (result.outcome === "created") {
			issuesChanged(repository);
			void whileConnected(now => readBoardLists(now, repository));
		}
		return result;
	}

	/** Read which moves the Timber found makes onto the board, once for the run. */
	async function moveSupportOnBoard(on: Connection, repository: string, tracker: IssueTracker): Promise<void> {
		const board = boardOf(repository);
		if (board.moveSupport?.ok === true || board.reading.includes(MOVE_SUPPORT_KEY)) return;
		markReading(on, repository, MOVE_SUPPORT_KEY);
		const result = await ask(on, engine => engine.readMoveSupport(repository, tracker));
		changeBoard(repository, current => ({ ...current, moveSupport: result, reading: current.reading.filter(key => key !== MOVE_SUPPORT_KEY) }));
	}

	/** Read where a Jira or Linear issue can move onto the board, once until the board is read again. */
	async function moveStatusesOnBoard(on: Connection, repository: string, tracker: IssueTracker, issueKey: string): Promise<void> {
		const key = moveStatusKey(tracker, issueKey);
		const board = boardOf(repository);
		if (board.moveStatuses[key] !== undefined || board.reading.includes(key)) return;
		markReading(on, repository, key);
		const result = await ask<IssueStatusesResult>(on, engine => engine.readIssueStatuses({ repository, tracker, key: issueKey }), error => ({ ok: false, unsupported: false, message: unheard(`where ${issueKey} can move`, error) }));
		changeBoard(repository, current => {
			const read = { ...current, moveStatuses: { ...current.moveStatuses, [key]: result }, reading: current.reading.filter(one => one !== key) };
			// What one issue can move to names statuses of the board, its columns, even those no issue listed is in.
			return tracker !== "github" && result.ok && result.outcome === "found" ? withStatusesRead(read, tracker, result.statuses) : read;
		});
	}

	/**
	 * Get the board ready to move cards as soon as a list it shows is read
	 * (issue 631), so a card dragged at once can be dropped: learn the
	 * statuses a Jira or Linear list holds, read which moves the Timber
	 * found makes, and, until one such read gave the board's statuses, where
	 * the first issue listed can move, which names the statuses with no
	 * issue in them. GitHub moves only with a Project. Reads only.
	 */
	async function movesOnBoard(on: Connection, repository: string): Promise<void> {
		const { tracker, good } = boardNow(repository);
		const board = boardOf(repository);
		if (tracker === null || good?.result.outcome !== "found" || !movesOn(board, tracker)) return;
		const issues = good.result.issues;
		if (tracker !== "github") changeBoard(repository, current => withStatusesSeen(current, tracker, issues.map(issue => issue.status)));
		const first = tracker === "github" || board.trackerStatuses[tracker]?.ordered === true ? undefined : issues[0];
		await Promise.all([moveSupportOnBoard(on, repository, tracker), first === undefined ? null : moveStatusesOnBoard(on, repository, tracker, first.key)]);
	}

	async function movesFor(on: Connection, repository: string, issue: SuggestedIssue): Promise<void> {
		const { tracker } = boardNow(repository);
		if (tracker === null || issue.tracker !== tracker) return;
		const board = boardOf(repository);
		const project = board.trackers?.ok ? board.trackers.githubProject : null;
		await Promise.all([moveSupportOnBoard(on, repository, tracker), needsOwnStatuses(tracker, board.foundStatuses, project) ? moveStatusesOnBoard(on, repository, tracker, issue.key) : null]);
	}

	/** Move an issue to a status, then read the board again. Answers how it went, or null when nothing was sent. */
	async function moveIssue(repository: string, issue: SuggestedIssue, target: AllowedStatus): Promise<ReturnType<typeof readMove> | null> {
		const on = connected();
		if (on === null) return null;
		const board = boardOf(repository);
		const { tracker } = boardNow(repository);
		const support = board.moveSupport;
		if (tracker === null || issue.tracker !== tracker || support?.ok !== true || support.support === "unsupported" || board.moving[issue.url] !== undefined) return null;
		changeBoard(repository, current => withMoveStarted(current, issue.url, target));
		const result = await sendUpdate(on, repository, issue.key, moveUpdate(tracker, target.name, support.support), "the move");
		issuesChanged(repository);
		const outcome = readMove(result, issueKeyLabel(tracker, issue.key), target.name);
		// A Timber swapped for an older one since the read: its moves go forward only from now on.
		if (result.outcome === "failed" && result.reason === "unsupported" && support.support === "any-direction") {
			changeBoard(repository, current => ({ ...current, moveSupport: undefined }));
		}
		if (!outcome.moved) changeBoard(repository, current => withMoveEnded(current, issue.url, { text: outcome.message, failed: true }));
		// Read again whatever happened: a move that timed out may have landed. A card that moved stays in its new place until the list says so.
		await refreshBoard(repository);
		if (outcome.moved) changeBoard(repository, current => withMoveEnded(current, issue.url, { text: describeMoved(issue, target.name), failed: false }));
		return outcome;
	}

	async function postIssueComment(repository: string, body: string): Promise<boolean> {
		const on = connected();
		const panel = boardOf(repository).details;
		if (on === null || panel === null || panel.posting || body.trim() === "") return false;
		const { tracker, key } = panel.target;
		changeBoard(repository, board => ({ ...board, details: withPosting(board.details, tracker, key) }));
		const result = await sendUpdate(on, repository, key, { tracker, comment: body }, "the comment");
		const outcome = commentOutcome(result);
		changeBoard(repository, board => ({ ...board, details: withPosted(board.details, tracker, key, outcome) }));
		// Read again whatever happened, so the panel shows whether the comment is there.
		if (showsIssue(boardOf(repository).details, tracker, key)) void openIssueDetails(repository, panel.target);
		return outcome.outcome === "posted";
	}

	/** Save a choice, and say whether it was another than the one remembered. */
	function choose(layout: Layout): boolean {
		if (layout === choices()) return false;
		host.choices.save(layout);
		return true;
	}

	return {
		refreshBoard,
		openBoardIssue,
		readDashboard,
		/** Read which trackers a repository has. A failed read keeps the ones read before. */
		readBoardTrackers: (repository: string) => whileConnected(on => trackersOnBoard(on, repository)),
		/** Read a tracker's open issues, with no filters. */
		readOpenIssues: (repository: string, tracker: IssueTracker) => whileConnected(async on => {
			await keepList(on, repository, boardKey(tracker, "open"), engine => engine.listIssues({ repository, list: "open", tracker }));
		}),
		/** Issues of the repository were changed elsewhere, as by Start work: a list read before is asked again when next read. */
		changed: issuesChanged,
		async pickBoardList(repository: string, list: IssueList): Promise<void> {
			const shown = boardNow(repository).list;
			choose(chooseIssueList(choices(), repository, list));
			const view = boardNow(repository);
			const { tracker } = view;
			if (tracker !== null && view.list === list) await whileConnected(on => listOnBoard(on, repository, tracker, list, shown !== list ? shown : null, viewFilters(view)));
		},
		async pickBoardTracker(repository: string, tracker: IssueTracker): Promise<void> {
			changeBoard(repository, board => ({ ...board, picked: tracker }));
			await whileConnected(on => readBoardLists(on, repository));
		},
		async setQuickFilters(repository: string, filters: QuickFilters): Promise<void> {
			if (choose(chooseQuickFilters(choices(), repository, filters))) await whileConnected(on => labelOnBoard(on, repository));
		},
		async pickBoardMilestone(repository: string, milestone: PickedMilestone | null): Promise<void> {
			choose(chooseIssueMilestone(choices(), repository, milestone));
			if (boardOf(repository).goneMilestone !== null) changeBoard(repository, board => ({ ...board, goneMilestone: null }));
			await whileConnected(on => readShown(on, repository));
		},
		async toggleBoardFilter(repository: string, filter: FilterRef): Promise<void> {
			const filters = toggledFilters(boardOf(repository), choices().issueFilters[repository] ?? [], filter);
			if (filters === null) return;
			choose(chooseIssueFilters(choices(), repository, filters));
			await readTicked(repository);
		},
		async toggleSavedFilter(repository: string, filter: FilterRef): Promise<void> {
			const filters = toggledSavedFilters(choices().savedIssueFilters[repository] ?? [], filter);
			if (filters === null) return;
			choose(chooseSavedIssueFilters(choices(), repository, filters));
			await readTicked(repository);
		},
		openIssueDetails,
		closeIssueDetails(repository: string): void {
			if (boardOf(repository).details !== null) changeBoard(repository, board => ({ ...board, details: null }));
		},
		postIssueComment,
		/** Read a tracker's people unless they were read; `again` reads them anyway. */
		readIssuePeople: (repository: string, tracker: IssueTracker, again = false) => whileConnected(on => peopleOnBoard(on, repository, tracker, again)),
		assignIssue,
		changeIssueField,
		createBoardIssue,
		prepareMove: (repository: string, issue: SuggestedIssue) => whileConnected(on => movesFor(on, repository, issue)),
		/** Say why a drop moved nothing. */
		refuseMove: (repository: string, why: string) => changeBoard(repository, board => withMoveRefused(board, why)),
		moveIssue,
	};
}

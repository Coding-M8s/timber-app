import { type ReactNode, useEffect, useState } from "react";
import { type IssueList, type IssueListResult, isSprintList, listOf, togglesOf } from "../../shared/issue-lists";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueTracker, Repository } from "../../shared/model";
import { CHECK_OUT_LABEL, allRefused, checkOutChoice } from "../check-out-format";
import { describeAgo } from "../fetch-format";
import { TRACKER_NAMES, describeOpenIssue, issueKeyLabel } from "../issue-format";
import {
	FILTERS_NOT_READ, FILTER_LABEL, ISSUES_ROW_LABEL, NO_CURRENT_SPRINT, NO_FILTER, NO_FILTERS, NO_FILTERS_HINT, NO_TRACKER, OPEN_TRACKING_SETTINGS, READING_FILTERS, TOGGLE_LABELS,
	boardColumns, boardTrackerChoices, boardTrackerOption, describeBlockedToggle, describeEmptyFilter, describeEmptyList, describeGoneFilter, describeHiddenList, describeListFailure,
	describeFiltersNotRead, describePartial, describeTruncated, filterOption, offersTrackingSettings, shownList, sprintLabel,
} from "../issue-board-format";
import { BLOCKED_MARK, OPEN_WORKTREE_LABEL, START_WORK_LABEL, describeBlock, startWorkChoice } from "../start-work-format";
import { type BoardToggle, type BoardView, type FilterPicker, type GoodRead, type IssueBoard, boardToggles, boardView, emptyBoard, filterPicker, hiddenDiagnostic } from "../store/issue-board";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import type { AppStore } from "../store/store";
import { wantTerminalFocus } from "../terminal-focus";
import { boardSummary, boardWord } from "./issues-board-parts";

/** The view of one repository's board, as the store holds it now. */
function useBoard(repository: string): BoardView {
	const state = useAppState();
	return boardView(state.issueBoards[repository] ?? emptyBoard(), state.layout.issueLists[repository], state.layout.issueFilters[repository]);
}

/** The board's row in the sidebar, first in each repository. It shows the sprint's name once a read found one. */
export function IssuesRow({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const view = useBoard(repository);
	const selected = state.board === repository;
	const found = view.list !== null && isSprintList(view.list) && view.good?.result.outcome === "found" ? view.good.result.sprint : null;
	const label = sprintLabel(found);
	return (
		<button
			type="button"
			className={selected ? "row issues-row selected" : "row issues-row"}
			aria-current={selected}
			title="The repository's issues: its open issues, the current sprint, those assigned to you, or yours in the sprint"
			onClick={() => store.openBoard(repository)}
		>
			<span className="row-line">
				<svg className="issues-row-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3">
					<rect x="1.5" y="1.5" width="10" height="10" rx="2" />
					<path d="M5 1.5v10M8 1.5v6" />
				</svg>
				<span className="row-name">{ISSUES_ROW_LABEL}</span>
				{label !== null && <span className="issues-row-sprint" title={label}>{label}</span>}
			</span>
		</button>
	);
}

/** A fresh "Read 2 minutes ago" without reading anything again: only the words are drawn again. */
function useNow(every = 30_000): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), every);
		return () => clearInterval(timer);
	}, [every]);
	return now;
}

/** A card's action: what it does, or why it cannot, as its tooltip. */
interface CardAction {
	open: (() => void) | null;
	title: string;
}

function IssueCard({ issue, onOpen, onJump, onCheckOut, onStart }: {
	issue: SuggestedIssue;
	onOpen: () => void;
	onJump: (() => void) | null;
	onCheckOut: CardAction | null;
	onStart: CardAction | null;
}) {
	const unassigned = issue.assignee === null;
	const block = describeBlock(issue);
	return (
		<li className="issue-card">
			<div className="issue-card-line">
				<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
				{block !== null && <span className="issue-card-blocked" title={block.mark}>{BLOCKED_MARK}</span>}
				<span className={`issue-card-status ${issue.status.category}`}>{issue.status.name}</span>
				<button type="button" className="icon-button issue-card-open" aria-label={describeOpenIssue(issue.tracker, issue.key)} title={describeOpenIssue(issue.tracker, issue.key)} onClick={onOpen}>
					<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
						<path d="M6.5 1.5h3v3M9.5 1.5L5 6M8 6.5v2.5a.5.5 0 0 1-.5.5h-6a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5H4" />
					</svg>
				</button>
			</div>
			<p className="issue-card-title">{issue.title}</p>
			<div className="issue-card-line issue-card-actions">
				<span className={unassigned ? "issue-card-assignee unassigned" : "issue-card-assignee"}>{issue.assignee ?? "Unassigned"}</span>
				{issue.worktree !== null ? (
					<button
						type="button"
						className="issue-card-worktree"
						disabled={onJump === null}
						title={onJump === null ? `The worktree ${issue.worktree.path} is not in the list.` : `Open the worktree ${issue.worktree.branch ?? issue.worktree.path}`}
						onClick={onJump ?? undefined}
					>
						<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2">
							<circle cx="2.5" cy="2" r="1.2" /><circle cx="2.5" cy="8" r="1.2" /><circle cx="7.5" cy="3.5" r="1.2" />
							<path d="M2.5 3.2v3.6M7.5 4.7c0 2-5 1.3-5 2.1" />
						</svg>
						<span className="issue-card-label">{OPEN_WORKTREE_LABEL}</span>
					</button>
				) : (
					<>
						{onCheckOut !== null && (
							// The issue has an open pull request and no worktree here: it can be checked out for review.
							<button type="button" className="issue-card-start issue-card-check-out" title={onCheckOut.title} onClick={onCheckOut.open ?? undefined}>{CHECK_OUT_LABEL}</button>
						)}
						{onStart !== null && (
							<button type="button" className="issue-card-start issue-card-start-work" disabled={onStart.open === null} title={onStart.title} onClick={onStart.open ?? undefined}>+ {START_WORK_LABEL}</button>
						)}
					</>
				)}
			</div>
		</li>
	);
}

function Quiet({ title, text, detail, command, onSettings }: {
	title: string;
	text?: string | undefined;
	detail?: string | null | undefined;
	command?: string | null | undefined;
	/** Opens the repository's Issue tracking settings, where what is missing is set. */
	onSettings?: (() => void) | null | undefined;
}) {
	// The button sits beside the status, not in it, so a screen reader announcing the status does not read it as text.
	const status = (
		<div className="board-quiet" role="status">
			<p className="board-quiet-title">{title}</p>
			{text && <p className="board-quiet-text">{text}</p>}
			{detail && <p className="board-quiet-text board-quiet-detail">{detail}</p>}
			{command && <code className="board-quiet-command">{command}</code>}
		</div>
	);
	if (!onSettings) return status;
	return (
		<div className="board-quiet-with-action">
			{status}
			<button type="button" className="button quiet board-settings" onClick={onSettings}>{OPEN_TRACKING_SETTINGS}</button>
		</div>
	);
}

function Columns({ issues, list, tracker, filtered, truncated, partial, onOpen, onJump, onCheckOut, onStart }: {
	issues: readonly SuggestedIssue[];
	list: IssueList;
	tracker: IssueTracker;
	/** Whether the list is a saved filter's, which has a Done column. */
	filtered: boolean;
	truncated: boolean;
	partial: boolean;
	onOpen: (issue: SuggestedIssue) => void;
	onJump: (issue: SuggestedIssue) => (() => void) | null;
	onCheckOut: (issue: SuggestedIssue) => CardAction | null;
	onStart: (issue: SuggestedIssue) => CardAction | null;
}) {
	const columns = boardColumns(issues, list, tracker, filtered);
	return (
		<>
			<div className="board-columns" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
				{columns.map(column => (
					<section key={column.id} className="board-column" aria-label={`${column.label}, ${column.issues.length}`}>
						<header className="board-column-head">
							<span className="board-column-name">{column.label}</span>
							<span className="board-column-count">{column.issues.length}</span>
							<span className="board-column-statuses" title={column.statuses.join(", ")}>{column.statuses.join(", ")}</span>
						</header>
						<ul className="board-cards">
							{column.issues.map(issue => <IssueCard key={issue.url} issue={issue} onOpen={() => onOpen(issue)} onJump={onJump(issue)} onCheckOut={onCheckOut(issue)} onStart={onStart(issue)} />)}
						</ul>
					</section>
				))}
			</div>
			{truncated && <p className="board-foot">{describeTruncated(list, tracker, filtered)}</p>}
			{partial && <p className="board-foot">{describePartial(tracker)}</p>}
		</>
	);
}

/** What the board's parts are drawn from. */
interface BoardParts {
	store: AppStore;
	state: AppState;
	repository: string;
	view: BoardView;
	board: IssueBoard;
	now: number;
	listed: Repository | undefined;
	githubRepository: string | null;
	openTrackingSettings: () => void;
}

function boardParts(store: AppStore, state: AppState, repository: string, view: BoardView, now: number): BoardParts {
	const board = state.issueBoards[repository] ?? emptyBoard();
	const trackers = board.trackers;
	return {
		store, state, repository, view, board, now,
		listed: state.repositories.find(candidate => candidate.path === repository),
		githubRepository: trackers?.ok ? trackers.githubRepository : null,
		openTrackingSettings: () => store.openDialog({ kind: "settings", section: "repository", repository, group: "tracking" }),
	};
}

function issueWorktree(listed: Repository | undefined, issue: SuggestedIssue) {
	const path = issue.worktree?.path;
	return path === undefined ? undefined : listed?.worktrees.find(candidate => candidate.path === path);
}

function jumpTo({ store, state, listed }: BoardParts, issue: SuggestedIssue): (() => void) | null {
	const worktree = issueWorktree(listed, issue);
	return worktree ? () => {
		// Choosing a worktree from the board puts the keyboard in its shown session, as its row does.
		if (state.tab === "workspace") wantTerminalFocus(worktree.id);
		store.select(worktree.id);
	} : null;
}

function checkOut({ store, repository, githubRepository }: BoardParts, issue: SuggestedIssue): CardAction | null {
	const choice = checkOutChoice(issue, githubRepository);
	if (choice === null) return null;
	const title = allRefused(choice) ? "Its pull requests cannot be opened here: see why" : "Open the pull request's branch in a new worktree";
	return { open: () => store.openDialog({ kind: "check-out-pull-request", repository, issue }), title };
}

function startWork({ store, repository, githubRepository }: BoardParts, issue: SuggestedIssue): CardAction | null {
	const choice = startWorkChoice(issue, githubRepository);
	if (choice === null) return null;
	if (!choice.ok) return { open: null, title: choice.reason };
	return { open: () => store.openDialog({ kind: "start-work", repository, issue }), title: "Create a worktree for this issue, linked to it, and assign it to you" };
}

/** The board's body while no tracker applies: the trackers are read, could not be, or none is set up. */
function noTrackerBody({ board, openTrackingSettings }: BoardParts) {
	const { trackers } = board;
	if (trackers === undefined) return <BoardLoading />;
	if (!trackers.ok) return <Quiet title="The issue trackers could not be read." detail={trackers.message} />;
	return <Quiet title={NO_TRACKER.title} text={NO_TRACKER.text} onSettings={openTrackingSettings} />;
}

function unsupportedBody({ state }: BoardParts) {
	const version = state.timber?.known && state.timber.status.state === "ready" ? state.timber.status.version : null;
	return <Quiet title="The issues board needs a Timber built from its main branch." text={version === null ? undefined : `This Timber is ${version}. No Timber release has timber __app-issues yet.`} />;
}

function noListBody({ view, openTrackingSettings }: BoardParts, tracker: IssueTracker) {
	const { latest } = view;
	const reason = latest?.result.ok && latest.result.outcome === "failed" ? latest.result.diagnostic : null;
	return <Quiet title={`No list is set up for ${TRACKER_NAMES[tracker]}.`} detail={reason} onSettings={openTrackingSettings} />;
}

/** The board's body for the last good list: its columns, or why it is empty. */
function goodBody(parts: BoardParts, good: GoodRead, list: IssueList, tracker: IssueTracker) {
	const { filter } = parts.view;
	if (good.result.outcome === "none") {
		return isSprintList(list) ? <Quiet title={NO_CURRENT_SPRINT.title} text={NO_CURRENT_SPRINT.text} /> : <Quiet {...describeEmptyList(list, tracker)} />;
	}
	if (good.result.issues.length === 0) {
		const empty = filter !== null ? describeEmptyFilter(good.result.filter?.name ?? filter.name, list) : describeEmptyList(list, tracker);
		// Joined from two lists by a Timber without --assigned: an empty board may still be missing some of mine.
		return <Quiet title={empty.title} text={good.result.partial ? describePartial(tracker) : empty.text} />;
	}
	return (
		<Columns
			issues={good.result.issues} list={list} tracker={tracker} filtered={filter !== null} truncated={good.result.truncated} partial={good.result.partial === true}
			onOpen={issue => void parts.store.openLink(issue.url)}
			onJump={issue => jumpTo(parts, issue)}
			onCheckOut={issue => checkOut(parts, issue)}
			onStart={issue => startWork(parts, issue)}
		/>
	);
}

function failedBody({ openTrackingSettings }: BoardParts, result: Extract<IssueListResult, { ok: true; outcome: "failed" }>, tracker: IssueTracker) {
	const failure = describeListFailure(result.reason, tracker);
	const links = offersTrackingSettings(result.reason);
	const body = <Quiet title={failure.title} text={failure.text} detail={result.diagnostic} command={failure.command} onSettings={links ? openTrackingSettings : null} />;
	return { body, bodyLinks: links };
}

/** The board's body, and whether it offers Issue tracking itself, so the hints do not offer it a second time. */
function boardBody(parts: BoardParts): { body: ReactNode; bodyLinks: boolean } {
	const { tracker, list, latest, good } = parts.view;
	if (tracker === null) return { body: noTrackerBody(parts), bodyLinks: false };
	if (latest !== null && !latest.result.ok && latest.result.unsupported) return { body: unsupportedBody(parts), bodyLinks: false };
	if (list === null) return { body: noListBody(parts, tracker), bodyLinks: true };
	if (good !== null) return { body: goodBody(parts, good, list, tracker), bodyLinks: false };
	if (latest !== null && latest.result.ok && latest.result.outcome === "failed") return failedBody(parts, latest.result, tracker);
	if (latest !== null && !latest.result.ok) return { body: <Quiet title="Timber could not list the issues." detail={latest.result.message} />, bodyLinks: false };
	return { body: <BoardLoading />, bodyLinks: false };
}

/** A hint per list that is not set up. */
interface BoardHint { list: IssueList; id: string; text: string }

/** Each list that is not set up, in Timber's words on what adds it. The sprint's hint stands for both sprint lists. */
function boardHints({ view, board }: BoardParts): BoardHint[] {
	const { tracker, hidden } = view;
	if (tracker === null) return [];
	return hidden.filter(one => one !== "my-sprint").map(one => ({
		list: one,
		id: `board-hint-${one}`,
		text: describeHiddenList(one, tracker, hiddenDiagnostic(board, tracker, one)),
	}));
}

/** The hint about saved filters, apart from the lists' hints, since Issue tracking settings cannot add a filter: a remembered one gone, none at all, or why they could not be read. */
function boardFilterHint({ board, view }: BoardParts): string | null {
	if (view.tracker !== "jira") return null;
	if (board.goneFilter !== null) return describeGoneFilter(board.goneFilter);
	const picker = filterPicker(board, view.tracker, view.filter);
	if (picker.kind === "failed") return describeFiltersNotRead(picker.reason);
	return picker.kind === "empty" ? NO_FILTERS_HINT : null;
}

function boardTitleLine({ store, repository, view, now }: BoardParts) {
	const { latest, reading } = view;
	const word = boardWord(view);
	return (
		<div className="board-title-line">
			<h1 className="workspace-title">{ISSUES_ROW_LABEL}</h1>
			{word && <span className="board-word" title={word.title}>{word.text}</span>}
			<span className="board-read">{reading ? "Reading" : latest !== null ? `Read ${describeAgo(latest.at, now)}` : ""}</span>
			<button type="button" className="button quiet board-refresh" disabled={reading} title="Read the list again" onClick={() => void store.refreshBoard(repository)}>Refresh</button>
		</div>
	);
}

function flip({ store, repository, view }: BoardParts, which: "sprint" | "assigned") {
	if (view.list === null) return;
	const now = togglesOf(view.list);
	void store.pickBoardList(repository, listOf({ ...now, [which]: !now[which] }));
}

function boardToggle(parts: BoardParts, hints: readonly BoardHint[], tracker: IssueTracker, toggle: BoardToggle, which: "sprint" | "assigned") {
	const blocked = parts.view.list === null || toggle.blockedBy !== null;
	const why = toggle.blockedBy !== null ? describeBlockedToggle(toggle.on, toggle.blockedBy, tracker) : undefined;
	const hintOf = (one: IssueList) => hints.find(hint => hint.list === (isSprintList(one) ? "sprint" : one))?.id;
	return (
		<button
			key={which}
			type="button"
			className={toggle.on ? "board-toggle on" : "board-toggle"}
			aria-pressed={toggle.on}
			disabled={blocked}
			title={why}
			aria-describedby={toggle.blockedBy !== null ? hintOf(toggle.blockedBy) : undefined}
			onClick={() => flip(parts, which)}
		>
			<svg className="board-toggle-mark" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3">
				<rect x="1" y="1" width="10" height="10" rx="2.5" />
				{toggle.on && <path d="M3.5 6.2l1.8 1.8 3.2-3.6" strokeLinecap="round" strokeLinejoin="round" />}
			</svg>
			{TOGGLE_LABELS[which]}
		</button>
	);
}

/** The value of the select's None, which no filter ID can be: IDs are whole numbers. */
const NONE_VALUE = "";

/** The Saved filter select: None, then the starred filters, then the others the account owns. Hidden off Jira and with a Timber that cannot list filters. */
function filterSelect({ store, repository, view }: BoardParts, picker: FilterPicker) {
	if (picker.kind === "hidden") return null;
	const label = <span>{FILTER_LABEL}</span>;
	if (picker.kind !== "choices") {
		const text = picker.kind === "reading" ? READING_FILTERS : picker.kind === "empty" ? NO_FILTERS : FILTERS_NOT_READ;
		return (
			<label className="board-filter">
				{label}
				<select className="field-input" disabled value={NONE_VALUE}><option value={NONE_VALUE}>{text}</option></select>
			</label>
		);
	}
	const starred = picker.filters.filter(filter => filter.starred);
	const owned = picker.filters.filter(filter => !filter.starred && filter.ownedByMe);
	// A remembered filter shown while the filters could not be read is neither known starred nor owned.
	const other = picker.filters.filter(filter => !filter.starred && !filter.ownedByMe);
	const pick = (id: string) => {
		const filter = picker.filters.find(one => one.id === id);
		void store.pickBoardFilter(repository, filter === undefined ? null : { id: filter.id, name: filter.name });
	};
	const options = (filters: typeof picker.filters) => filters.map(filter => <option key={filter.id} value={filter.id}>{filterOption(filter)}</option>);
	return (
		<label className="board-filter">
			{label}
			<select className="field-input" value={view.filter?.id ?? NONE_VALUE} onChange={event => pick(event.target.value)}>
				<option value={NONE_VALUE}>{NO_FILTER}</option>
				{options(other)}
				{starred.length > 0 && <optgroup label="Starred">{options(starred)}</optgroup>}
				{owned.length > 0 && <optgroup label="Yours">{options(owned)}</optgroup>}
			</select>
		</label>
	);
}

/** The toggles show the list shown, or, when none is set up, the remembered one. One that would show a list that is not set up is disabled, and points at that list's hint. */
function boardPickers(parts: BoardParts, hints: readonly BoardHint[], tracker: IssueTracker) {
	const { store, state, repository, view, board } = parts;
	const toggles = boardToggles(view.list ?? shownList(state.layout.issueLists[repository], []) ?? "sprint", view.hidden);
	const choices = boardTrackerChoices(board.trackers);
	return (
		<div className="board-pickers">
			<div className="board-toggles" role="group" aria-label="Filter">
				{(["sprint", "assigned"] as const).map(which => boardToggle(parts, hints, tracker, toggles[which], which))}
			</div>
			{filterSelect(parts, filterPicker(board, tracker, view.filter))}
			{choices.length > 0 && (
				<label className="board-tracker">
					<span>Tracker</span>
					<select className="field-input" value={tracker} onChange={event => void store.pickBoardTracker(repository, event.target.value as IssueTracker)}>
						{choices.map(choice => <option key={choice} value={choice}>{boardTrackerOption(board.trackers, choice)}</option>)}
					</select>
				</label>
			)}
		</div>
	);
}

/** The issues board of one repository, in place of the workspace. */
export function IssuesBoard({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const view = useBoard(repository);
	const now = useNow();
	const parts = boardParts(store, state, repository, view, now);
	const { body, bodyLinks } = boardBody(parts);
	const hints = boardHints(parts);
	const filterHint = boardFilterHint(parts);
	const summary = boardSummary(view);
	return (
		<main className="workspace issues-board" aria-label={`Issues of ${parts.listed?.name ?? repository}`}>
			<header className="board-header">
				{boardTitleLine(parts)}
				{summary !== null && <p className="board-summary">{summary}</p>}
				{view.tracker !== null && boardPickers(parts, hints, view.tracker)}
				{hints.map(hint => <p key={hint.id} id={hint.id} className="board-hint">{hint.text}</p>)}
				{filterHint !== null && <p className="board-hint">{filterHint}</p>}
				{hints.length > 0 && !bodyLinks && (
					<div><button type="button" className="button quiet board-settings" onClick={parts.openTrackingSettings}>{OPEN_TRACKING_SETTINGS}</button></div>
				)}
			</header>
			<div className="board-body">{body}</div>
		</main>
	);
}

function BoardLoading() {
	return (
		<div className="board-loading" role="status" aria-label="Reading the issues">
			{[0, 1, 2].map(column => (
				<div key={column} className="board-loading-column">
					<span className="board-loading-bar" />
					<span className="board-loading-card" />
					{column < 2 && <span className="board-loading-card" />}
				</div>
			))}
		</div>
	);
}

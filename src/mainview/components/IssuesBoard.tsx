import { type ReactNode, useEffect, useState } from "react";
import { type IssueList, type IssueListResult, isSprintList, listOf, togglesOf } from "../../shared/issue-lists";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueTracker, Repository } from "../../shared/model";
import { allRefused, checkOutChoice } from "../check-out-format";
import { describeAgo } from "../fetch-format";
import { TRACKER_NAMES } from "../issue-format";
import { NEW_ISSUE_LABEL } from "../new-issue-format";
import {
	ISSUES_ROW_LABEL, NO_CURRENT_SPRINT, NO_TRACKER, OPEN_TRACKING_SETTINGS, TOGGLE_LABELS,
	boardColumns, boardTrackerChoices, boardTrackerOption, describeBlockedToggle, describeEmptyList, describeGoneFilters, describeGoneSavedFilters, describeHiddenList, describeListCommand, describeSavedFiltersNotRead, emptyFiltered, describeListFailure,
	describeFiltersNotRead, describePartial, describeTruncated, offersTrackingSettings, shownList, sprintLabel,
} from "../issue-board-format";
import { VIEW_LABELS, describeSprintProgress, describeStatusesNotRead, projectColumns, projectStatusesFor, shownIssueView, sprintProgress, statusGroupColumns, trackerColumns } from "../issue-view-format";
import { startWorkChoice } from "../start-work-format";
import { ISSUE_VIEWS, type IssueView } from "../../shared/layout";
import { type BoardToggle, type BoardView, type FilterGroup, type GoodRead, type IssueBoard, type LabelRead, assignKey, boardKey, boardToggles, fieldKey, boardView, emptyBoard, filterIds, filterMenu, hiddenDiagnostic, labelRead, milestoneMenu, shownIssues } from "../store/issue-board";
import { type QuickFilters, hasQuickFilters, noQuickFilters } from "../../shared/quick-filters";
import { QUICK_FILTERS_TEXT, describeLabelRead, describeShown } from "../quick-filter-format";
import { QuickFiltersBar } from "./QuickFiltersBar";
import { MilestoneSelect } from "./MilestoneSelect";
import { describeGoneMilestone, describeMilestonesNotRead, emptyInMilestone } from "../milestone-format";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import { boardShown, onScreen } from "../on-screen";
import type { AppStore } from "../store/store";
import { wantTerminalFocus } from "../terminal-focus";
import { CustomFiltersMenu } from "./CustomFiltersMenu";
import { type CardAction, type FieldActions, type IssueActions, IssueColumns, IssueTable, focusIssueTitle } from "./IssueViews";
import type { AssignActions } from "./AssigneeMenu";
import { assigneeMenu } from "../issue-assign-format";
import { type SprintState, describeSprint, labelsMenu, milestoneFieldMenu, priorityMenu, sprintMenu, sprintNotSettable } from "../issue-fields-format";
import { IssueDetailsPanel, focusDetailsTitle } from "./IssueDetailsPanel";
import { type DetailsPanel, type DetailsTarget, showsListed } from "../store/issue-details";
import { detailsHere } from "../issue-details-format";
import { boardSummary, boardWord } from "./issues-board-parts";
import type { AllowedStatus } from "../../shared/issue-statuses";
import { moveChoices } from "../issue-move-format";
import { boardStatuses, moveInputs, withMovesShown } from "../store/issue-moves";

/** The view of one repository's board, as the store holds it now. */
function useBoard(repository: string): BoardView {
	const state = useAppState();
	return boardView(state.issueBoards[repository] ?? emptyBoard(), state.layout.issueLists[repository], state.layout.issueFilters[repository], state.layout.savedIssueFilters[repository], state.layout.issueMilestones[repository]);
}

/** The board's row in the sidebar, first in each repository. It shows the sprint's name once a read found one. */
export function IssuesRow({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const view = useBoard(repository);
	const selected = boardShown(onScreen(state)) === repository;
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
	/** Board or List, as chosen for the repository or as the board decides. */
	issueView: IssueView;
	/** The quick filters set for the repository, and the read of the label asked of the tracker, if any. */
	quick: QuickFilters;
	label: LabelRead | null;
	openTrackingSettings: () => void;
}

function boardParts(store: AppStore, state: AppState, repository: string, view: BoardView, now: number): BoardParts {
	const board = state.issueBoards[repository] ?? emptyBoard();
	const trackers = board.trackers;
	const quick = state.layout.quickFilters[repository] ?? noQuickFilters();
	return {
		store, state, repository, view, board, now, quick,
		label: labelRead(board, view, quick),
		listed: state.repositories.find(candidate => candidate.path === repository),
		githubRepository: trackers?.ok ? trackers.githubRepository : null,
		issueView: shownIssueView(state.layout.issueViews[repository], view.tracker, trackers),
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
	const filtered = parts.view.filters.length > 0 || parts.view.savedFilters.length > 0;
	if (good.result.outcome === "none") {
		return isSprintList(list) ? <Quiet title={NO_CURRENT_SPRINT.title} text={NO_CURRENT_SPRINT.text} /> : <Quiet {...describeEmptyList(list, tracker)} />;
	}
	if (good.result.issues.length === 0) {
		const { milestone } = parts.view;
		const empty = filtered ? emptyFiltered(parts.view.savedFilters.length > 0) : milestone !== null ? emptyInMilestone(milestone) : describeEmptyList(list, tracker);
		// Joined from two lists by a Timber without --assigned: an empty board may still be missing some of mine.
		return <Quiet title={empty.title} text={good.result.partial ? describePartial(tracker) : empty.text} />;
	}
	return issuesBody(parts, good, list, tracker);
}

/** Open an issue in the details panel, with the keyboard on its title. */
function showDetails({ store, repository }: BoardParts, target: DetailsTarget): void {
	void store.openIssueDetails(repository, target);
	focusDetailsTitle();
}

/** The GitHub Project's Status options the Board is laid out by, when it is. */
function projectStatusesOf({ view, board }: BoardParts): readonly AllowedStatus[] | null {
	const listed = view.good?.result.outcome === "found" ? view.good.result.issues : [];
	return view.tracker === "github" ? projectStatusesFor(listed, board.foundStatuses) : null;
}

/** Where each issue can move, getting ready to, and moving it (issue 631). */
function issueMoves(parts: BoardParts): IssueActions["moves"] {
	const { store, repository, board, view, githubRepository } = parts;
	const github = { repository: githubRepository, project: board.trackers?.ok ? board.trackers.githubProject : null };
	const listed = view.good?.result.outcome === "found" ? view.good.result.issues : [];
	const statuses = view.tracker === null ? null : boardStatuses(board, view.tracker, listed);
	return {
		choices: issue => view.tracker === null ? { kind: "none", text: "" } : moveChoices(issue, moveInputs(board, view.tracker, issue, github, statuses)),
		prepare: issue => void store.prepareMove(repository, issue),
		move: (issue, target) => void store.moveIssue(repository, issue, target.status),
		refuse: (_issue, why) => store.refuseMove(repository, why),
		moving: issue => board.moving[issue.url] !== undefined,
	};
}

/** What each issue offers, on its card or row and in the details panel. */
function issueActions(parts: BoardParts): IssueActions {
	const { store, board, githubRepository } = parts;
	return {
		moves: issueMoves(parts),
		onOpen: issue => void store.openLink(issue.url),
		onJump: issue => jumpTo(parts, issue),
		onCheckOut: issue => checkOut(parts, issue),
		onStart: issue => startWork(parts, issue),
		onDetails: issue => showDetails(parts, { tracker: issue.tracker, key: issue.key, url: issue.url, title: issue.title }),
		shown: issue => showsListed(board.details, issue),
		detailsHere: issue => detailsHere(issue.tracker, issue.url, githubRepository),
		assign: assignActions(parts),
		fields: fieldActions(parts),
	};
}

/**
 * Where the board knows the issue is: on a sprint list the issue it lists
 * is in that sprint; elsewhere the sprint is named from the last sprint
 * list read, and where the issue is is not known.
 */
function sprintStateOf({ view, board }: BoardParts, issue: SuggestedIssue): SprintState {
	const found = view.good?.result.outcome === "found" ? view.good.result : null;
	if (found !== null && view.list !== null && isSprintList(view.list)) return { sprint: found.sprint, inSprint: found.issues.some(one => one.url === issue.url) ? true : null };
	const read = view.tracker === null ? undefined : board.good[boardKey(view.tracker, "sprint")];
	return { sprint: read?.result.outcome === "found" ? read.result.sprint : null, inSprint: null };
}

/**
 * Setting fields in the details panel (issue 634): only an issue whose
 * details are read here, and one change of a field at a time. Sprint is
 * offered only when a sprint is set up and Timber can set it.
 */
function fieldActions(parts: BoardParts): FieldActions {
	const { store, board, repository, githubRepository, view } = parts;
	const listed = view.good?.result.outcome === "found" ? view.good.result.issues : [];
	return {
		menus: issue => {
			if (!detailsHere(issue.tracker, issue.url, githubRepository)) return null;
			const sprint = sprintStateOf(parts, issue);
			return {
				priority: priorityMenu(issue.priority ?? null, listed.map(one => one.priority), issue.tracker),
				sprint: !view.hidden.includes("sprint") && sprintNotSettable(sprint.sprint) === null ? sprintMenu(sprint, issue.tracker) : null,
				milestone: milestoneFieldMenu(board.milestones[issue.tracker], issue.milestone, issue.tracker),
				labels: labelsMenu(issue.labels ?? [], listed.flatMap(one => one.labels ?? []), issue.tracker),
			};
		},
		busy: (issue, field) => board.changing.includes(fieldKey(issue.tracker, issue.key, field)),
		onPick: (issue, change) => void store.changeIssueField(repository, issue, change),
	};
}

/**
 * Assigning on the board: only an issue whose details are read here, since
 * Timber reads a GitHub number in this repository, and one assignment of an
 * issue at a time.
 */
function assignActions({ store, board, repository, githubRepository }: BoardParts): AssignActions {
	return {
		menu: issue => detailsHere(issue.tracker, issue.url, githubRepository) ? assigneeMenu(board.people[issue.tracker], issue.assignee, issue.tracker) : null,
		busy: issue => board.assigning.includes(assignKey(issue.tracker, issue.key)),
		onOpenMenu: issue => void store.readIssuePeople(repository, issue.tracker),
		onPick: (issue, choice) => void store.assignIssue(repository, issue, choice),
	};
}

/**
 * The Board's columns: one per Project Status option; one per status of a
 * Jira or Linear board (`trackerStatuses`), so a drop on a column moves
 * the issue there; else, for GitHub without a Project, Open and Done.
 */
function boardColumnsOf(parts: BoardParts, issues: readonly SuggestedIssue[], list: IssueList, tracker: IssueTracker, projectStatuses: readonly AllowedStatus[] | null) {
	if (projectStatuses !== null) return projectColumns(issues, projectStatuses);
	if (tracker === "github") return statusGroupColumns(boardColumns(issues, list, tracker));
	const listed = parts.view.good?.result.outcome === "found" ? parts.view.good.result.issues : issues;
	return trackerColumns(issues, boardStatuses(parts.board, tracker, listed) ?? []);
}

/** The issues of a list that found some, under the quick filters, as a Board or a List. */
function issuesBody(parts: BoardParts, good: GoodRead, list: IssueList, tracker: IssueTracker) {
	const shown = shownIssues(good, parts.label, parts.quick);
	if (shown.issues.length === 0) return <Quiet title={QUICK_FILTERS_TEXT.noMatch.title} text={QUICK_FILTERS_TEXT.noMatch.text} />;
	const { truncated } = shown;
	// A card whose move runs shows in its new place already; a failure puts it back.
	const issues = withMovesShown(shown.issues, parts.board.moving);
	const listed = good.result.outcome === "found" ? good.result : null;
	const actions = issueActions(parts);
	// The columns are of the whole list and the statuses learned, so a filter or a move never takes a column away.
	const statuses = projectStatusesOf(parts);
	const columns = boardColumnsOf(parts, issues, list, tracker, statuses);
	return (
		<>
			{parts.issueView === "list"
				? <IssueTable issues={issues} options={statuses} actions={actions} />
				: <IssueColumns columns={columns} showStatus={tracker === "github" && statuses === null} actions={actions} />}
			{truncated && <p className="board-foot">{describeTruncated(list, tracker)}</p>}
			{listed?.partial === true && <p className="board-foot">{describePartial(tracker)}</p>}
		</>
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

/** The custom filters ticked for the repository, as remembered. */
const tickedFilters = ({ state, repository }: BoardParts) => state.layout.issueFilters[repository] ?? [];

/** The saved filters ticked for the repository, as remembered. */
const tickedSavedFilters = ({ state, repository }: BoardParts) => state.layout.savedIssueFilters[repository] ?? [];

/** The menu of the board's custom and saved filters. */
const boardFilterMenu = (parts: BoardParts) => filterMenu(parts.board, parts.view.tracker, tickedFilters(parts), tickedSavedFilters(parts));

/** The list command with the filters that apply now, as the menu's foot shows it, or null while no list is shown. */
function boardListCommand({ view }: BoardParts): string | null {
	if (view.tracker === null || view.list === null) return null;
	return describeListCommand(view.list, view.tracker, filterIds(view.filters), filterIds(view.savedFilters), view.milestone?.id ?? null);
}

/**
 * The hint about filters, apart from the lists' hints, since Issue tracking
 * settings cannot add a filter: for each kind, ticked ones gone, or why
 * they could not be read.
 */
function boardFilterHint(parts: BoardParts): string | null {
	const { board, view } = parts;
	if (view.tracker !== "jira") return null;
	const menu = boardFilterMenu(parts);
	const failed = (group: FilterGroup) => menu.kind === "choices" && group.kind === "choices" && group.state === "failed" ? group.reason : null;
	const boardReason = menu.kind === "choices" ? failed(menu.board) : null;
	const savedReason = menu.kind === "choices" ? failed(menu.saved) : null;
	const lines = [
		board.goneFilters.length > 0 ? describeGoneFilters(board.goneFilters) : boardReason === null ? null : describeFiltersNotRead(boardReason),
		board.goneSavedFilters.length > 0 ? describeGoneSavedFilters(board.goneSavedFilters) : savedReason === null ? null : describeSavedFiltersNotRead(savedReason),
	].filter(line => line !== null);
	return lines.length === 0 ? null : lines.join(" ");
}

/** The board's title line: its name, when the list was read, Refresh, and New issue in the board's tracker (issue 635). */
function boardTitleLine({ store, repository, view, now }: BoardParts) {
	const { latest, reading, tracker } = view;
	const word = boardWord(view);
	return (
		<div className="board-title-line">
			<h1 className="workspace-title">{ISSUES_ROW_LABEL}</h1>
			{word && <span className="board-word" title={word.title}>{word.text}</span>}
			<span className="board-read">{reading ? "Reading" : latest !== null ? `Read ${describeAgo(latest.at, now)}` : ""}</span>
			<button type="button" className="button quiet board-refresh" disabled={reading} title="Read the list again" onClick={() => void store.refreshBoard(repository)}>Refresh</button>
			{tracker !== null && (
				<button type="button" className="button primary board-new-issue" title={`Create an issue in ${TRACKER_NAMES[tracker]}`} onClick={() => store.openDialog({ kind: "new-issue", repository, tracker })}>
					<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 2v8M2 6h8" /></svg>
					{NEW_ISSUE_LABEL}
				</button>
			)}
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

/** The toggles show the list shown, or, when none is set up, the remembered one. One that would show a list that is not set up is disabled, and points at that list's hint. */
function boardPickers(parts: BoardParts, hints: readonly BoardHint[], tracker: IssueTracker) {
	const { store, state, repository, view, board } = parts;
	const toggles = boardToggles(view.list ?? shownList(state.layout.issueLists[repository], []) ?? "sprint", view.hidden);
	const choices = boardTrackerChoices(board.trackers);
	return (
		<div className="board-pickers">
			{viewSwitch(parts)}
			<div className="board-toggles" role="group" aria-label="Filter">
				{(["sprint", "assigned"] as const).map(which => boardToggle(parts, hints, tracker, toggles[which], which))}
			</div>
			<CustomFiltersMenu repository={repository} menu={boardFilterMenu(parts)} board={board} ticked={tickedFilters(parts)} tickedSaved={tickedSavedFilters(parts)} command={boardListCommand(parts)} />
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

/** Board or List, as two buttons of which one is pressed. Choosing one is remembered for the repository. */
function viewSwitch({ store, repository, issueView }: BoardParts) {
	return (
		<div className="board-view-switch" role="group" aria-label="View">
			{ISSUE_VIEWS.map(one => (
				<button key={one} type="button" className="board-view-choice" aria-pressed={issueView === one} onClick={() => store.pickBoardView(repository, one)}>{VIEW_LABELS[one]}</button>
			))}
		</div>
	);
}

/** How much of the sprint is done, as a bar and in words, beside the summary. Only on a sprint list that found its sprint. */
function sprintBar({ view, board }: BoardParts) {
	const { list, good, tracker } = view;
	if (list === null || !isSprintList(list) || good?.result.outcome !== "found" || good.result.sprint === null || good.result.issues.length === 0) return null;
	const progress = sprintProgress(good.result.issues, tracker === "github" ? projectStatusesFor(good.result.issues, board.foundStatuses) : null);
	const words = describeSprintProgress(progress, good.result.truncated);
	return (
		<span className="board-progress">
			<span className="board-progress-bar" role="progressbar" aria-label="Sprint progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-valuetext={words}>
				<span className="board-progress-done" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
			</span>
			<span className="board-progress-words">{words}</span>
		</span>
	);
}

/** The line under the pickers when the Project's Status options were asked for and could not be read, on a Board laid out by them. */
function statusesHint({ board, view, issueView }: BoardParts): string | null {
	if (issueView !== "board" || view.tracker !== "github" || board.foundStatuses !== null) return null;
	return describeStatusesNotRead(board.statuses);
}

/** The quick filters, once a list was read: their choices are its issues, and those of the label's own read, which can go past where the list was cut off. */
function quickFiltersBar(parts: BoardParts) {
	const { store, repository, view, quick, label } = parts;
	// A picked milestone keeps the bar while its list is read, or when that read failed, so the pick can be changed or cleared.
	if (view.good === null && view.milestone === null) return null;
	const listed = view.good?.result.outcome === "found" ? view.good.result.issues : [];
	const labelled = label?.good?.result.outcome === "found" ? label.good.result.issues.filter(one => !listed.some(other => other.url === one.url)) : [];
	const issues = [...listed, ...labelled];
	return (
		<QuickFiltersBar
			filters={quick}
			issues={issues}
			onChange={filters => void store.setQuickFilters(repository, filters)}
			milestone={milestoneSelect(parts)}
			milestoneSet={view.milestone !== null}
			onClearMilestone={() => void store.pickBoardMilestone(repository, null)}
			waiting={view.good === null}
		/>
	);
}

/** The Milestone filter of the tracker shown, with the milestone remembered for the repository. */
function milestoneSelect({ store, state, repository, view, board }: BoardParts) {
	if (view.tracker === null) return null;
	const picked = state.layout.issueMilestones[repository];
	return <MilestoneSelect menu={milestoneMenu(board, view.tracker, picked)} tracker={view.tracker} picked={picked} onPick={milestone => void store.pickBoardMilestone(repository, milestone)} />;
}

/** The hint about the Milestone filter: the picked milestone is no longer open, or the milestones could not be read. */
function milestoneHint({ state, repository, view, board }: BoardParts): string | null {
	if (board.goneMilestone !== null) return describeGoneMilestone(board.goneMilestone);
	if (view.tracker === null) return null;
	const menu = milestoneMenu(board, view.tracker, state.layout.issueMilestones[repository]);
	return menu.kind === "choices" && menu.state === "failed" ? describeMilestonesNotRead(menu.reason) : null;
}

/** "Showing N of M" beside the summary while a quick filter is set. */
function shownWords({ view, label, quick }: BoardParts): string | null {
	if (!hasQuickFilters(quick) || view.good?.result.outcome !== "found" || view.good.result.issues.length === 0) return null;
	return describeShown(shownIssues(view.good, label, quick));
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
	return (
		<main className="workspace issues-board" aria-label={`Issues of ${parts.listed?.name ?? repository}`}>
			<header className="board-header">
				{boardTitleLine(parts)}
				{summaryLine(parts)}
				{view.tracker !== null && boardPickers(parts, hints, view.tracker)}
				{view.tracker !== null && quickFiltersBar(parts)}
				{headerHints(parts, hints, bodyLinks)}
			</header>
			<div className="board-main">
				<div className="board-body">{body}</div>
				{parts.board.details !== null && detailsPanel(parts, parts.board.details)}
			</div>
		</main>
	);
}

/**
 * The details panel beside the board. The issue as the board's list has it
 * now gives its actions, blockers, and labels; the sprint is named when the
 * list shown is the sprint the issue is in.
 */
function detailsPanel(parts: BoardParts, panel: DetailsPanel) {
	const { store, repository, view, now } = parts;
	const found = view.good?.result.outcome === "found" ? view.good.result : null;
	const listed = found?.issues.find(issue => showsListed(panel, issue)) ?? null;
	const sprint = listed === null ? null : describeSprint(sprintStateOf(parts, listed), listed.tracker);
	const close = () => {
		store.closeIssueDetails(repository);
		// The keyboard goes back to the title that opened it, when it is still on the board.
		focusIssueTitle(panel.target.url);
	};
	return (
		<IssueDetailsPanel
			key={repository}
			panel={panel}
			listed={listed}
			githubRepository={parts.githubRepository}
			sprint={sprint}
			actions={issueActions(parts)}
			now={now}
			onOpenLink={url => void store.openLink(url)}
			onOpenIssue={target => showDetails(parts, target)}
			onClose={close}
			onComment={body => store.postIssueComment(repository, body)}
		/>
	);
}

/** The line under the title: the summary, how many show under the quick filters, and a sprint's progress. */
function summaryLine(parts: BoardParts) {
	const summary = boardSummary(parts.view);
	const progress = sprintBar(parts);
	const shown = shownWords(parts);
	if (summary === null && progress === null) return null;
	return (
		<div className="board-summary-line">
			{summary !== null && <p className="board-summary">{summary}</p>}
			{shown !== null && <span className="board-shown">{shown}</span>}
			{progress}
		</div>
	);
}

/** The lines under the pickers: the label asked of the tracker, the lists not set up, the custom filters, and the Project's statuses. */
function headerHints(parts: BoardParts, hints: readonly BoardHint[], bodyLinks: boolean) {
	const { view } = parts;
	// The custom filters' line, then the milestone's.
	const filterHints = [boardFilterHint(parts), milestoneHint(parts)].filter(line => line !== null);
	const statusHint = statusesHint(parts);
	const labelHint = view.tracker === null || view.good?.result.outcome !== "found" ? null : describeLabelRead(parts.label, view.tracker, view.good.result.issues.length);
	const note = parts.board.moveNote;
	return (
		<>
			{note !== null && <p className={note.failed ? "board-hint board-move-note failed" : "board-hint board-move-note"} role={note.failed ? "alert" : "status"}>{note.text}</p>}
			{labelHint !== null && <p className="board-hint" role="status">{labelHint}</p>}
			{hints.map(hint => <p key={hint.id} id={hint.id} className="board-hint">{hint.text}</p>)}
			{filterHints.map(line => <p key={line} className="board-hint">{line}</p>)}
			{statusHint !== null && <p className="board-hint">{statusHint}</p>}
			{hints.length > 0 && !bodyLinks && (
				<div><button type="button" className="button quiet board-settings" onClick={parts.openTrackingSettings}>{OPEN_TRACKING_SETTINGS}</button></div>
			)}
		</>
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

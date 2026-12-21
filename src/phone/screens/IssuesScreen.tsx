import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type IssueList, listOf, togglesOf } from "../../shared/issue-lists";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { Repository } from "../../shared/model";
import type { QuickFilters } from "../../shared/quick-filters";
import { type BoardBody, type QuietBody, boardBodyOf, boardColumnsOf, boardHints, projectStatusesOf } from "../../mainview/issue-board-body";
import { TOGGLE_LABELS, describePartial, describeTruncated } from "../../mainview/issue-board-format";
import { type ShownColumn, describeStatusesNotRead } from "../../mainview/issue-view-format";
import { moveChoices } from "../../mainview/issue-move-format";
import { QUICK_FILTERS_TEXT, describeLabelRead, describeShown } from "../../mainview/quick-filter-format";
import { boardSummary, boardWord } from "../../mainview/components/issues-board-parts";
import { boardToggles, shownIssues } from "../../mainview/store/issue-board";
import { showsListed } from "../../mainview/store/issue-details";
import { boardStatuses, moveInputs, withMovesShown } from "../../mainview/store/issue-moves";
import { hasQuickFilters } from "../../shared/quick-filters";
import type { PhoneIssueBoard } from "../issue-board";
import { ISSUES_TEXT, choiceIssues, filtersSet, shownColumn } from "../issue-screen-format";
import { useBackCloses } from "../use-back-closes";
import { type ShownBoard, useIssueBoard } from "../use-issue-board";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { IssueFilters } from "./IssueFilters";
import { IssueMoveSheet } from "./IssueMoveSheet";
import { IssueRow } from "./IssueRow";
import { IssueView } from "./IssueView";
import { Chevron, ConnectionStatus, PullStrip, type Status } from "./parts";

export interface IssuesScreenProps {
	repository: Repository;
	issues: PhoneIssueBoard;
	/** The engine it reads with: another one after each new connection, which reads the board again. */
	engine: object | null;
	status: Status;
	onBack: () => void;
	onStart: (selector: string) => void;
	/** Open a worktree of this repository, by its id. */
	onOpenWorktree: (id: string) => void;
}

/** The sheets over the issues, Filters and Move to, and the open issue under them: each closes by the back gesture, the one on top first. */
function useSheets(issues: PhoneIssueBoard, issueOpen: boolean) {
	const [filtering, setFiltering] = useState(false);
	const [moving, setMoving] = useState<SuggestedIssue | null>(null);
	/** A move runs, so its sheet stays. */
	const running = useRef(false);
	const startMoving = (issue: SuggestedIssue) => {
		setMoving(issue);
		void issues.prepareMove(issue);
	};
	const stopMoving = () => {
		setMoving(null);
		issues.endMove();
	};
	useBackCloses(issueOpen, () => {
		if (moving !== null) {
			if (!running.current) stopMoving();
			return false;
		}
		issues.closeIssue();
		return true;
	});
	useBackCloses(filtering, () => {
		setFiltering(false);
		return true;
	});
	return { filtering, setFiltering, moving, startMoving, stopMoving, running };
}

/** The GitHub repository its numbers are of, and the Project set, each null when there is none or it is not read yet. */
function githubOf({ board }: ShownBoard): { githubRepository: string | null; githubProject: string | null } {
	return board.trackers?.ok ? board.trackers : { githubRepository: null, githubProject: null };
}

/** The open issue as the board lists it now, or null when it does not, or none is open. */
function listedIn({ board }: ShownBoard, known: readonly SuggestedIssue[]): SuggestedIssue | null {
	const panel = board.details;
	return panel === null ? null : withMovesShown(known, board.moving).find(issue => showsListed(panel, issue)) ?? null;
}

/**
 * A repository's issues (issue 919): the desktop's board, one column at a
 * time under tabs. An issue opens over it, so the list keeps its place.
 */
export function IssuesScreen({ repository, issues, engine, status, onBack, onStart, onOpenWorktree }: IssuesScreenProps) {
	const shown = useIssueBoard(issues, engine, status !== "not-connected");
	const { board, view } = shown;
	const panel = board.details;
	const { filtering, setFiltering, moving, startMoving, stopMoving, running } = useSheets(issues, panel !== null);
	const open = useCallback((issue: SuggestedIssue) => void issues.openIssue({ tracker: issue.tracker, key: issue.key, url: issue.url, title: issue.title }), [issues]);
	const { githubRepository, githubProject } = githubOf(shown);
	const known = choiceIssues(view, shown.label);
	const listed = listedIn(shown, known);
	const worktree = repository.worktrees.find(each => each.path === listed?.worktree?.path);
	return (
		<>
			<main className={panel === null ? "screen" : "screen covered"} data-screen="issues" inert={panel !== null}>
				<header className="header diff-header">
					<button type="button" className="back" aria-label="Back" onClick={onBack}><Chevron back size={20} /></button>
					<div className="worktree-title">
						<h1>{ISSUES_TEXT.title}</h1>
						<span className="row-detail">{repository.name}</span>
					</div>
					<ConnectionStatus status={status} />
				</header>
				<Board shown={shown} issues={issues} githubRepository={githubRepository} connected={status !== "not-connected"} onOpen={open} onFilters={() => setFiltering(true)} />
			</main>
			{panel !== null && (
				<IssueView
					panel={panel} listed={listed} sprint={sprintOf(shown, listed)} githubRepository={githubRepository} status={status} note={board.moveNote}
					onBack={issues.closeIssue} onStart={onStart} onOpenWorktree={worktree === undefined ? null : () => onOpenWorktree(worktree.id)}
					onMove={startMoving}
				/>
			)}
			{filtering && <IssueFilters quick={shown.quick} issues={known} trackers={board.trackers} tracker={view.tracker} onQuick={quick => void issues.setQuick(quick)} onTracker={tracker => void issues.pickTracker(tracker)} onClose={() => setFiltering(false)} />}
			{moving !== null && panel !== null && (
				<IssueMoveSheet
					issue={moving}
					choices={moveChoices(moving, moveInputs(board, moving.tracker, moving, { repository: githubRepository, project: githubProject }, boardStatuses(board, moving.tracker, known)))}
					onMove={target => issues.move(moving, target)}
					onRunning={now => { running.current = now; }}
					onClose={stopMoving}
				/>
			)}
		</>
	);
}

/** The sprint's name when the list shown is the sprint's, so the issue is in it. */
function sprintOf({ view }: ShownBoard, listed: SuggestedIssue | null): string | null {
	const result = view.good?.result;
	if (listed === null || view.list === null || !togglesOf(view.list).sprint || result?.outcome !== "found") return null;
	return result.sprint?.name ?? TOGGLE_LABELS.sprint;
}

interface BoardProps {
	shown: ShownBoard;
	issues: PhoneIssueBoard;
	githubRepository: string | null;
	connected: boolean;
	onOpen: (issue: SuggestedIssue) => void;
	onFilters: () => void;
}

/** What the body holds: the columns under the filters, or null when there is no issue to lay out. */
function columnsOf({ board, view, label, quick, column }: ShownBoard, body: BoardBody) {
	if (body.kind !== "issues") return null;
	const found = shownIssues(body.good, label, quick);
	const columns = boardColumnsOf(board, view, withMovesShown(found.issues, board.moving), body.list, body.tracker);
	return { found, columns, column: shownColumn(columns, column), showStatus: body.tracker === "github" && projectStatusesOf(view, board) === null };
}

/** Opens an issue from the column shown, which stays the one shown, also when a move takes its last issue away. */
function useOpenFrom(issues: PhoneIssueBoard, shown: ShownColumn | null, onOpen: (issue: SuggestedIssue) => void) {
	const column = shown?.id ?? null;
	return useCallback((issue: SuggestedIssue) => {
		if (column !== null) issues.pickColumn(column);
		onOpen(issue);
	}, [issues, column, onOpen]);
}

function Board({ shown, issues, githubRepository, connected, onOpen, onFilters }: BoardProps) {
	const { board, view } = shown;
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	const { pull, touch } = usePull(scroller, () => void issues.refresh());
	// The Timber's version is not known here, so an old one is named without it.
	const body = boardBodyOf(view, board.trackers, null);
	const laid = columnsOf(shown, body);
	const refreshing = view.reading && view.good !== null;
	const open = useOpenFrom(issues, laid?.column ?? null, onOpen);
	const pick = (id: string) => {
		issues.pickColumn(id);
		scroller.current?.scrollTo({ top: 0 });
	};
	return (
		<>
			{laid !== null && <ColumnTabs columns={laid.columns} chosen={laid.column} onPick={pick} />}
			<div ref={scroller} className="scroller issues-list" {...touch}>
				<PullStrip refreshing={refreshing} pull={pull} />
				{view.tracker !== null && <Controls shown={shown} issues={issues} connected={connected} onFilters={onFilters} />}
				<Lines shown={shown} found={laid?.found ?? null} />
				<NothingYet body={body} connected={connected} />
				{laid !== null && <Column laid={laid} githubRepository={githubRepository} onOpen={open} />}
				{body.kind === "issues" && laid !== null && <Foot body={body} truncated={laid.found.truncated} />}
			</div>
		</>
	);
}

/** In place of the columns: that the issues are read, or why there are none to show. */
function NothingYet({ body, connected }: { body: BoardBody; connected: boolean }) {
	if (body.kind === "quiet") return <Quiet body={body} />;
	if (body.kind === "issues") return null;
	return <p className="empty" role="status">{connected ? `${ISSUES_TEXT.reading}...` : ISSUES_TEXT.notConnected}</p>;
}

/** A tab per column, with its count. The row scrolls, and the first column with issues may start past its edge, so the one chosen is brought into view. */
function ColumnTabs({ columns, chosen, onPick }: { columns: readonly ShownColumn[]; chosen: ShownColumn | null; onPick: (id: string) => void }) {
	const row = useRef<HTMLDivElement>(null);
	useEffect(() => {
		row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [chosen?.id]);
	if (chosen === null) return null;
	return (
		<div ref={row} className="tabs" role="tablist" aria-label={ISSUES_TEXT.columns}>
			{columns.map(({ id, label, issues }) => (
				<button key={id} type="button" role="tab" className="tab" data-column={id} aria-selected={id === chosen.id} onClick={() => onPick(id)}>
					{label} <span className="issue-count">{issues.length}</span>
				</button>
			))}
		</div>
	);
}

/** The issues of the column shown, or that none match the filters. */
function Column({ laid, githubRepository, onOpen }: { laid: NonNullable<ReturnType<typeof columnsOf>> } & Pick<BoardProps, "githubRepository" | "onOpen">) {
	if (laid.found.issues.length === 0) return <Quiet body={{ ...QUICK_FILTERS_TEXT.noMatch }} />;
	const { column } = laid;
	if (column === null) return null;
	return (
		<div role="tabpanel" aria-label={column.label}>
			{column.issues.length === 0 && <p className="empty">{ISSUES_TEXT.emptyColumn}</p>}
			{column.issues.map(issue => <IssueRow key={issue.url} issue={issue} showStatus={laid.showStatus} githubRepository={githubRepository} onOpen={onOpen} />)}
		</div>
	);
}

/** Why there is nothing to list, in the desktop's words, with Timber's own and the command that signs in. */
export function Quiet({ body }: { body: Omit<QuietBody, "kind" | "settings"> }) {
	return (
		<div className="issues-quiet" role="status">
			<h2>{body.title}</h2>
			{body.text !== undefined && <p>{body.text}</p>}
			{body.detail != null && body.detail !== "" && <p>{body.detail}</p>}
			{body.command != null && <><div className="commit-label">Run this on the desktop</div><pre className="commands">{body.command}</pre></>}
		</div>
	);
}

function Foot({ body, truncated }: { body: Extract<BoardBody, { kind: "issues" }>; truncated: boolean }) {
	const partial = body.good.result.outcome === "found" && body.good.result.partial === true;
	return (
		<>
			{truncated && <p className="empty">{describeTruncated(body.list, body.tracker)}</p>}
			{partial && <p className="empty">{describePartial(body.tracker)}</p>}
		</>
	);
}

/** The two toggles that pick the list, search, and the button of the Filters sheet. */
function Controls({ shown, issues, connected, onFilters }: { shown: ShownBoard; issues: PhoneIssueBoard; connected: boolean; onFilters: () => void }) {
	const { view, quick } = shown;
	const list: IssueList = view.list ?? shown.list ?? "sprint";
	const toggles = boardToggles(list, view.hidden);
	const set = filtersSet(quick);
	const search = (text: string) => void issues.setQuick({ ...quick, text } satisfies QuickFilters);
	return (
		<div className="issue-controls">
			<div className="chips" role="group" aria-label={ISSUES_TEXT.lists}>
				{(["sprint", "assigned"] as const).map(which => (
					<button
						key={which} type="button" className="chip chip-start" data-toggle={which} aria-pressed={toggles[which].on} disabled={toggles[which].blockedBy !== null || !connected}
						onClick={() => void issues.pickList(listOf({ ...togglesOf(list), [which]: !toggles[which].on }))}
					>
						{TOGGLE_LABELS[which]}
					</button>
				))}
			</div>
			<div className="issue-search">
				<input type="search" id="issue-search" className="sheet-input" aria-label={QUICK_FILTERS_TEXT.search} placeholder={QUICK_FILTERS_TEXT.searchPlaceholder} maxLength={200} value={quick.text} onChange={event => search(event.target.value)} />
				<button type="button" className="chip chip-start" data-action="filters" aria-pressed={set > 0} onClick={onFilters}>{ISSUES_TEXT.filters}{set > 0 && ` (${set})`}</button>
			</div>
		</div>
	);
}

/** The lines over the list: what it is, how many show, a read that failed while the last list stays, and what is not set up. */
function Lines({ shown, found }: { shown: ShownBoard; found: ReturnType<typeof shownIssues> | null }) {
	const { view, board, label, quick } = shown;
	const word = boardWord(view);
	const statuses = view.tracker === "github" && board.foundStatuses === null ? describeStatusesNotRead(board.statuses) : null;
	const lines: ReactNode[] = [
		boardSummary(view),
		found !== null && hasQuickFilters(quick) ? describeShown(found) : null,
		view.tracker === null || found === null ? null : describeLabelRead(label, view.tracker, found.total),
		statuses,
		...boardHints(view, board).map(hint => hint.text),
	].filter(line => line !== null);
	return (
		<>
			{word !== null && <p className="issue-line failing" role="status"><b>{word.text}</b> {word.title}</p>}
			{lines.map((line, index) => <p key={index} className="issue-line">{line}</p>)}
		</>
	);
}

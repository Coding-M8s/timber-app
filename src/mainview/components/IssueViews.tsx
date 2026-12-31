import { useRef } from "react";
import type { RowSessionMark } from "../terminal-format";
import { SessionMark } from "./WorktreeRow";
import type { SuggestedIssue } from "../../shared/issue-search";
import { CHECK_OUT_LABEL } from "../check-out-format";
import { describeOpenIssue, issueKeyLabel } from "../issue-format";
import type { AllowedStatus } from "../../shared/issue-statuses";
import { CARD_LABEL_LIMIT, ROW_LABEL_LIMIT, type ShownColumn, issueStatusShown } from "../issue-view-format";
import { describeTitleAction } from "../issue-details-format";
import type { EditableField, FieldMenu, IssueFieldChange } from "../issue-fields-format";
import { BLOCKED_MARK, OPEN_WORKTREE_LABEL, START_WORK_LABEL, describeBlock } from "../start-work-format";
import { Assignee, IssueMilestone, LabelChips, PriorityMark } from "./IssueParts";
import { type AssignActions, AssigneeMenuButton, AssignToMe } from "./AssigneeMenu";
import { type CardDrag, type DragMoves, ColumnHint, DragGhost, useCardDrag } from "./BoardDrag";
import { MoveMenu } from "./MoveMenu";
import { describeMoveButton } from "../issue-move-format";
import { columnVerdict, steadyColumns } from "../card-drag";

/**
 * The issues board's two views of one list: a Board of columns of cards,
 * and a List of rows. Both offer the same per-issue actions: open the issue
 * in the browser, open its worktree, check out its pull request, or start
 * work on it. An issue's title opens its details beside the board
 * (./IssueDetailsPanel.tsx).
 */

/** An action of an issue: what it does, or why it cannot, as its tooltip. */
export interface CardAction {
	open: (() => void) | null;
	title: string;
}

/** What each issue offers, as the board decides it. */
export interface IssueActions {
	onOpen: (issue: SuggestedIssue) => void;
	onJump: (issue: SuggestedIssue) => (() => void) | null;
	onCheckOut: (issue: SuggestedIssue) => CardAction | null;
	onStart: (issue: SuggestedIssue) => CardAction | null;
	/** Open the issue's details beside the board. */
	onDetails: (issue: SuggestedIssue) => void;
	/** Whether the details beside the board are this issue's. */
	shown: (issue: SuggestedIssue) => boolean;
	/** The agent's mark of the issue's worktree, where the host has agents to show. */
	agentMark?: (issue: SuggestedIssue) => RowSessionMark | null;
	/** Whether the issue's details open beside the board; else its title opens it in the browser. */
	detailsHere: (issue: SuggestedIssue) => boolean;
	assign: AssignActions;
	/** Setting the issue's priority, sprint, milestone, and labels in the details panel (issue 634). */
	fields: FieldActions;
	/** Where the issue can move, getting ready to, and moving it (issue 631). */
	moves: DragMoves & {
		/** Whether the issue's move runs now. */
		moving: (issue: SuggestedIssue) => boolean;
	};
}

/** The menus of an issue's fields that can be set here. Sprint is missing when the board's sprint cannot be set. */
export interface FieldMenus {
	priority: FieldMenu;
	sprint: FieldMenu | null;
	milestone: FieldMenu;
	labels: FieldMenu;
}

/**
 * Setting an issue's fields from the details panel (issue 634): only an
 * issue the board lists whose details are read here, since Timber reads a
 * GitHub number in this repository, and one change of a field at a time.
 */
export interface FieldActions {
	/** The menus of the issue's fields, or null when they cannot be set here. */
	menus: (issue: SuggestedIssue) => FieldMenus | null;
	/** Whether a change of the field runs now. */
	busy: (issue: SuggestedIssue, field: EditableField) => boolean;
	onPick: (issue: SuggestedIssue, change: IssueFieldChange) => void;
}

/** The assignee with the Assign to menu, or as text when the issue cannot be assigned here. */
export function AssigneeControl({ issue, actions, className }: { issue: SuggestedIssue; actions: IssueActions; className: string }) {
	const { assign } = actions;
	const menu = assign.menu(issue);
	if (menu === null) return <Assignee name={issue.assignee} />;
	return <AssigneeMenuButton issue={issue} menu={menu} busy={assign.busy(issue)} className={className} onOpen={() => assign.onOpenMenu(issue)} onPick={choice => assign.onPick(issue, choice)} />;
}

/** A card's assignee: Assign to me when nobody has it and it can be assigned here. */
function CardAssignee({ issue, actions }: { issue: SuggestedIssue; actions: IssueActions }) {
	const { assign } = actions;
	if (issue.assignee !== null || assign.menu(issue) === null) return <Assignee name={issue.assignee} />;
	return <AssignToMe issue={issue} busy={assign.busy(issue)} onPick={() => assign.onPick(issue, { assignee: "me", name: "Me", current: false, me: true })} />;
}

/** An agent's mark, as on its worktree's row, with its words for a screen reader. */
export function AgentMark({ mark }: { mark: RowSessionMark }) {
	return <span className="issue-agent" role="img" aria-label={mark.words}><SessionMark mark={mark} /></span>;
}

function IssueAgent({ issue, actions }: { issue: SuggestedIssue; actions: IssueActions }) {
	const mark = actions.agentMark?.(issue) ?? null;
	return mark === null ? null : <AgentMark mark={mark} />;
}

/** The id of the details panel, which every title controls. */
export const DETAILS_PANEL_ID = "issue-details";

/** Give the keyboard to an issue's title on the board, when the board shows it. */
export function focusIssueTitle(url: string): boolean {
	const title = [...document.querySelectorAll<HTMLElement>(".issues-board [data-issue-url]")].find(element => element.dataset.issueUrl === url);
	title?.focus();
	return title !== undefined;
}

/** An issue's title, a button that opens its details beside the board, or the issue in the browser when its details are not read here. */
function IssueTitle({ issue, actions, className }: { issue: SuggestedIssue; actions: IssueActions; className: string }) {
	const here = actions.detailsHere(issue);
	const shown = here && actions.shown(issue);
	return (
		<button
			type="button"
			className={className}
			data-issue-url={issue.url}
			aria-expanded={here ? shown : undefined}
			aria-controls={shown ? DETAILS_PANEL_ID : undefined}
			title={describeTitleAction(here)}
			onClick={() => here ? actions.onDetails(issue) : actions.onOpen(issue)}
		>{issue.title}</button>
	);
}

function OpenInBrowser({ issue, onOpen }: { issue: SuggestedIssue; onOpen: () => void }) {
	const words = describeOpenIssue(issue.tracker, issue.key);
	return (
		<button type="button" className="icon-button issue-card-open" aria-label={words} title={words} onClick={onOpen}>
			<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
				<path d="M6.5 1.5h3v3M9.5 1.5L5 6M8 6.5v2.5a.5.5 0 0 1-.5.5h-6a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5H4" />
			</svg>
		</button>
	);
}

/** The Blocked mark, in words and not only color, whose tooltip says why. */
function BlockedMark({ issue }: { issue: SuggestedIssue }) {
	const block = describeBlock(issue);
	return block === null ? null : <span className="issue-card-blocked" title={block.mark}>{BLOCKED_MARK}</span>;
}

/** The Open worktree pill when the issue has a worktree; else Check out PR and Start work, as each applies. */
export function WorkActions({ issue, actions }: { issue: SuggestedIssue; actions: IssueActions }) {
	if (issue.worktree !== null) {
		const jump = actions.onJump(issue);
		return (
			<button
				type="button"
				className="issue-card-worktree"
				disabled={jump === null}
				title={jump === null ? `The worktree ${issue.worktree.path} is not in the list.` : `Open the worktree ${issue.worktree.branch ?? issue.worktree.path}`}
				onClick={jump ?? undefined}
			>
				<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2">
					<circle cx="2.5" cy="2" r="1.2" /><circle cx="2.5" cy="8" r="1.2" /><circle cx="7.5" cy="3.5" r="1.2" />
					<path d="M2.5 3.2v3.6M7.5 4.7c0 2-5 1.3-5 2.1" />
				</svg>
				<span className="issue-card-label">{OPEN_WORKTREE_LABEL}</span>
			</button>
		);
	}
	const checkOut = actions.onCheckOut(issue);
	const start = actions.onStart(issue);
	return (
		<>
			{checkOut !== null && (
				// The issue has an open pull request and no worktree here: it can be checked out for review.
				<button type="button" className="issue-card-start issue-card-check-out" title={checkOut.title} onClick={checkOut.open ?? undefined}>{CHECK_OUT_LABEL}</button>
			)}
			{start !== null && (
				<button type="button" className="issue-card-start issue-card-start-work" disabled={start.open === null} title={start.title} onClick={start.open ?? undefined}>+ {START_WORK_LABEL}</button>
			)}
		</>
	);
}

/** An issue's status in words, colored by its category. */
function StatusMark({ issue, options }: { issue: SuggestedIssue; options: readonly AllowedStatus[] | null }) {
	const status = issueStatusShown(issue, options);
	return <span className={`issue-card-status ${status.category}`}>{status.name}</span>;
}

/** The Move to menu of an issue, opened by `children`: a small button on a card, or the status in the List. */
function IssueMoveMenu({ issue, actions, className, children }: { issue: SuggestedIssue; actions: IssueActions; className: string; children: React.ReactNode }) {
	const { moves } = actions;
	return (
		<MoveMenu label={describeMoveButton(issue)} owner={issue.url} className={className} choices={moves.choices(issue)} onOpen={() => moves.prepare(issue)} onMove={target => moves.move(issue, target)}>
			{children}
		</MoveMenu>
	);
}

/** A card's classes: shown in the details panel, one that can be dragged to another column, being dragged, or moving now. */
function cardClass(issue: SuggestedIssue, actions: IssueActions, dragged: boolean): string {
	const movable = actions.moves.choices(issue).kind !== "none";
	return ["issue-card", actions.shown(issue) ? "shown" : "", movable ? "movable" : "", dragged ? "dragging" : "", actions.moves.moving(issue) ? "moving" : ""].filter(Boolean).join(" ");
}

function IssueCard({ issue, actions, showStatus, dragged, handlers }: { issue: SuggestedIssue; actions: IssueActions; showStatus: boolean; dragged: boolean; handlers: ReturnType<ReturnType<typeof useCardDrag>["handlers"]> }) {
	return (
		<li className={cardClass(issue, actions, dragged)} aria-busy={actions.moves.moving(issue) || undefined} {...handlers}>
			<div className="issue-card-line">
				<PriorityMark priority={issue.priority} />
				<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
				<BlockedMark issue={issue} />
				<IssueAgent issue={issue} actions={actions} />
				{showStatus ? <StatusMark issue={issue} options={null} /> : <span className="issue-card-status" />}
				<IssueMoveMenu issue={issue} actions={actions} className="icon-button issue-card-move">
					<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
						<path d="M1.5 5.5h8M7 3l2.5 2.5L7 8" />
					</svg>
				</IssueMoveMenu>
				<OpenInBrowser issue={issue} onOpen={() => actions.onOpen(issue)} />
			</div>
			<IssueTitle issue={issue} actions={actions} className="issue-card-title" />
			<LabelChips labels={issue.labels} limit={CARD_LABEL_LIMIT} />
			<IssueMilestone milestone={issue.milestone} quiet />
			<div className="issue-card-line issue-card-actions">
				<span className="issue-card-assignee"><CardAssignee issue={issue} actions={actions} /></span>
				<WorkActions issue={issue} actions={actions} />
			</div>
		</li>
	);
}

function BoardColumn({ column, showStatus, actions, drag, dragged, handlers }: {
	column: ShownColumn;
	showStatus: boolean;
	actions: IssueActions;
	drag: CardDrag | null;
	dragged: SuggestedIssue | null;
	handlers: ReturnType<typeof useCardDrag>["handlers"];
}) {
	const over = drag !== null && dragged !== null && drag.column === column.id;
	const verdict = over ? columnVerdict(dragged, actions.moves.choices(dragged), column) : null;
	return (
		<section
			className={["board-column", drag !== null ? "dropping" : "", verdict === null ? "" : `over ${verdict.kind}`].filter(Boolean).join(" ")}
			aria-label={`${column.label}, ${column.issues.length}`}
			data-column-id={column.id}
		>
			<header className="board-column-head">
				<span className={`board-column-dot ${column.category ?? "none"}`} aria-hidden="true" />
				<span className="board-column-name">{column.label}</span>
				<span className="board-column-count">{column.issues.length}</span>
				<span className="board-column-statuses" title={column.statuses.join(", ")}>{column.statuses.join(", ")}</span>
			</header>
			{verdict !== null && <ColumnHint verdict={verdict} />}
			<ul className="board-cards">
				{column.issues.map(issue => <IssueCard key={issue.url} issue={issue} actions={actions} showStatus={showStatus} dragged={drag?.url === issue.url} handlers={handlers(issue)} />)}
			</ul>
		</section>
	);
}

/**
 * The Board: one column per status (a Project's Status option, or a Jira
 * or Linear status), or for GitHub without a Project per status group, each
 * at least 240px wide; more than fit scroll sideways. A column of one
 * status leaves the status off its cards (`showStatus` false). A card is
 * dragged to another column to move the issue there (./BoardDrag.tsx); the
 * columns stay as they were while it is dragged.
 */
export function IssueColumns({ columns, showStatus, actions }: { columns: readonly ShownColumn[]; showStatus: boolean; actions: IssueActions }) {
	const { drag, handlers } = useCardDrag(actions.moves, id => columns.find(column => column.id === id));
	const atStart = useRef<ReadonlySet<string> | null>(null);
	atStart.current = drag === null ? null : atStart.current ?? new Set(columns.map(column => column.id));
	const shown = steadyColumns(columns, atStart.current);
	const dragged = drag === null ? null : columns.flatMap(column => column.issues).find(issue => issue.url === drag.url) ?? null;
	return (
		<div className={drag === null ? "board-columns" : "board-columns dragging"} style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(240px, 1fr))` }}>
			{shown.map(column => <BoardColumn key={column.id} column={column} showStatus={showStatus} actions={actions} drag={drag} dragged={dragged} handlers={handlers} />)}
			{drag !== null && dragged !== null && <DragGhost issue={dragged} drag={drag} />}
		</div>
	);
}

/** The List's column headings before its actions, whose heading only screen readers read. */
const TABLE_HEADINGS = ["Issue", "Title", "Status", "Assignee", "Priority", "Milestone", "Labels"];

/** The List: one row per issue, in the tracker's order, with its priority, milestone, and its first labels, the rest behind "+N more". */
export function IssueTable({ issues, options, actions }: { issues: readonly SuggestedIssue[]; options: readonly AllowedStatus[] | null; actions: IssueActions }) {
	return (
		<div className="issue-table-scroll">
			<table className="issue-table">
				<thead>
					<tr>
						{TABLE_HEADINGS.map(heading => <th key={heading} scope="col">{heading}</th>)}
						<th scope="col"><span className="visually-hidden">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{issues.map(issue => (
						<tr key={issue.url} className={actions.shown(issue) ? "issue-row shown" : "issue-row"} aria-busy={actions.moves.moving(issue) || undefined}>
							<td className="issue-row-key">
								<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
								<BlockedMark issue={issue} />
								<IssueAgent issue={issue} actions={actions} />
								<OpenInBrowser issue={issue} onOpen={() => actions.onOpen(issue)} />
							</td>
							<td className="issue-row-title"><IssueTitle issue={issue} actions={actions} className="issue-row-title-button" /></td>
							<td>
								<IssueMoveMenu issue={issue} actions={actions} className="issue-row-status">
									<StatusMark issue={issue} options={options} />
									<svg aria-hidden="true" className="issue-row-status-chevron" width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3.5l2.5 2.5L7 3.5" /></svg>
								</IssueMoveMenu>
							</td>
							<td><AssigneeControl issue={issue} actions={actions} className="issue-row-assignee" /></td>
							<td className="issue-row-priority"><PriorityMark priority={issue.priority} named /></td>
							<td className="issue-row-milestone"><IssueMilestone milestone={issue.milestone} /></td>
							<td><LabelChips labels={issue.labels} limit={ROW_LABEL_LIMIT} /></td>
							<td className="issue-row-actions"><WorkActions issue={issue} actions={actions} /></td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

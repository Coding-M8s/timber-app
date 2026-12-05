import type { SuggestedIssue } from "../../shared/issue-search";
import { CHECK_OUT_LABEL } from "../check-out-format";
import { describeOpenIssue, issueKeyLabel } from "../issue-format";
import type { AllowedStatus } from "../../shared/issue-statuses";
import { type ShownColumn, issueStatusShown } from "../issue-view-format";
import { describeTitleAction } from "../issue-details-format";
import { BLOCKED_MARK, OPEN_WORKTREE_LABEL, START_WORK_LABEL, describeBlock } from "../start-work-format";
import { Assignee, LabelChips } from "./IssueParts";
import { type AssignActions, AssigneeMenuButton, AssignToMe } from "./AssigneeMenu";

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
	/** Whether the issue's details open beside the board; else its title opens it in the browser. */
	detailsHere: (issue: SuggestedIssue) => boolean;
	assign: AssignActions;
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

/** The id of the details panel, which every title controls. */
export const DETAILS_PANEL_ID = "issue-details";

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

function IssueCard({ issue, actions, showStatus }: { issue: SuggestedIssue; actions: IssueActions; showStatus: boolean }) {
	return (
		<li className={actions.shown(issue) ? "issue-card shown" : "issue-card"}>
			<div className="issue-card-line">
				<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
				<BlockedMark issue={issue} />
				{showStatus ? <StatusMark issue={issue} options={null} /> : <span className="issue-card-status" />}
				<OpenInBrowser issue={issue} onOpen={() => actions.onOpen(issue)} />
			</div>
			<IssueTitle issue={issue} actions={actions} className="issue-card-title" />
			<LabelChips labels={issue.labels} limit={3} />
			<div className="issue-card-line issue-card-actions">
				<span className="issue-card-assignee"><CardAssignee issue={issue} actions={actions} /></span>
				<WorkActions issue={issue} actions={actions} />
			</div>
		</li>
	);
}

/**
 * The Board: one column per status group, or per Project Status option,
 * each at least 240px wide; more than fit scroll sideways.
 * A Project's column is one status, so its cards leave the status out.
 */
export function IssueColumns({ columns, byProject, actions }: { columns: readonly ShownColumn[]; byProject: boolean; actions: IssueActions }) {
	return (
		<div className="board-columns" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(240px, 1fr))` }}>
			{columns.map(column => (
				<section key={column.id} className="board-column" aria-label={`${column.label}, ${column.issues.length}`}>
					<header className="board-column-head">
						<span className={`board-column-dot ${column.category ?? "none"}`} aria-hidden="true" />
						<span className="board-column-name">{column.label}</span>
						<span className="board-column-count">{column.issues.length}</span>
						<span className="board-column-statuses" title={column.statuses.join(", ")}>{column.statuses.join(", ")}</span>
					</header>
					<ul className="board-cards">
						{column.issues.map(issue => <IssueCard key={issue.url} issue={issue} actions={actions} showStatus={!byProject} />)}
					</ul>
				</section>
			))}
		</div>
	);
}

/** The List's column headings before its actions, whose heading only screen readers read. */
const TABLE_HEADINGS = ["Issue", "Title", "Status", "Assignee", "Labels"];

/** The List: one row per issue, in the tracker's order, with every label. */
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
						<tr key={issue.url} className={actions.shown(issue) ? "issue-row shown" : "issue-row"}>
							<td className="issue-row-key">
								<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
								<BlockedMark issue={issue} />
								<OpenInBrowser issue={issue} onOpen={() => actions.onOpen(issue)} />
							</td>
							<td className="issue-row-title"><IssueTitle issue={issue} actions={actions} className="issue-row-title-button" /></td>
							<td><StatusMark issue={issue} options={options} /></td>
							<td><AssigneeControl issue={issue} actions={actions} className="issue-row-assignee" /></td>
							<td><LabelChips labels={issue.labels} /></td>
							<td className="issue-row-actions"><WorkActions issue={issue} actions={actions} /></td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

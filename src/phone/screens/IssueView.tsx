import { type RefObject, useRef } from "react";
import type { Blocker, LinkedPullRequest, SuggestedIssue } from "../../shared/issue-search";
import type { IssueComment, IssueDetails } from "../../shared/issue-details";
import { LabelChips } from "../../mainview/components/IssueParts";
import { issueKeyLabel } from "../../mainview/issue-format";
import { DETAILS_TEXT, describeCommentTime, describeDetailsFailure, describeMoreComments, describeOpenInTracker, describeTitleAction, detailChips, detailsHere } from "../../mainview/issue-details-format";
import { ASSIGN_MENU_LABEL } from "../../mainview/issue-assign-format";
import { MOVE_TO_LABEL } from "../../mainview/issue-move-format";
import { OPEN_WORKTREE_LABEL, START_WORK_LABEL, blockerLabel, describeBlock, startWorkChoice } from "../../mainview/start-work-format";
import type { DetailsPanel } from "../../mainview/store/issue-details";
import { ISSUES_TEXT } from "../issue-screen-format";
import type { Writing } from "../use-issue-writes";
import { useKeepPlace } from "../use-keep-place";
import { webLink } from "../../shared/terminal";
import { IssueCommentBox } from "./IssueCommentBox";
import { Chevron, ConnectionStatus, HeaderButtons, type Status } from "./parts";
import { OutArrow } from "../../mainview/components/WorktreeRow";

export interface IssueViewProps {
	panel: DetailsPanel;
	/** The issue as the board lists it now, or null when it does not. */
	listed: SuggestedIssue | null;
	/** The sprint the board shows, when the issue is in it. */
	sprint: string | null;
	githubRepository: string | null;
	status: Status;
	/** How the last move went, or null. */
	note: { text: string; failed: boolean } | null;
	onBack: () => void;
	/** New worktree with this issue chosen, by its selector. */
	onStart: (selector: string) => void;
	/** Open the issue's worktree, or null when the phone's list does not have it. */
	onOpenWorktree: ((path: string) => void) | null;
	onMove: (issue: SuggestedIssue) => void;
	/** Assign to and the comment box (issue 1166), or null while the desktop does not allow them. */
	writing: Writing | null;
	onAssign: (issue: SuggestedIssue) => void;
}

/**
 * One issue over the board: what its list knows at once, then the rest once
 * the desktop read it. The description and the comments are plain text, as
 * written: nothing in them is rendered, loaded, or run.
 */
export function IssueView(props: IssueViewProps) {
	const { panel, listed, status, onBack } = props;
	const { target, found, reading } = panel;
	const body = useRef<HTMLDivElement>(null);
	useKeepPlace(body as RefObject<HTMLElement | null>);
	const href = webLink(found?.url ?? target.url);
	const label = issueKeyLabel(target.tracker, target.key);
	return (
		<main className="screen issue-screen" data-screen="issue">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onBack}><Chevron back size={20} /></button>
				<div className="worktree-title"><h1>{label}</h1>{reading && <span className="row-detail" role="status">{DETAILS_TEXT.reading}</span>}</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div ref={body} className="scroller issue-body">
				<h2 className="pull-title">{found?.title ?? listed?.title ?? target.title}</h2>
				<MoveNote note={props.note} />
				{listed !== null && <IssueActions {...props} listed={listed} />}
				{listed === null && !reading && <p className="issue-note">{ISSUES_TEXT.gone}</p>}
				{href !== null && <a className="button-second" href={href} target="_blank" rel="noopener noreferrer">{describeOpenInTracker(target.tracker)}</a>}
				<dl className="issue-fields">
					{detailChips(listed, found, props.sprint).map(chip => <div key={chip.field}><dt>{chip.field}</dt><dd>{chip.value}</dd></div>)}
				</dl>
				<LabelChips labels={listed?.labels ?? null} />
				{listed !== null && <Links issue={listed} />}
				<DetailsFailure panel={panel} />
				{found !== null && <IssueText details={found} />}
				{found !== null && <IssueCommentBox target={target} writing={props.writing} connected={status !== "not-connected"} />}
			</div>
		</main>
	);
}

/** How the last move went. */
function MoveNote({ note }: Pick<IssueViewProps, "note">) {
	if (note === null) return null;
	return <p className={note.failed ? "issue-note failing" : "issue-note"} role={note.failed ? "alert" : "status"}>{note.text}</p>;
}

/** Why the issue's text could not be read, in the desktop's words. */
function DetailsFailure({ panel }: Pick<IssueViewProps, "panel">) {
	const failure = describeDetailsFailure(panel.latest, panel.target.tracker);
	if (failure === null) return null;
	return <div role="status"><p className="issue-note failing">{failure.title}</p>{failure.detail !== null && <p className="issue-note">{failure.detail}</p>}</div>;
}

/** What blocks the issue, and its pull requests, as its list knows them. */
function Links({ issue }: { issue: SuggestedIssue }) {
	return <><Blockers issue={issue} /><PullRequests pulls={issue.pullRequests ?? []} /></>;
}

/** Open worktree, or Start work with why it is off; then Move to. A closed issue offers no Start work: that needs an agreement the desktop asks for. */
function IssueActions({ listed, githubRepository, status, onStart, onOpenWorktree, onMove, writing, onAssign }: IssueViewProps & { listed: SuggestedIssue }) {
	const start = startWorkChoice(listed, githubRepository);
	const { worktree } = listed;
	const connected = status !== "not-connected";
	return (
		<div className="issue-actions">
			{worktree !== null && <button type="button" className="button-main" data-action="open-worktree" disabled={onOpenWorktree === null} onClick={() => onOpenWorktree?.(worktree.path)}>{OPEN_WORKTREE_LABEL}</button>}
			{start !== null && listed.status.category !== "closed" && (
				<>
					<button type="button" className="button-main" data-action="start-work" disabled={!start.ok || !connected} onClick={() => start.ok && onStart(start.selector)}>{START_WORK_LABEL}</button>
					{!start.ok && <p className="issue-note" data-blocker="start-work">{start.reason}</p>}
				</>
			)}
			<button type="button" className="button-second" data-action="move" disabled={!connected} onClick={() => onMove(listed)}>{MOVE_TO_LABEL}</button>
			{writing !== null && <AssignButton listed={listed} githubRepository={githubRepository} connected={connected} onAssign={onAssign} />}
		</div>
	);
}

/** Assign to, or why this issue takes neither an assignee nor a comment here: on GitHub, Timber takes a number as this repository's. */
function AssignButton({ listed, githubRepository, connected, onAssign }: { listed: SuggestedIssue; githubRepository: string | null; connected: boolean; onAssign: (issue: SuggestedIssue) => void }) {
	if (!detailsHere(listed.tracker, listed.url, githubRepository)) return <p className="issue-note" data-blocker="assign">{describeTitleAction(false)}</p>;
	return <button type="button" className="button-second" data-action="assign" disabled={!connected} onClick={() => onAssign(listed)}>{ASSIGN_MENU_LABEL}</button>;
}

/** A line that opens in the browser when its address can be a link, and is text when it cannot. */
function OutRow({ url, name, detail }: { url: string; name: string; detail: string }) {
	const href = webLink(url);
	const inside = <span className="row-text"><span className="pull-name">{name}</span><span className="row-detail">{detail}</span></span>;
	if (href === null) return <div className="row pull-row">{inside}</div>;
	return <a className="row pull-row" href={href} target="_blank" rel="noopener noreferrer">{inside}<OutArrow /></a>;
}

function Blockers({ issue }: { issue: SuggestedIssue }) {
	const block = describeBlock(issue);
	if (block === null) return null;
	const blockers: readonly Blocker[] = issue.blockedBy ?? [];
	return (
		<section aria-label={DETAILS_TEXT.blocked}>
			<h3 className="group-name">{DETAILS_TEXT.blocked}</h3>
			{blockers.length === 0 && <p className="issue-note">{block.mark}</p>}
			{blockers.map(blocker => <OutRow key={blocker.url} url={blocker.url} name={blocker.title} detail={blockerLabel(issue, blocker)} />)}
		</section>
	);
}

function PullRequests({ pulls }: { pulls: readonly LinkedPullRequest[] }) {
	if (pulls.length === 0) return null;
	return (
		<section aria-label="Pull requests">
			<h3 className="group-name">Pull requests</h3>
			{pulls.map(pull => <OutRow key={pull.url} url={pull.url} name={`#${pull.number}`} detail={pull.branch} />)}
		</section>
	);
}

function IssueText({ details }: { details: IssueDetails }) {
	return (
		<>
			<section aria-label={DETAILS_TEXT.description}>
				<h3 className="group-name">{DETAILS_TEXT.description}</h3>
				<div className="pull-text">{details.description ?? DETAILS_TEXT.noDescription}</div>
			</section>
			<section aria-label={DETAILS_TEXT.comments}>
				<h3 className="group-name">{DETAILS_TEXT.comments}</h3>
				{details.moreComments && <p className="issue-note">{describeMoreComments(details.tracker)}</p>}
				{details.comments.length === 0 && <p className="issue-note">{DETAILS_TEXT.noComments}</p>}
				{details.comments.map(comment => <Comment key={comment.id} comment={comment} />)}
			</section>
		</>
	);
}

function Comment({ comment }: { comment: IssueComment }) {
	const time = describeCommentTime(comment.createdAt, Date.now());
	return (
		<div className="issue-comment">
			<p className="pull-who"><b>{comment.author ?? DETAILS_TEXT.unknownAuthor}</b> {time !== null && <time className="row-detail" dateTime={comment.createdAt ?? undefined} title={time.title}>{time.text}</time>}</p>
			<p className="pull-text">{comment.body}</p>
		</div>
	);
}

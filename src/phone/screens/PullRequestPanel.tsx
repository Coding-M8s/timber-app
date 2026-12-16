import { type ReactNode, useLayoutEffect, useRef } from "react";
import type { Worktree } from "../../shared/model";
import type { PullRequestComment } from "../../shared/pull-request-comments";
import { type PullRequestList, pullRequestOf } from "../../shared/pull-requests";
import { type TerminalSession, webLink } from "../../shared/terminal";
import { OutArrow, Marker } from "../../mainview/components/WorktreeRow";
import { ProgressMark } from "../../mainview/components/ProgressMark";
import { DETAILS_TEXT, ISSUE_COMMENTS_HEADING, describeCommentTime } from "../../mainview/issue-details-format";
import { ISSUE_HEADING, TRACKER_NAMES, UNASSIGNED } from "../../mainview/issue-format";
import {
	type PullRequestTabView, CHECKS_HEADING, DESCRIPTION_HEADING, NO_DESCRIPTION, OPEN_IN_BROWSER, REVIEW_HEADING, RUN_STATUS_LABELS, describeOpenCheck, describePullRequestTab, failingFirst,
} from "../../mainview/pull-request-tab-format";
import {
	type CommentThread, COMMENTS_HEADING, OUTDATED, RESOLVED, describeAuthor, describeBody, describeThreadLabel, describeThreadWhere,
} from "../../mainview/review-comments-format";
import { type PullSection, describePullComments, headingWithCount } from "../pull-comments";
import { type IssueView, describeIssueView } from "../pull-issue";
import { phonePullLine, type PhonePullLine, phoneRowLook } from "../workspace-rows";
import { useKeepPlace } from "../use-keep-place";
import { useSpot } from "../use-spot";
import type { PullTab } from "../use-pull-tab";
import { Chevron } from "./parts";

/**
 * The Pull request tab of the Worktree screen (issue 819): the worktree's pull
 * request as Timber last read it, read-only, with the checks first, then the
 * review, every comment, and the description, and then the worktree's linked
 * issue. It says what the desktop's Pull request tab says, in the words of
 * src/mainview, and links open in the browser only through `webLink`. Every
 * text from the host or the tracker is drawn as plain text, never as markup.
 * Each section folds; what is folded is kept by the screen (see ../use-pull-tab.ts).
 */

/** The line under the Worktree screen's header on every tab: the pull request's number and markers, or the quiet word. Pressing it opens the tab. */
export function PullLine({ worktree, list, sessions, onOpen }: { worktree: Worktree; list: PullRequestList | undefined; sessions: readonly TerminalSession[]; onOpen: () => void }) {
	// Its look is the Workspace row's own, so the line reads as the row does. It stays on every tab, so the tabs do not move.
	const line = phonePullLine(phoneRowLook(worktree, list, sessions));
	if (line === null) return null;
	return (
		<button type="button" className="row pull-line" data-action="open-pull-request" aria-label={line.label} onClick={onOpen}>
			{line.progress !== null && <ProgressMark progress={line.progress} />}
			{line.text !== null && <span className="row-sub">{line.text}</span>}
			<LineFlags line={line} />
			<Chevron />
		</button>
	);
}

function LineFlags({ line }: { line: PhonePullLine }) {
	if (line.markers.length === 0 && line.problem === null) return null;
	return (
		<span className="row-flags">
			{line.markers.map(marker => <Marker key={marker.kind} marker={marker} />)}
			{line.problem !== null && <span className="row-flag failing row-pull-problem">{line.problem}</span>}
		</span>
	);
}

export interface PullRequestPanelProps {
	worktree: Worktree;
	list: PullRequestList | undefined;
	pull: PullTab;
}

/** The tab's panel. Its scroll place is kept through a turn, and through folding a section. */
export function PullRequestPanel({ worktree, list, pull }: PullRequestPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	useSpot(scroller, pull.spot, pull.settled);
	useKeepPlace(scroller);
	const pressed = useHeldHeading(scroller);
	const view = describePullRequestTab(list, pullRequestOf(list, worktree.path), worktree.branch);
	const issue = describeIssueView(worktree.issue, pull.issue, pull.details);
	return (
		<div ref={scroller} className="scroller pull-screen" role="tabpanel" data-panel="pull-request">
			{view.kind === "found" ? <FoundSections view={view} worktree={worktree} pull={pull} onPress={pressed} /> : <Quiet view={view} />}
			{issue !== null && <IssueSections issue={issue} pull={pull} onPress={pressed} />}
		</div>
	);
}

/**
 * Pressing a section's heading never moves what is above it: the heading's place on screen is put back after the
 * section folds or opens, which changes the height below it. Returns what a heading's press calls first.
 */
function useHeldHeading(scroller: { current: HTMLDivElement | null }) {
	const held = useRef<{ heading: HTMLElement; top: number } | null>(null);
	useLayoutEffect(() => {
		const keep = held.current;
		held.current = null;
		if (keep === null || scroller.current === null) return;
		const moved = keep.heading.getBoundingClientRect().top - keep.top;
		if (moved !== 0) scroller.current.scrollTop += moved;
	});
	return (heading: HTMLElement) => {
		held.current = { heading, top: heading.getBoundingClientRect().top };
	};
}

/** The pull request is not there to show: why, in the desktop's words. */
function Quiet({ view }: { view: Exclude<PullRequestTabView, { kind: "found" }> }) {
	return (
		<div className="pull-block">
			<h2 className="pull-title">{view.title}</h2>
			<p className="pull-line-text">{view.text}</p>
		</div>
	);
}

interface FoldProps {
	section: PullSection;
	heading: string;
	count: number | null;
	pull: PullTab;
	onPress: (heading: HTMLElement) => void;
	children: ReactNode;
}

/** A heading that is a button, at least 44px high, folding the section under it. A folded section is not drawn. */
function Fold({ section, heading, count, pull, onPress, children }: FoldProps) {
	const open = !pull.folded.has(section);
	const body = `pull-${section}`;
	return (
		<>
			<h3 className="group-name">
				<button type="button" className="pull-fold" data-section={section} aria-expanded={open} aria-controls={body} onClick={event => {
					onPress(event.currentTarget);
					pull.toggle(section);
				}}>
					{headingWithCount(heading, count)}
					<Chevron />
				</button>
			</h3>
			{open && <div id={body}>{children}</div>}
		</>
	);
}

type FoundView = Extract<PullRequestTabView, { kind: "found" }>;

function FoundSections({ view, worktree, pull, onPress }: { view: FoundView; worktree: Worktree; pull: PullTab; onPress: FoldProps["onPress"] }) {
	const { pullRequest } = view;
	const link = webLink(pullRequest.url);
	const comments = describePullComments(pull.comments, worktree.branch, pullRequest.number);
	return (
		<>
			<div className="pull-block">
				<h2 className="pull-title">{view.heading}</h2>
				<p className="pull-meta">
					<span className="pull-state">{view.state}</span>
					<span>#{pullRequest.number}</span>
					<span>{view.base}</span>
				</p>
				{link !== null && <a className="button-second" href={link} target="_blank" rel="noopener noreferrer" title={view.openTitle}>{OPEN_IN_BROWSER}</a>}
			</div>
			<Fold section="checks" heading={CHECKS_HEADING} count={pullRequest.checks.runs.length} pull={pull} onPress={onPress}>
				<p className={view.checks.warning ? "pull-said failing" : "pull-said"}>{view.checks.text}</p>
				{failingFirst(pullRequest.checks.runs).map((run, index) => (
					<PullRow key={`${index}\0${run.name}`} name={run.name} state={RUN_STATUS_LABELS[run.status]} failing={run.status === "failing"} url={run.url} open={describeOpenCheck(run)} />
				))}
			</Fold>
			<Fold section="review" heading={REVIEW_HEADING} count={view.reviewers.length} pull={pull} onPress={onPress}>
				<p className={view.review.warning ? "pull-said failing" : "pull-said"}><b>{view.review.label}.</b> {view.review.sentence}</p>
				{view.reviewers.map((reviewer, index) => (
					<PullRow key={`${index}\0${reviewer.name}`} name={reviewer.name} kind={reviewer.kind} state={reviewer.state} failing={reviewer.warning} url={reviewer.url} open={reviewer.openTitle} />
				))}
				{view.reviewersNote !== null && <p className="pull-said">{view.reviewersNote}</p>}
			</Fold>
			<Fold section="comments" heading={COMMENTS_HEADING} count={comments.count} pull={pull} onPress={onPress}>
				{comments.state !== null && <p className={comments.state.problem ? "pull-said failing" : "pull-said"} role="status">{comments.state.text}</p>}
				{comments.state?.detail != null && <p className="pull-said">{comments.state.detail}</p>}
				{comments.threads.map(thread => <Thread key={thread.root.id} thread={thread} />)}
			</Fold>
			<Fold section="description" heading={DESCRIPTION_HEADING} count={null} pull={pull} onPress={onPress}>
				<div className="pull-block pull-text">{pullRequest.description === "" ? NO_DESCRIPTION : pullRequest.description}</div>
			</Fold>
		</>
	);
}

interface PullRowProps {
	name: string;
	/** A team or a bot, said beside a reviewer's name. */
	kind?: "team" | "bot" | null;
	state: string;
	failing: boolean;
	url: string | null;
	/** What the link does, in the desktop's words. */
	open: string;
}

/** A check or a reviewer: its name and where it stands, and an arrow when it opens in the browser. A link the page cannot open is drawn without one. */
function PullRow({ name, kind = null, state, failing, url, open }: PullRowProps) {
	const href = url === null ? null : webLink(url);
	const inside = (
		<>
			<span className="row-text"><span className="pull-name">{name}{kind !== null && <> <span className="row-detail">{kind}</span></>}</span></span>
			<span className={failing ? "row-detail failing" : "row-detail"}>{state}</span>
			{href === null ? <span className="pull-no-link" /> : <OutArrow />}
		</>
	);
	if (href === null) return <div className="row pull-row">{inside}</div>;
	return <a className="row pull-row" href={href} target="_blank" rel="noopener noreferrer" aria-label={`${open}, ${state}`} title={open}>{inside}</a>;
}

/** One thread of comments: where it is, if it is on a file, and its flags, then each comment. */
function Thread({ thread }: { thread: CommentThread }) {
	const { root } = thread;
	const where = describeThreadWhere(root);
	const parts: ReactNode[] = [];
	if (where?.note != null) parts.push(where.note);
	if (root.outdated) parts.push(<span key="outdated" className="pull-outdated">{OUTDATED}</span>);
	if (root.resolved === true) parts.push(RESOLVED);
	return (
		<section className="pull-thread" aria-label={describeThreadLabel(thread)}>
			{(where !== null || parts.length > 0) && (
				<p className="pull-where">
					{where !== null && <span className="commit-path">{where.place}</span>}
					{parts.length > 0 && <span className="row-detail">{joined(parts)}</span>}
				</p>
			)}
			<ul>
				{[root, ...thread.replies].map(comment => <CommentItem key={comment.id} comment={comment} />)}
			</ul>
		</section>
	);
}

/** The parts with " · " between them, and nowhere else. */
function joined(parts: readonly ReactNode[]): ReactNode[] {
	return parts.flatMap((part, index) => index === 0 ? [part] : [" · ", part]);
}

function CommentItem({ comment }: { comment: PullRequestComment }) {
	const time = describeCommentTime(comment.createdAt, Date.now());
	return (
		<li>
			<p className="pull-who"><b>{describeAuthor(comment)}</b> {time !== null && <time className="row-detail" dateTime={comment.createdAt} title={time.title}>{time.text}</time>}</p>
			<p className={comment.deleted ? "pull-text deleted" : "pull-text"}>{describeBody(comment)}</p>
		</li>
	);
}

function IssueSections({ issue, pull, onPress }: { issue: IssueView; pull: PullTab; onPress: FoldProps["onPress"] }) {
	return (
		<>
			<Fold section="issue" heading={ISSUE_HEADING} count={null} pull={pull} onPress={onPress}>
				<IssueBlock view={issue} />
			</Fold>
			{issue.body.kind === "found" && (
				<Fold section="issue-comments" heading={ISSUE_COMMENTS_HEADING} count={issue.count} pull={pull} onPress={onPress}>
					<IssueComments body={issue.body} />
				</Fold>
			)}
		</>
	);
}

/** The issue's title, status, and assignee, or why they are not known, with its link and its description. */
function IssueBlock({ view }: { view: IssueView }) {
	const { issue, body } = view;
	const found = issue.issue;
	const href = issue.url === null || issue.openTitle === null ? null : webLink(issue.url);
	return (
		<div className="pull-block">
			{found !== null ? (
				<>
					<p className="pull-title pull-issue-title">{found.title}</p>
					<p className="pull-meta"><span>{TRACKER_NAMES[found.tracker]} {issue.text}</span><span>{found.assignee ?? UNASSIGNED}</span></p>
				</>
			) : (
				<p className={issue.warning ? "pull-line-text failing" : "pull-line-text"}>
					<b>{issue.text}</b>{issue.problem !== null && <>, {issue.problem}</>} {issue.sentence}
				</p>
			)}
			{href !== null && <a className="button-second" href={href} target="_blank" rel="noopener noreferrer" title={issue.openTitle ?? undefined}>{OPEN_IN_BROWSER}</a>}
			<IssueBody body={body} />
		</div>
	);
}

function IssueBody({ body }: { body: IssueView["body"] }) {
	switch (body.kind) {
		case "unlinked": return null;
		case "waiting": return <p className="pull-line-text">{DETAILS_TEXT.reading}</p>;
		case "elsewhere": return <p className="pull-line-text">{body.sentence}</p>;
		case "failed": return (
			<>
				<p className="pull-line-text failing">{body.title}</p>
				{body.detail !== null && <p className="pull-line-text">{body.detail}</p>}
			</>
		);
		case "found": return <div className="pull-text pull-issue-text">{body.description === "" ? DETAILS_TEXT.noDescription : body.description}</div>;
	}
}

function IssueComments({ body }: { body: Extract<IssueView["body"], { kind: "found" }> }) {
	if (body.comments.length === 0) return <p className="pull-said">{DETAILS_TEXT.noComments}</p>;
	return (
		<>
			{body.comments.map(comment => {
				const time = describeCommentTime(comment.createdAt, Date.now());
				return (
					<section key={comment.id} className="pull-thread">
						<p className="pull-who"><b>{comment.author ?? DETAILS_TEXT.unknownAuthor}</b> {time !== null && <time className="row-detail" dateTime={comment.createdAt ?? undefined} title={time.title}>{time.text}</time>}</p>
						<p className="pull-text">{comment.body}</p>
					</section>
				);
			})}
			{body.moreSentence !== null && <p className="pull-said">{body.moreSentence}</p>}
		</>
	);
}

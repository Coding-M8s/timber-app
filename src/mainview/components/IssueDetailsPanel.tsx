import { type KeyboardEvent, useEffect, useId, useState } from "react";
import type { IssueComment, IssueDetails } from "../../shared/issue-details";
import type { Blocker, SuggestedIssue } from "../../shared/issue-search";
import { issueKeyLabel } from "../issue-format";
import {
	DETAILS_TEXT, type DetailChip, escapeCloses, describeCommentCommand, describeCommentOutcome, describeCommentTime, describeDetailsFailure, describeMoreComments,
	describeOpenInTracker, describePanel, describeTitleAction, detailChips, detailsHere,
} from "../issue-details-format";
import { blockerLabel, describeBlock } from "../start-work-format";
import type { DetailsPanel, DetailsTarget } from "../store/issue-details";
import { Assignee, Initials, LabelChips } from "./IssueParts";
import { AssigneeControl, DETAILS_PANEL_ID, type IssueActions, WorkActions } from "./IssueViews";

/** Put the keyboard on the panel's title once it is drawn, as after a title or a blocker opened it. */
export function focusDetailsTitle(): void {
	requestAnimationFrame(() => document.querySelector<HTMLElement>(`#${DETAILS_PANEL_ID} .issue-details-title`)?.focus());
}
import { MarkdownView } from "./MarkdownView";

/**
 * An issue's details beside the issues board, in the mock's order: the key
 * and a link to the tracker, the title, the issue's work actions, Blocked
 * with its blockers, the description, its fields read-only in a chip bar,
 * then the comments and a box to post one. What the board's list knows of
 * the issue shows at once; the rest comes from `timber __app-issue <key>
 * --details`. Every text is from the tracker: shown as text, and Markdown
 * rendered without raw HTML, its links opened only in the browser.
 */
export interface DetailsPanelProps {
	panel: DetailsPanel;
	/** The issue as the board's list has it now, or null when the list does not have it. */
	listed: SuggestedIssue | null;
	/** The sprint the board shows, when the issue is in it. */
	sprint: string | null;
	/** The selected remote's GitHub repository, whose issues alone are read here. */
	githubRepository: string | null;
	actions: IssueActions;
	now: number;
	onOpenLink: (url: string) => void;
	onOpenIssue: (target: DetailsTarget) => void;
	onClose: () => void;
	/** Post a comment; true when it was added, and the box empties. */
	onComment: (body: string) => Promise<boolean>;
}

export function IssueDetailsPanel(props: DetailsPanelProps) {
	const { panel, listed, onClose } = props;
	const { target, found } = panel;
	const onKeyDown = (event: KeyboardEvent) => {
		const typed = event.target instanceof HTMLTextAreaElement ? event.target.value : null;
		if (!escapeCloses(event.key, event.defaultPrevented, typed)) return;
		event.preventDefault();
		onClose();
	};
	const title = found?.title ?? listed?.title ?? target.title;
	return (
		<aside id={DETAILS_PANEL_ID} className="issue-details" aria-label={describePanel(target.tracker, target.key)} onKeyDown={onKeyDown}>
			<div className="issue-details-head">
				<span className="issue-card-key">{issueKeyLabel(target.tracker, target.key)}</span>
				{panel.reading && <span className="issue-details-reading" role="status">{DETAILS_TEXT.reading}</span>}
				<button type="button" className="button quiet issue-details-open" onClick={() => props.onOpenLink(found?.url ?? target.url)}>{describeOpenInTracker(target.tracker)}</button>
				<button type="button" className="icon-button issue-details-close" aria-label={DETAILS_TEXT.close} title={DETAILS_TEXT.close} onClick={onClose}>
					<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M3 3l6 6M9 3l-6 6" /></svg>
				</button>
			</div>
			<h2 className="issue-details-title" tabIndex={-1}>{title}</h2>
			{listed !== null && <div className="issue-details-actions"><WorkActions issue={listed} actions={props.actions} /></div>}
			{listed !== null && <BlockedSection issue={listed} githubRepository={props.githubRepository} onOpenLink={props.onOpenLink} onOpenIssue={props.onOpenIssue} />}
			<DetailsBody {...props} />
		</aside>
	);
}

/** Blocked, with each blocker: one here opens in the panel, another in the browser. Nothing when the issue is not blocked. */
function BlockedSection({ issue, githubRepository, onOpenLink, onOpenIssue }: {
	issue: SuggestedIssue;
	githubRepository: string | null;
	onOpenLink: (url: string) => void;
	onOpenIssue: (target: DetailsTarget) => void;
}) {
	const block = describeBlock(issue);
	if (block === null) return null;
	const blockers = issue.blockedBy ?? [];
	const here = (blocker: Blocker) => detailsHere(issue.tracker, blocker.url, githubRepository);
	const open = (blocker: Blocker) => here(blocker)
		? onOpenIssue({ tracker: issue.tracker, key: blocker.key, url: blocker.url, title: blocker.title })
		: onOpenLink(blocker.url);
	return (
		<section className="issue-details-blocked" aria-label={DETAILS_TEXT.blocked}>
			<h3 className="issue-details-subtitle">{DETAILS_TEXT.blocked}</h3>
			{blockers.length === 0
				? <p className="issue-details-note">{block.reason}</p>
				: (
					<ul className="issue-details-blockers">
						{blockers.map(blocker => (
							<li key={blocker.url}>
								<button type="button" className="issue-details-blocker" title={describeTitleAction(here(blocker))} onClick={() => open(blocker)}>
									<span className="issue-card-key">{blockerLabel(issue, blocker)}</span>
									<span className="issue-details-blocker-title">{blocker.title}</span>
								</button>
							</li>
						))}
					</ul>
				)}
		</section>
	);
}

/** What the read gives: why it is missing, or the description, the fields, and the comments with the box. */
function DetailsBody(props: DetailsPanelProps) {
	const { panel, listed, sprint } = props;
	const failure = describeDetailsFailure(panel.latest, panel.target.tracker);
	const chips = detailChips(listed, panel.found, sprint);
	return (
		<>
			{failure !== null && (
				<div className="issue-details-failure" role="status">
					<p>{failure.title}</p>
					{failure.detail !== null && <p className="issue-details-note">{failure.detail}</p>}
				</div>
			)}
			{panel.found !== null && <Description details={panel.found} onOpenLink={props.onOpenLink} />}
			<ChipBar chips={chips} labels={listed?.labels ?? null} listed={listed} actions={props.actions} />
			{panel.found !== null && <Comments details={panel.found} now={props.now} onOpenLink={props.onOpenLink} />}
			{panel.found !== null && <CommentBox {...props} />}
		</>
	);
}

function Description({ details, onOpenLink }: { details: IssueDetails; onOpenLink: (url: string) => void }) {
	return (
		<section className="issue-details-section" aria-label={DETAILS_TEXT.description}>
			<h3 className="issue-details-subtitle">{DETAILS_TEXT.description}</h3>
			{details.description === null
				? <p className="issue-details-note">{DETAILS_TEXT.noDescription}</p>
				: <MarkdownView text={details.description} path="" onOpenLink={onOpenLink} />}
		</section>
	);
}

/**
 * The fields: each chip names its field to screen readers and in its
 * tooltip, then the labels. Assignee opens the Assign to menu when the
 * board lists the issue; the others are read-only until issues 631 and 634.
 */
function ChipBar({ chips, labels, listed, actions }: { chips: readonly DetailChip[]; labels: readonly string[] | null; listed: SuggestedIssue | null; actions: IssueActions }) {
	return (
		<div className="issue-details-chips">
			<ul className="issue-details-chip-list" aria-label="Fields">
				{chips.map(chip => (
					<li key={chip.field} className={chip.category === undefined ? "issue-details-chip" : `issue-details-chip status ${chip.category}`} title={chip.field}>
						<span className="visually-hidden">{chip.field}: </span>
						{chip.field !== "Assignee"
							? chip.value
							: listed === null
								? <Assignee name={chip.value === "Unassigned" ? null : chip.value} />
								: <AssigneeControl issue={{ ...listed, assignee: chip.value === "Unassigned" ? null : chip.value }} actions={actions} className="issue-details-assignee" />}
					</li>
				))}
			</ul>
			<LabelChips labels={labels} />
		</div>
	);
}

function CommentItem({ comment, now, onOpenLink }: { comment: IssueComment; now: number; onOpenLink: (url: string) => void }) {
	const author = comment.author ?? DETAILS_TEXT.unknownAuthor;
	const time = describeCommentTime(comment.createdAt, now);
	return (
		<li className="issue-comment">
			<Initials name={author} />
			<div className="issue-comment-main">
				<p className="issue-comment-head">
					<span className="issue-comment-author">{author}</span>
					{time !== null && <time className="issue-comment-time" dateTime={comment.createdAt ?? undefined} title={time.title}>{time.text}</time>}
				</p>
				<MarkdownView text={comment.body} path="" onOpenLink={onOpenLink} />
			</div>
		</li>
	);
}

function Comments({ details, now, onOpenLink }: { details: IssueDetails; now: number; onOpenLink: (url: string) => void }) {
	return (
		<section className="issue-details-section" aria-label={DETAILS_TEXT.comments}>
			<h3 className="issue-details-subtitle">{DETAILS_TEXT.comments}</h3>
			{details.moreComments && <p className="issue-details-note">{describeMoreComments(details.tracker)}</p>}
			{details.comments.length === 0
				? <p className="issue-details-note">{DETAILS_TEXT.noComments}</p>
				: <ol className="issue-comments">{details.comments.map(comment => <CommentItem key={comment.id} comment={comment} now={now} onOpenLink={onOpenLink} />)}</ol>}
		</section>
	);
}

/**
 * The comment box. Comment shows the command it runs under the box before
 * it runs, without the comment. Comment is off while one is posting, so it
 * is never sent twice; a draft that was not posted stays in the box.
 */
function CommentBox({ panel, onComment }: DetailsPanelProps) {
	const { tracker, key } = panel.target;
	const [draft, setDraft] = useState("");
	const commandId = useId();
	// A draft belongs to one issue.
	useEffect(() => setDraft(""), [tracker, key]);
	const post = async () => {
		const text = draft;
		if (await onComment(text)) setDraft(current => current === text ? "" : current);
	};
	return (
		<form className="issue-comment-box" onSubmit={event => { event.preventDefault(); void post(); }}>
			<label className="issue-comment-label">
				<span className="visually-hidden">{DETAILS_TEXT.commentLabel}</span>
				<textarea
					className="field-input issue-comment-input"
					rows={3}
					placeholder={DETAILS_TEXT.commentPlaceholder}
					value={draft}
					aria-describedby={commandId}
					onChange={event => setDraft(event.target.value)}
				/>
			</label>
			<div className="issue-comment-foot">
				<code id={commandId} className="issue-comment-command">{describeCommentCommand(tracker, key)}</code>
				<button type="submit" className="button" disabled={panel.posting || draft.trim() === ""}>{panel.posting ? DETAILS_TEXT.posting : DETAILS_TEXT.commentButton}</button>
			</div>
			{panel.comment !== null && (
				<p className={panel.comment.outcome === "posted" ? "issue-comment-outcome" : "issue-comment-outcome failed"} role="status">{describeCommentOutcome(panel.comment)}</p>
			)}
		</form>
	);
}

import { type KeyboardEvent, useEffect, useId, useState } from "react";
import type { IssueComment, IssueDetails } from "../../shared/issue-details";
import type { Blocker, SuggestedIssue } from "../../shared/issue-search";
import { issueKeyLabel } from "../issue-format";
import {
	DETAILS_TEXT, type DetailChip, escapeCloses, describeCommentCommand, describeCommentOutcome, describeCommentTime, describeDetailsFailure, describeMoreComments,
	describeOpenInTracker, describePanel, describeTitleAction, detailChips, detailsHere, withSettableChips,
} from "../issue-details-format";
import type { FieldMenu } from "../issue-fields-format";
import type { SettableChip } from "../issue-details-format";
import { FieldMenuButton } from "./FieldMenu";
import { blockerLabel, describeBlock } from "../start-work-format";
import type { DetailsPanel, DetailsTarget } from "../store/issue-details";
import { Assignee, Initials, LabelChips } from "./IssueParts";
import { AssigneeControl, DETAILS_PANEL_ID, type FieldMenus, type IssueActions, WorkActions } from "./IssueViews";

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
	// The priority the panel shows is the details' once found, so its menu checks the same one.
	const menus = listed === null ? null : props.actions.fields.menus(panel.found === null ? listed : { ...listed, priority: panel.found.priority });
	const chips = withSettableChips(detailChips(listed, panel.found, sprint), settableChips(menus));
	return (
		<>
			{failure !== null && (
				<div className="issue-details-failure" role="status">
					<p>{failure.title}</p>
					{failure.detail !== null && <p className="issue-details-note">{failure.detail}</p>}
				</div>
			)}
			{panel.found !== null && <Description details={panel.found} onOpenLink={props.onOpenLink} />}
			<ChipBar chips={chips} labels={listed?.labels ?? null} listed={listed} menus={menus} actions={props.actions} />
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
				: <MarkdownView text={details.description} path="" onOpenLink={onOpenLink} taskRefusal={DETAILS_TEXT.tasksReadOnly} />}
		</section>
	);
}

/** The chips whose fields can be set here: Sprint only when the board's sprint can be set. */
function settableChips(menus: FieldMenus | null): SettableChip[] {
	if (menus === null) return [];
	return menus.sprint === null ? ["Priority", "Milestone"] : ["Priority", "Sprint", "Milestone"];
}

/** The menu of a chip's field, when it can be set here. */
function chipMenu(chip: DetailChip, menus: FieldMenus | null): FieldMenu | null {
	if (menus === null) return null;
	if (chip.field === "Priority") return menus.priority;
	if (chip.field === "Sprint") return menus.sprint;
	if (chip.field === "Milestone") return menus.milestone;
	return null;
}

/**
 * The fields: each chip names its field to screen readers and in its
 * tooltip, then the labels. When the board lists the issue, Assignee opens
 * the Assign to menu, and Priority, Sprint, Milestone, and the labels open
 * their own menus (issue 634); Status is set by moving the card.
 */
function ChipBar({ chips, labels, listed, menus, actions }: { chips: readonly DetailChip[]; labels: readonly string[] | null; listed: SuggestedIssue | null; menus: FieldMenus | null; actions: IssueActions }) {
	return (
		<div className="issue-details-chips">
			<ul className="issue-details-chip-list" aria-label="Fields">
				{chips.map(chip => (
					<li key={chip.field} className={chip.category === undefined ? "issue-details-chip" : `issue-details-chip status ${chip.category}`} title={chip.field}>
						<span className="visually-hidden">{chip.field}: </span>
						<ChipValue chip={chip} listed={listed} menu={chipMenu(chip, menus)} actions={actions} />
					</li>
				))}
			</ul>
			{listed !== null && menus !== null && menus.labels.choices.length > 0
				? <FieldMenuButton tracker={listed.tracker} issueKey={listed.key} menu={menus.labels} value={labelsValue(labels)} busy={actions.fields.busy(listed, "labels")} onPick={change => actions.fields.onPick(listed, change)}>
					{(labels ?? []).length === 0 ? <span className="issue-details-field-value">{NO_LABELS}</span> : <LabelChips labels={labels} />}
				</FieldMenuButton>
				: <LabelChips labels={labels} />}
		</div>
	);
}

const NO_LABELS = "No labels";
const labelsValue = (labels: readonly string[] | null) => (labels ?? []).length === 0 ? NO_LABELS : labels!.join(", ");

/** A chip's value: a menu button for a field that can be set here, the assignee, or the words. */
function ChipValue({ chip, listed, menu, actions }: { chip: DetailChip; listed: SuggestedIssue | null; menu: FieldMenu | null; actions: IssueActions }) {
	if (chip.field === "Assignee") {
		const assignee = chip.value === "Unassigned" ? null : chip.value;
		return listed === null ? <Assignee name={assignee} /> : <AssigneeControl issue={{ ...listed, assignee }} actions={actions} className="issue-details-assignee" />;
	}
	// A menu with nothing to choose, such as GitHub's priorities when no issue on the board has one, stays text.
	if (menu === null || listed === null || menu.choices.length === 0) return <>{chip.value}</>;
	return <FieldMenuButton tracker={listed.tracker} issueKey={listed.key} menu={menu} value={chip.value} busy={actions.fields.busy(listed, menu.field)} onPick={change => actions.fields.onPick(listed, change)} />;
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
				<MarkdownView text={comment.body} path="" onOpenLink={onOpenLink} taskRefusal={DETAILS_TEXT.tasksReadOnly} />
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

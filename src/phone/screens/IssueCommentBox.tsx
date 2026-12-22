import { DETAILS_TEXT, describeCommentCommand } from "../../mainview/issue-details-format";
import type { DetailsTarget } from "../../mainview/store/issue-details";
import { type CommentDraft, NO_COMMENT, commentBlocker } from "../issue-writes";
import type { Writing } from "../use-issue-writes";

export interface IssueCommentBoxProps {
	target: DetailsTarget;
	/** Null while the desktop does not allow it: then there is no box. */
	writing: Writing | null;
	connected: boolean;
}

/** The comment box under an issue's comments (issue 1166), as the desktop's panel has it: the text, the command, and Comment, then how it went. */
export function IssueCommentBox({ target, writing, connected }: IssueCommentBoxProps) {
	if (writing === null) return null;
	const { writes, state } = writing;
	const draft = state.comments[target.url] ?? NO_COMMENT;
	const { text, sending } = draft;
	const blocker = commentBlocker(draft);
	return (
		<section className="issue-comment-box" aria-label={DETAILS_TEXT.commentLabel}>
			<textarea
				id="issue-comment" className="commit-message" aria-label={DETAILS_TEXT.commentLabel} aria-describedby="issue-comment-command" placeholder={DETAILS_TEXT.commentPlaceholder}
				value={text} disabled={sending !== "no"} onChange={event => writes.typeComment(target.url, event.target.value)}
			/>
			<p id="issue-comment-command" className="issue-note" data-commands="comment">{describeCommentCommand(target.tracker, target.key)}</p>
			{blocker !== null && <p className="issue-note" role="status" data-blocker="comment">{blocker}</p>}
			<Said said={draft.said} />
			<button type="button" className="button-main" data-action="comment" disabled={sending !== "no" || !connected || blocker !== null || text.trim() === ""} onClick={() => void writes.comment(target)}>
				{sending === "sending" ? DETAILS_TEXT.posting : DETAILS_TEXT.commentButton}
			</button>
		</section>
	);
}

/** How the last comment went. */
function Said({ said }: Pick<CommentDraft, "said">) {
	if (said === null) return null;
	return <p className={said.failed ? "issue-note failing" : "issue-note"} role={said.failed ? "alert" : "status"} data-said="comment">{said.text}</p>;
}

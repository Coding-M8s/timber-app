import { useEffect, useState } from "react";
import type { Comparison, DiffLine, FileChangeTarget } from "../../shared/file-changes";
import type { Worktree } from "../../shared/model";
import type { PullRequestComment } from "../../shared/pull-request-comments";
import { notableLine } from "../../shared/review";
import { describeCommentTime } from "../issue-details-format";
import {
	type CommentThread, NOT_ON_A_LINE, OUTDATED, RESOLVED, describeAuthor, describeBody, describeCommentsState, describeRefreshCommand, describeThreadLabel, describeWrittenOn, notedLineOf, speakCommentCount, threadNoteText,
} from "../review-comments-format";
import { useAppState, useStore } from "../store/react";

/*
 * The pull request's review comments (issue 753): the line in the Changes
 * view that says how their read went, with Refresh; the count on a file's
 * row; and each thread in the diff, under its line or at the top of its
 * file. Read-only: nothing here replies, resolves, or deletes. Every name
 * and body is other people's text, drawn as plain text only.
 */

/** A file row's count of review comments, beside its line counts. A screen reader hears it with the row's label. */
export function CommentCount({ count }: { count: number }) {
	return (
		<span className="change-file-comments" aria-hidden="true" title={speakCommentCount(count)}>
			<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
				<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
			</svg>
			{count}
		</span>
	);
}

/**
 * The line under the compared base, in Base: how many review comments the
 * pull request has, that it has none, or why they could not be read, with
 * Refresh, whose tooltip is the Timber command it runs. Showing it reads
 * them for the worktree unless they are kept.
 */
export function ReviewCommentsLine({ repository, worktree }: { repository: string; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	useEffect(() => {
		void store.openReviewComments(repository, worktree.id);
	}, [store, repository, worktree.id, worktree.branch]);
	const read = state.reviewComments[worktree.id];
	const said = describeCommentsState(read);
	const reading = read?.reading === true;
	return (
		<div className={said?.problem ? "review-comments-line problem" : "review-comments-line"}>
			<span className="review-comments-state" role="status" title={said?.detail ?? said?.text}>
				{said?.text ?? ""}
				{said?.detail != null && <span className="visually-hidden"> {said.detail}</span>}
			</span>
			{worktree.branch !== null && (
				<button
					type="button"
					className="text-button review-comments-refresh"
					title={describeRefreshCommand(worktree.branch)}
					aria-disabled={reading}
					onClick={() => {
						if (!reading) void store.refreshReviewComments(repository, worktree.id);
					}}
				>
					{reading ? "Reading" : "Refresh comments"}
				</button>
			)}
		</div>
	);
}

/** One comment of a thread: who wrote it, when, and its text, drawn as plain text. */
function CommentItem({ comment, now }: { comment: PullRequestComment; now: number }) {
	const time = describeCommentTime(comment.createdAt, now);
	return (
		<li className="review-comment">
			<p className="review-comment-head">
				<span className="review-comment-author">{describeAuthor(comment)}</span>
				{time !== null && <time className="review-comment-time" dateTime={comment.createdAt} title={time.title}>{time.text}</time>}
			</p>
			<p className={comment.deleted ? "review-comment-body deleted" : "review-comment-body"}>{describeBody(comment)}</p>
		</li>
	);
}

/** Where a thread can become a review note: the worktree, the comparison, the file, and the line it is on. */
export interface CommentNoting {
	worktree: string;
	comparison: Comparison;
	file: FileChangeTarget;
	line: DiffLine;
}

/**
 * One thread, styled as a review note: its first comment and its replies
 * under it, and, where it is on a line, "Add to review notes", which makes a
 * note on that line quoting the thread with who wrote each part.
 */
export function CommentThreadBox({ thread, noting, heading }: { thread: CommentThread; noting: CommentNoting | null; heading?: string }) {
	const store = useStore();
	const [added, setAdded] = useState<string | null>(null);
	const now = Date.now();
	const { root } = thread;
	const line = noting?.line;
	const canNote = noting != null && line != null && notableLine(line);
	return (
		<div className="diff-note review-thread" aria-label={describeThreadLabel(thread)}>
			<p className="review-thread-from">
				Pull request comment
				{heading !== undefined && <span className="review-thread-where"> · {heading}</span>}
				{root.outdated && <span className="review-thread-flag"> · <span className="note-outdated">{OUTDATED}</span></span>}
				{root.resolved === true && <span className="review-thread-resolved"> · {RESOLVED}</span>}
			</p>
			<ul className="review-comments">
				<CommentItem comment={root} now={now} />
				{thread.replies.map(reply => <CommentItem key={reply.id} comment={reply} now={now} />)}
			</ul>
			{canNote && (
				<div className="note-buttons">
					{added !== null && <span className="review-thread-added" role="status">{added}</span>}
					<button
						type="button"
						className="text-button"
						title="Make a review note on this line that quotes this thread, so it goes to the agent with your own notes"
						onClick={() => {
							const problem = store.addReviewNote(noting.worktree, { comparison: noting.comparison, file: noting.file, lines: [notedLineOf(line)], text: threadNoteText(thread) });
							setAdded(problem ?? "Added to review notes");
						}}
					>
						Add to review notes
					</button>
				</div>
			)}
		</div>
	);
}

/** The threads of a file not on a line of its diff, at the top of the file's diff: outdated, on a line no longer there, or on the whole file. */
export function ElsewhereThreads({ threads }: { threads: readonly CommentThread[] }) {
	if (threads.length === 0) return null;
	return (
		<section className="review-elsewhere" aria-label={NOT_ON_A_LINE}>
			<h3 className="review-elsewhere-title">{NOT_ON_A_LINE}</h3>
			{threads.map(thread => <CommentThreadBox key={thread.root.id} thread={thread} noting={null} heading={describeWrittenOn(thread.root)} />)}
		</section>
	);
}

import { useEffect, useRef, useState } from "react";
import type { CommitFilesResult, CommitSummary } from "../../shared/commit-history";
import { shortCommit } from "../../shared/file-changes";
import type { Worktree } from "../../shared/model";
import { type CommitBadge, describeBadge, describeOpenedCommit, messageBody } from "../commit-graph-format";
import type { AppStore } from "../store/store";
import { type HoverCardParts, useCardPopover } from "./HoverCard";

/** The message of the card: the subject its row has until the whole message was read, or why it was not. */
function CardMessage({ id, subject, answer }: { id: string; subject: string; answer: CommitFilesResult | null }) {
	// The read message's own first line: Git's subject joins a first paragraph of several lines into one.
	const message = answer?.outcome === "read" ? answer.message : subject;
	const first = message.split("\n")[0];
	const rest = messageBody(message);
	return (
		<div id={id}>
			<p className="commit-card-subject">{first || "No subject"}</p>
			{rest !== "" && <p className="commit-card-body">{rest}</p>}
			{answer === null && <p className="commit-card-note">Reading the message</p>}
			{answer !== null && answer.outcome !== "read" && <p className="commit-card-note problem">{answer.message}</p>}
		</div>
	);
}

/**
 * The card of one commit (issue 1214): its short hash, author, and date, its
 * whole message, and what is on it. A popover, so no panel clips it, while it
 * stays after its row for Tab to reach. The message is read when it shows.
 */
export function CommitCard({ store, worktree, commit, badges, parts }: { store: AppStore; worktree: Worktree; commit: CommitSummary; badges: readonly CommitBadge[]; parts: HoverCardParts }) {
	const [answer, setAnswer] = useState<CommitFilesResult | null>(null);
	const element = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let left = false;
		void store.readCommitFiles(worktree.id, commit.hash).then(read => {
			if (!left) setAnswer(read);
		});
		return () => {
			left = true;
		};
	}, [store, worktree.id, commit.hash]);
	// Placed again when the message comes.
	useCardPopover(element, answer);
	return (
		<div ref={element} className="commit-card" popover="manual" role="group" aria-label={`Commit ${shortCommit(commit.hash)}`} tabIndex={0} {...parts.card} data-hover-card="">
			<p className="commit-card-head">{describeOpenedCommit(commit)}</p>
			<CardMessage id={parts.describedBy} subject={commit.subject} answer={answer} />
			{badges.length > 0 && (
				<ul className="commit-card-refs" aria-label="On this commit">
					{badges.map((badge, at) => <li key={at}>{describeBadge(badge)}</li>)}
				</ul>
			)}
		</div>
	);
}

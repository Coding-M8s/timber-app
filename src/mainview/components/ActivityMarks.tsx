import type { ShownStatus } from "../../shared/session-status";
import type { RowEditing, RowReview, RowSubagents } from "../row-activity-format";
import { StatusGlyph } from "./StatusGlyph";

/*
 * What an agent is doing, beside its mark on a sidebar row (issue 559): its
 * subagents, a subagent that reviews, and the files changed this turn. Each
 * mark's words are its tooltip and part of the row's description, so each is
 * hidden from assistive technology, as the agent's mark is.
 */

/** One task fanning out to two, for the subagents mark. */
function FanGlyph() {
	return (
		<svg className="activity-glyph" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="2.5" cy="2" r="1.2" fill="currentColor" strokeWidth="0" />
			<path d="M2.5 3.2V7.5a1 1 0 0 0 1 1H6M2.5 5h3.5" />
			<circle cx="7.6" cy="5" r="1.2" fill="currentColor" strokeWidth="0" />
			<circle cx="7.6" cy="8.5" r="1.2" fill="currentColor" strokeWidth="0" />
		</svg>
	);
}

/** A magnifier, for the review mark and a new review round's chip on a row. */
export function LensGlyph() {
	return (
		<svg className="activity-glyph" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="4.2" cy="4.2" r="2.8" />
			<path d="M6.3 6.3 8.8 8.8" />
		</svg>
	);
}

/** A pencil, for the editing mark. */
function PencilGlyph() {
	return (
		<svg className="activity-glyph" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M6.6 1.6 8.4 3.4 3.4 8.4 1.2 8.8 1.6 6.6Z" />
			<path d="M5.6 2.6 7.4 4.4" />
		</svg>
	);
}

/** The shape of a status that asks more of the person than Working, beside a mark's own glyph, so its color is never alone. */
function UrgentGlyph({ status }: { status: ShownStatus }) {
	return status.kind === "working" ? null : <StatusGlyph status={status} />;
}

/** How many subagents run or reported an error, in the most urgent one's color, with its shape when that is not Working. */
export function SubagentsMark({ subagents }: { subagents: RowSubagents }) {
	return (
		<span className={`row-subagents status-${subagents.status.kind}`} title={subagents.title} aria-hidden="true">
			<FanGlyph />
			<UrgentGlyph status={subagents.status} />
			{subagents.count}
		</span>
	);
}

/** A subagent that reviews: a thin outline in its status's color around a magnifier and the word. */
export function ReviewMark({ review }: { review: RowReview }) {
	return (
		<span className={`row-review status-${review.status.kind}`} title={review.title} aria-hidden="true">
			<LensGlyph />
			<UrgentGlyph status={review.status} />
			review
		</span>
	);
}

/** How many files changed this turn, in the color of changed files. */
export function EditingMark({ editing }: { editing: RowEditing }) {
	return (
		<span className="row-editing" title={editing.title} aria-hidden="true">
			<PencilGlyph />
			{editing.count}
		</span>
	);
}

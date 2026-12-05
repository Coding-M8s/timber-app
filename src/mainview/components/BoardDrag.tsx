import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type CardPress, type ColumnVerdict, draggingCard, dropVerdict, droppedPress, settleDrop } from "../card-drag";
import { issueKeyLabel } from "../issue-format";
import type { MoveChoices, MoveTarget } from "../issue-move-format";
import { pressBy } from "../repository-drag";

/**
 * Dragging a card to another column of the Board (issue 631). Every column
 * is one status, so a drop on a column moves the issue there. While a card
 * is dragged, the column under the pointer shows the exact command a drop
 * runs, before the drop, or why it cannot move there. A press becomes a
 * drag only once the pointer went far enough, so a click on the card's
 * title still opens its details.
 */

/** The card being dragged, where the pointer is, and the column under it, if any. */
export interface CardDrag {
	url: string;
	x: number;
	y: number;
	column: string | null;
}

/** What the drag needs from the board. */
export interface DragMoves {
	choices: (issue: SuggestedIssue) => MoveChoices;
	prepare: (issue: SuggestedIssue) => void;
	move: (issue: SuggestedIssue, target: MoveTarget) => void;
	/** Say why a drop moved nothing. */
	refuse: (issue: SuggestedIssue, why: string) => void;
}

/** A column as a drop needs it. */
export interface DropColumn { id: string; label: string; issues: readonly SuggestedIssue[] }

/** Controls on a card that keep their own press: a press on one never starts a drag. Its title does start one. The Move to menu is drawn elsewhere, but its presses reach the card through React. */
const OWN_PRESS = "a, input, select, textarea, button:not(.issue-card-title), .move-menu";

/** The column under a point of the page, from what is drawn there. */
function columnUnder(x: number, y: number): string | null {
	return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-column-id]")?.dataset.columnId ?? null;
}

/** A press on a card that may become a drag, and the card's issue. */
interface Press extends CardPress { issue: SuggestedIssue }

/**
 * The drag of the Board's cards: the handlers each card takes, and the drag
 * going on, if any. A drop on another column moves the issue to its status,
 * or says why it cannot; anywhere else puts the card back.
 */
export function useCardDrag(moves: DragMoves, columnOf: (id: string | null) => DropColumn | undefined) {
	const [drag, setDrag] = useState<CardDrag | null>(null);
	const press = useRef<Press | null>(null);
	/** Set by a drag that just ended, so the click its release makes does not open the card's details. */
	const dragged = useRef(false);
	const end = () => {
		press.current = null;
		setDrag(null);
	};
	const drop = (current: Press, x: number, y: number) => {
		// The click a release makes comes in this same turn; any later one is the person's own.
		dragged.current = true;
		setTimeout(() => { dragged.current = false; }, 0);
		settleDrop(current.issue, dropVerdict(current.issue, moves.choices(current.issue), columnOf(columnUnder(x, y))), moves);
	};
	const handlers = (issue: SuggestedIssue) => ({
		onPointerDown(event: ReactPointerEvent<HTMLElement>) {
			if (event.button !== 0 || (event.target as Element).closest(OWN_PRESS) !== null) return;
			press.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dragging: false, issue };
			dragged.current = false;
			moves.prepare(issue);
		},
		onPointerMove(event: ReactPointerEvent<HTMLElement>) {
			const current = draggingCard(press.current, event);
			if (current !== null) setDrag({ url: current.issue.url, x: event.clientX, y: event.clientY, column: columnUnder(event.clientX, event.clientY) });
		},
		onPointerUp(event: ReactPointerEvent<HTMLElement>) {
			if (pressBy(press.current, event.pointerId) === null) return;
			const current = droppedPress(press.current, event.pointerId);
			if (current !== null) drop(current, event.clientX, event.clientY);
			end();
		},
		onPointerCancel: end,
		onLostPointerCapture: () => {
			if (press.current?.dragging) end();
		},
		onClickCapture(event: React.MouseEvent<HTMLElement>) {
			// A click from the keyboard (detail 0) is never a release's.
			if (!dragged.current || event.detail === 0) return;
			dragged.current = false;
			event.preventDefault();
			event.stopPropagation();
		},
	});
	return { drag, handlers };
}

/** What the column under the dragged card says: the command a drop runs, why it cannot move there, or that it is here. */
export function ColumnHint({ verdict }: { verdict: ColumnVerdict }) {
	return (
		<p className={`board-drop-hint ${verdict.kind}`} role="status">
			{verdict.kind === "move" ? <code className="board-drop-command">{verdict.text}</code> : verdict.text}
		</p>
	);
}

/** The card's key and title, under the pointer while it is dragged. */
export function DragGhost({ issue, drag }: { issue: SuggestedIssue; drag: CardDrag }) {
	return (
		<div className="board-drag-ghost" aria-hidden="true" style={{ left: drag.x + 12, top: drag.y + 12 }}>
			<span className="issue-card-key">{issueKeyLabel(issue.tracker, issue.key)}</span> {issue.title}
		</div>
	);
}

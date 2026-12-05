import type { SuggestedIssue } from "../shared/issue-search";
import { type MoveChoices, type MoveTarget, describeNoDrop, targetIn } from "./issue-move-format";
import { DRAG_THRESHOLD, pressBy } from "./repository-drag";

/**
 * Dragging a card to another column of the Board (issue 631): when a press
 * becomes a drag, and what each column shows while one goes on. Pure, so it
 * can be tested without a window.
 */

/** A press on a card that may become a drag. */
export interface CardPress { pointerId: number; startX: number; startY: number; dragging: boolean }

/** What a move of the pointer tells about a press: where it is, and the element that heard it. */
export interface CardPressMove { pointerId: number; clientX: number; clientY: number; currentTarget: { setPointerCapture(pointerId: number): void } }

/**
 * The press going on, when this pointer started it and it drags now, else
 * null. A press starts to drag once the pointer went far enough from where
 * it was pressed, in any direction, and then its card keeps the pointer.
 */
export function draggingCard<P extends CardPress>(current: P | null, event: CardPressMove): P | null {
	const press = pressBy(current, event.pointerId);
	if (press === null || press.dragging) return press;
	if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < DRAG_THRESHOLD) return null;
	press.dragging = true;
	event.currentTarget.setPointerCapture(event.pointerId);
	return press;
}

/** The press this release ends when it was a drag, which may drop the card, else null. */
export function droppedPress<P extends CardPress>(current: P | null, pointerId: number): P | null {
	const press = pressBy(current, pointerId);
	return press?.dragging ? press : null;
}

/**
 * What a column says about the dragged card while the pointer is over it,
 * and what a drop there does: the card's own column holds it; another moves
 * it to the column's status with the command shown, before the drop; or it
 * says why that cannot be, and a drop says so too and moves nothing.
 */
export type ColumnVerdict =
	| { kind: "move"; target: MoveTarget; text: string }
	| { kind: "why"; text: string }
	| { kind: "here"; text: string };

export function columnVerdict(issue: SuggestedIssue, choices: MoveChoices, column: { label: string; issues: readonly SuggestedIssue[] }): ColumnVerdict {
	if (column.issues.some(one => one.url === issue.url)) return { kind: "here", text: describeNoDrop(issue, column.label, true) };
	if (choices.kind !== "targets") return { kind: "why", text: choices.text };
	const target = targetIn(column, choices.targets);
	if (target === null) return { kind: "why", text: describeNoDrop(issue, column.label, false) };
	return target.blocked === null ? { kind: "move", target, text: target.command } : { kind: "why", text: target.blocked };
}

/** What a drop does where the pointer is: nothing outside a column, else as the column says (`columnVerdict`). */
export function dropVerdict(issue: SuggestedIssue, choices: MoveChoices, column: { label: string; issues: readonly SuggestedIssue[] } | undefined): ColumnVerdict | null {
	return column === undefined ? null : columnVerdict(issue, choices, column);
}

/** Carry a drop out as the column said: move the issue, say why it did not move, or nothing, for its own column or outside every column. */
export function settleDrop(
	issue: SuggestedIssue, verdict: ColumnVerdict | null,
	act: { move: (issue: SuggestedIssue, target: MoveTarget) => void; refuse: (issue: SuggestedIssue, why: string) => void },
): void {
	if (verdict?.kind === "move") act.move(issue, verdict.target);
	else if (verdict?.kind === "why") act.refuse(issue, verdict.text);
}

/**
 * The columns shown while a card is dragged: only those there when the drag
 * began, so a status learned meanwhile never moves a column under the
 * pointer. It shows once the drag ends.
 */
export function steadyColumns<Column extends { id: string }>(columns: readonly Column[], atStart: ReadonlySet<string> | null): readonly Column[] {
	return atStart === null ? columns : columns.filter(column => atStart.has(column.id));
}

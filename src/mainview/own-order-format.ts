import { placeInOwnOrder, stepInOwnOrder } from "../shared/own-order";

/**
 * Moving things into the person's own order, on the side panel's rail (issue
 * 832) and at the foot of the Changes view (issue 1216): where a dragged one
 * lands, the line that shows it, the menus' entries, and what a screen reader
 * hears. Pure, so it can be tested without a window.
 */

/** One being dragged, and the one it would land before, or null for the end. */
export interface OrderDrag<Id extends string> {
	id: Id;
	before: Id | null;
}

/** Where the dragged one lands for a pointer at `y`: before the first whose middle is below it, or null for the end. `slots` never include the dragged one. */
export function orderDropPlace<Id extends string>(slots: readonly { id: Id; middle: number }[], y: number): Id | null {
	return slots.find(slot => y < slot.middle)?.id ?? null;
}

/** On which side of this one the line is drawn, or null for none there, as everywhere when a drop would change nothing. */
export function orderDropEdge<Id extends string>(ids: readonly Id[], id: Id, drag: OrderDrag<Id> | null): "before" | "after" | null {
	if (drag === null || placeInOwnOrder(ids, drag.id, drag.before) === null) return null;
	if (drag.before === null) return id === ids.at(-1) ? "after" : null;
	return id === drag.before ? "before" : null;
}

const STEPS = [{ label: "Move up", step: -1 }, { label: "Move down", step: 1 }] as const;

/** A menu's Move up and Move down for one of them, each only where there is a place to go, with the order it makes. */
export function orderMoves<Id extends string>(ids: readonly Id[], id: Id): { label: (typeof STEPS)[number]["label"]; order: Id[] }[] {
	return STEPS.flatMap(({ label, step }) => {
		const order = stepInOwnOrder(ids, id, step);
		return order === null ? [] : [{ label, order }];
	});
}

/** What a screen reader hears once one has moved, such as "Files moved, 2 of 5". */
export function describeOrderMove<Id extends string>(order: readonly Id[], id: Id, name: string): string {
	return `${name} moved, ${order.indexOf(id) + 1} of ${order.length}`;
}

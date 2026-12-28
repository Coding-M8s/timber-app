/**
 * A person's own order of a fixed set of things the app draws in a list, such
 * as the side panel's views on its rail (issue 832) or the sections at the
 * foot of the Changes view (issue 1216). A saved order may name fewer of them
 * than there are: empty, it is the app's own order. Pure, so the rules can be
 * tested without a window.
 */

/** The rules of one saved order, for the things in `all`, which is the app's own order of them. */
export function ownOrder<Id extends string>(all: readonly Id[]) {
	const known = (value: unknown): value is Id => (all as readonly unknown[]).includes(value);
	return {
		/** The order from a save, or undefined when it is not a list of things the app knows, each once. */
		read: (value: unknown): Id[] | undefined => (Array.isArray(value) && value.every(known) && new Set(value).size === value.length ? [...value] : undefined),
		/** What can be read of an order in a settings file that `read` refused: each thing the app knows, once, such as without one of a later version. */
		salvage: (value: unknown): Id[] | undefined => (Array.isArray(value) ? [...new Set(value.filter(known))] : undefined),
		/** Everything in the saved order. What it does not name, such as one added since, goes at the end. */
		full: (saved: readonly Id[]): Id[] => [...new Set([...saved, ...all])],
	};
}

export function sameOwnOrder<Id extends string>(one: readonly Id[], other: readonly Id[]): boolean {
	return one.length === other.length && one.every((id, index) => id === other[index]);
}

/** The list with `id` moved before another, or to the end for null. Null when it would stay where it is. */
export function placeInOwnOrder<Id extends string>(ids: readonly Id[], id: Id, before: Id | null): Id[] | null {
	if (!ids.includes(id) || before === id) return null;
	const others = ids.filter(other => other !== id);
	const at = before === null ? others.length : others.indexOf(before);
	const moved = others.toSpliced(at, 0, id);
	return sameOwnOrder(moved, ids) ? null : moved;
}

/** The list with `id` one place up (-1) or down (1). Null when there is no place to go. */
export function stepInOwnOrder<Id extends string>(ids: readonly Id[], id: Id, step: -1 | 1): Id[] | null {
	const from = ids.indexOf(id);
	const to = from + step;
	if (from < 0 || to < 0 || to >= ids.length) return null;
	return ids.toSpliced(from, 1).toSpliced(to, 0, id);
}

/** The full order once those shown are in the order `shown`. One not shown, such as Chops while chops are off or a hidden section, keeps its place. */
export function reorderShown<Id extends string>(order: readonly Id[], shown: readonly Id[]): Id[] {
	const next = [...shown];
	return order.map(id => (shown.includes(id) ? next.shift()! : id));
}

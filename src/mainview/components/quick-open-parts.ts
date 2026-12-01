import { rowAfterKey } from "../palette";

/** What a key in quick open's box does: open the highlighted file, move the highlight, or nothing (the box keeps the key). */
export type QuickOpenStep = { kind: "open" } | { kind: "move"; index: number } | null;

type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "metaKey" | "altKey"> & { isComposing?: boolean; repeat?: boolean };

/**
 * What a key pressed in quick open's box does, from the key, the query, and
 * the list. Enter alone opens, once for a held key; Home and End move the
 * caret until the box is empty, then they move the list. Pure, so the box's
 * keys can be tested without a window.
 */
export function quickOpenStep(event: Keys, query: string, count: number, current: number): QuickOpenStep {
	if (event.isComposing === true) return null;
	if (event.key === "Enter") {
		if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.repeat === true) return null;
		return { kind: "open" };
	}
	if ((event.key === "Home" || event.key === "End") && query !== "") return null;
	const index = rowAfterKey(count, current, event.key);
	return index === null ? null : { kind: "move", index };
}

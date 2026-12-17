import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { watchFingers } from "./fingers";

/**
 * Holding the place in a list that updates (issue 867). An edit, a tag, or a read adds or removes rows above the view,
 * and the page must not jump: after the update, and before it is painted, the row that was at the top of the view is
 * put back at the same offset. Rows are found by their key (the file's path and area, the worktree's path, the
 * session's id, a diff line's old number), never by their index, which is what shifts. A field in the list that has
 * the focus is held instead, so what is being typed stays under the finger. At the very top the list stays at the top.
 * Nothing moves while a finger is down: what is owed is paid when it lifts, except after a drag (issue 913), when what
 * is owed is let go, so the list never jumps under a thing just put down. Rows inside a lifted thing (`[data-lifted]`)
 * are not held by, since the thing moves.
 */

/** One row of the list as the screen has it: its key and where it is on the screen. */
export interface PlacedRow {
	key: string;
	top: number;
	bottom: number;
}

/** What was held: the row at the top of the view by its key, or the field that has the focus, and how far below the view's top it was. */
export type Held = { kind: "row"; key: string; offset: number } | { kind: "field"; element: Element; offset: number };

/** The first row that reaches into the view, which starts at `viewTop`, and how far below the top it is. Null with no such row. */
export function rowAtTop(viewTop: number, rows: readonly PlacedRow[]): Held | null {
	const row = rows.find(each => each.bottom > viewTop);
	return row === undefined ? null : { kind: "row", key: row.key, offset: row.top - viewTop };
}

/**
 * How far the held row moved: how much the list is to scroll to put it back, positive when it moved down. Zero when the
 * row is gone, since then the pixel place is all there is to hold.
 */
export function shiftOfRow(held: { key: string; offset: number }, viewTop: number, rows: readonly PlacedRow[]): number {
	const row = rows.find(each => each.key === held.key);
	return row === undefined ? 0 : row.top - viewTop - held.offset;
}

/** Which rows a list has, and the key of each. A row with no key is not one. */
export interface Places {
	selector: string;
	keyOf: (element: Element) => string | null;
	/** The boxes the rows are in, when the browser skips the ones off screen. A row in a box above the view is not measured, which would lay the box out. */
	block?: string;
}

/** The Changes list, the Commit screen's files, and the Workspace list: a file by its area and path, a worktree by its path, a session by its id. */
export const LIST_PLACES: Places = {
	selector: "[data-file-path], [data-worktree-path], [data-session]",
	keyOf: element => {
		const file = element.getAttribute("data-file-path");
		if (file !== null) return `file\0${element.getAttribute("data-file-area") ?? ""}\0${file}`;
		const worktree = element.getAttribute("data-worktree-path");
		if (worktree !== null) return `worktree\0${worktree}`;
		const session = element.getAttribute("data-session");
		return session === null ? null : `session\0${session}`;
	},
};

/** The diff: a line by its section and its number in the old file. A line with none (an added one) is not held by, and a diff with none is held by the pixel place. */
export const DIFF_PLACES: Places = {
	selector: "[data-old-line]",
	block: ".diff-block",
	keyOf: element => {
		const old = element.getAttribute("data-old-line");
		return old === null ? null : `${element.getAttribute("data-section") ?? ""}\0${old}`;
	},
};

const FIELD = "input, textarea, select, [contenteditable]";

/** The rows inside `box` with a key, or only the one whose key is `only`, and where each is on the screen. */
function placedRows(box: Element, places: Places, only?: string): PlacedRow[] {
	const rows: PlacedRow[] = [];
	for (const element of box.querySelectorAll(places.selector)) {
		const key = places.keyOf(element);
		if (key === null || (only !== undefined && key !== only)) continue;
		if (element.closest("[data-lifted]") !== null) continue;
		const { top, bottom } = element.getBoundingClientRect();
		rows.push({ key, top, bottom });
	}
	return rows;
}

/** The field of `box` that has the focus, if any. */
function focusedField(box: HTMLElement): Element | null {
	const focused = document.activeElement;
	return focused !== null && box.contains(focused) && focused.matches(FIELD) ? focused : null;
}

/** The row at the top of the view, looked for in the boxes that reach into it when the list has boxes. */
export function topRow(box: HTMLElement, viewTop: number, places: Places): Held | null {
	if (places.block === undefined) return rowAtTop(viewTop, placedRows(box, places));
	for (const block of box.querySelectorAll(places.block)) {
		if (block.getBoundingClientRect().bottom <= viewTop) continue;
		const held = rowAtTop(viewTop, placedRows(block, places));
		if (held !== null) return held;
	}
	return null;
}

/** What to hold of `box` as it is now: its focused field, else the row at the top of the view, else nothing (the very top). */
function holdNow(box: HTMLElement, places: Places): Held | null {
	const viewTop = box.getBoundingClientRect().top;
	const focused = focusedField(box);
	if (focused !== null) return { kind: "field", element: focused, offset: focused.getBoundingClientRect().top - viewTop };
	if (box.scrollTop <= 0) return null;
	return topRow(box, viewTop, places);
}

/** How far the list must scroll to put `held` back, after an update. */
export function shiftNow(box: HTMLElement, held: Held | null, places: Places): number {
	if (held === null) return 0;
	const viewTop = box.getBoundingClientRect().top;
	if (held.kind === "field") return held.element.isConnected ? held.element.getBoundingClientRect().top - viewTop - held.offset : 0;
	return shiftOfRow(held, viewTop, placedRows(box, places, held.key));
}

/** What the fingers on the list hold back: how far it must still scroll, and whether a thing was lifted under one (issue 913). */
export interface Debt {
	owed: number;
	dragged: boolean;
}

/** An update moved the held row by `shift`: the list scrolls after it at once, or once no finger is `touching` it. */
export function payOrOwe(box: HTMLElement, debt: Debt, shift: number, touching: boolean): void {
	if (!touching) {
		if (shift !== 0) box.scrollTop += shift;
		return;
	}
	if (box.querySelector("[data-lifted]") !== null) debt.dragged = true;
	debt.owed += shift;
}

/** The last finger left: pay what is owed, or let it go after a drag, so the list never jumps under a thing just put down. */
export function settleDebt(box: HTMLElement, debt: Debt): void {
	if (debt.owed !== 0 && !debt.dragged) box.scrollTop += debt.owed;
	debt.owed = 0;
	debt.dragged = false;
}

/**
 * Holds the place of `scroller`'s list through the updates of the component that calls this. Answers `note`, to call
 * after the component scrolls the list itself: the scroll event comes a frame later, and an update before it would put
 * the list back where it was.
 */
export function useHoldPlace(scroller: RefObject<HTMLElement | null>, places: Places = LIST_PLACES): () => void {
	const held = useRef<Held | null>(null);
	const debt = useRef<Debt>({ owed: 0, dragged: false });
	/** The fingers on the list. They end on their own targets, so a row taken out while touched still ends its touch. */
	const fingers = useRef<ReturnType<typeof watchFingers> | null>(null);

	// After every update, before paint: put the held row back, then note what is held now.
	useLayoutEffect(() => {
		const box = scroller.current;
		if (box === null) return;
		payOrOwe(box, debt.current, shiftNow(box, held.current, places), fingers.current?.down() ?? false);
		held.current = holdNow(box, places);
	});

	useEffect(() => {
		const box = scroller.current;
		if (box === null) return;
		// The browser's own anchoring would move the list too, and not alike everywhere: this is the one that holds.
		box.style.setProperty("overflow-anchor", "none");
		const note = () => void (held.current = holdNow(box, places));
		const up = () => {
			settleDebt(box, debt.current);
			note();
		};
		const watching = watchFingers(box, up);
		fingers.current = watching;
		box.addEventListener("scroll", note, { passive: true });
		box.addEventListener("focusin", note);
		return () => {
			watching.stop();
			fingers.current = null;
			box.removeEventListener("scroll", note);
			box.removeEventListener("focusin", note);
		};
	}, [scroller, places]);
	return () => {
		if (scroller.current !== null) held.current = holdNow(scroller.current, places);
	};
}

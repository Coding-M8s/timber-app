/**
 * Holding a change that replaces a diff's text while a selection is being
 * made or is made in it (issue 1377): replaced text nodes drop the selection,
 * a drag under way too.
 */

/** The window and the document, as much of them as the hold reads. */
export interface SelectingPage {
	window: Pick<Window, "addEventListener" | "removeEventListener">;
	document: Pick<Document, "addEventListener" | "removeEventListener" | "getSelection" | "querySelectorAll">;
}

/** Whether a selection with something in it takes in any of a diff. One in any diff counts, not only in the diff that asks. */
function selectedInDiff(document: SelectingPage["document"]): boolean {
	const selection = document.getSelection();
	if (selection === null || selection.isCollapsed) return false;
	return [...document.querySelectorAll(".diff-body")].some(body => selection.containsNode(body, true));
}

/**
 * Run `run` once, when `ready` has resolved and no selection is being made
 * or is made in a diff: at once, or else as soon as the left button is up and
 * the selection is gone. The button is watched from the call on, so a press
 * that began before `ready` resolved counts, one that has not moved yet too.
 * `run` must put its change on the page before it returns: a press handled
 * after this check but before the change would lose its selection (issue 1435).
 * A `ready` that rejects runs nothing. Answers a function that stops waiting.
 */
export function afterSelecting(ready: Promise<unknown>, run: () => void, page: SelectingPage = { window, document }): () => void {
	let pressed = false;
	let resolved = false;
	let stopped = false;
	const check = () => {
		if (!resolved || pressed || selectedInDiff(page.document)) return;
		stop();
		run();
	};
	const down = (event: Event) => {
		if ((event as PointerEvent).button === 0) pressed = true;
	};
	// A drag of already selected text ends in pointercancel, with no pointerup.
	const up = () => {
		pressed = false;
		check();
	};
	const stop = () => {
		stopped = true;
		page.window.removeEventListener("pointerdown", down, { capture: true });
		page.window.removeEventListener("pointerup", up, { capture: true });
		page.window.removeEventListener("pointercancel", up, { capture: true });
		page.document.removeEventListener("selectionchange", check);
	};
	page.window.addEventListener("pointerdown", down, { capture: true });
	page.window.addEventListener("pointerup", up, { capture: true });
	page.window.addEventListener("pointercancel", up, { capture: true });
	page.document.addEventListener("selectionchange", check);
	ready.then(() => {
		if (stopped) return;
		resolved = true;
		check();
	}, stop);
	return stop;
}

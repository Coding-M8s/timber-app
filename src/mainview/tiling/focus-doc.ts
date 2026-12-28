/**
 * Gives the keyboard to what a file or diff tab's pane shows. In this order, not the page's: a file's title line and a
 * diff's step buttons come before the text, and a disabled button takes no focus.
 */
export function focusDocPane(pane: HTMLElement): void {
	const target = [".cm-content", ".file-viewer-rendered", ".file-image", ".diff-body", "button:not(:disabled)"]
		.map(selector => pane.querySelector<HTMLElement>(selector))
		.find(found => found !== null);
	(target ?? pane).focus();
}

/**
 * After a step between files (issue 1419): the keyboard goes into the tab that
 * shows, unless it is there already, as the editor takes it by itself, or it
 * went elsewhere while the file was read, as to a terminal.
 */
export function focusSteppedPane(pane: HTMLElement): void {
	const { activeElement: active, body } = pane.ownerDocument;
	const elsewhere = active !== null && active !== body && active.closest(".doc-pane") === null;
	if (elsewhere || pane.querySelector(".cm-content")?.contains(active)) return;
	focusDocPane(pane);
}

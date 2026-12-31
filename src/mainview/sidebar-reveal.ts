/**
 * The worktree whose sidebar row should scroll into sight, because a session
 * there was brought to the person (`revealSession` in ./store/store.ts): the
 * next session that needs them, a notification click, or a session just
 * started. A plain click on a row asks for nothing, since that row is in
 * sight already.
 *
 * The store also asks for it when the selected row moves into a list of
 * agent worktrees that opens once the transcripts are read. The wish waits
 * until the row is drawn. It is for one showing only: the
 * row that scrolls uses it up, and it is dropped once another worktree is
 * selected, or while a filter, typed or from the Filters menu, hides the row.
 */

let wish: string | null = null;

/** Ask for the worktree's row to scroll into sight, now when it is drawn, or once it is. */
export function wantSidebarReveal(worktree: string): void {
	wish = worktree;
}

/** The part of a row this needs, so it can be tested without a window. */
export interface RevealTarget {
	scrollIntoView?(options: ScrollIntoViewOptions): void;
}

export interface RevealRoot {
	querySelector(selectors: string): RevealTarget | null;
}

/**
 * After the sidebar draws: scroll the selected row into sight when it is
 * the one wished for, moving it only as far as needed (`block: "nearest"`),
 * so a row already in sight does not move. `selected` is the selected
 * worktree's identity, or null while none is shown; `filtering` says a typed
 * filter or one of the Filters menu (issue 848) decides which rows show. Answers whether a row scrolled.
 */
export function revealWishedRow(selected: string | null, filtering: boolean, root: RevealRoot = document as unknown as RevealRoot): boolean {
	if (wish === null) return false;
	if (wish !== selected) {
		wish = null;
		return false;
	}
	// The worktree's row, or in the Agents view (issue 1656) the chat on screen.
	const row = root.querySelector(".sidebar .row-item.selected[data-worktree-path], .sidebar .agent-chat[aria-current]");
	if (row === null) {
		// Without a filter, the row is only not drawn yet; under one, it may never be.
		if (filtering) wish = null;
		return false;
	}
	wish = null;
	row.scrollIntoView?.({ block: "nearest" });
	return true;
}

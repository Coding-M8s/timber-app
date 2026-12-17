/**
 * What the window tells the main process about itself, so that background
 * refreshes happen only where someone can see them, and desktop
 * notifications only for what nobody is looking at (see ./status-notices.ts).
 *
 * The main process watches every repository in the list all the time, but it
 * reports changes only while the window shows, and it checks the selected
 * worktree, and the worktrees where an agent's turn runs, for edits that
 * leave Git's own files alone. The selected one is checked every few
 * seconds, or every half minute while a watch of its files covers it.
 */
export interface Attention {
	/** False while the window is minimized or otherwise hidden. Nothing is refreshed then. */
	visible: boolean;
	/** Whether the window has the keyboard focus. Getting it back refreshes the selected worktree's repository. */
	focused: boolean;
	/** The selected worktree, checked every few seconds (less often while its files are watched) for edits, or null when nothing is selected. */
	selected: AttendedWorktree | null;
	/**
	 * The session whose chip shows in the selected worktree, or null. Chips
	 * are switched only in the selected worktree, so the main process learns
	 * the shown chip of every worktree from these reports, for the save at
	 * quit (see src/bun/session-layout.ts).
	 */
	session: string | null;
	/**
	 * The worktrees where an agent's turn runs (issue 559), also checked now
	 * and then for edits, so the editing mark on their rows keeps up when they
	 * are not selected. None when left out.
	 */
	busy?: readonly AttendedWorktree[];
}

export interface AttendedWorktree {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** The worktree's identity (`Worktree.id`). */
	id: string;
}

/**
 * What the main process assumes until the window has said anything: shown,
 * with nothing selected. A window that never reports keeps getting every
 * change, which is still cheap.
 */
export const assumedAttention: Attention = { visible: true, focused: true, selected: null, session: null };

export function sameAttention(left: Attention, right: Attention): boolean {
	return left.visible === right.visible
		&& left.focused === right.focused
		&& left.selected?.repository === right.selected?.repository
		&& left.selected?.worktree === right.selected?.worktree
		&& left.selected?.id === right.selected?.id
		&& left.session === right.session
		&& sameWorktrees(left.busy ?? [], right.busy ?? []);
}

/**
 * The session the window just put in front of the person, or null: the one it
 * shows now when the window shows with the focus, and it did not show that
 * same session so before (issue 827). A change of busy worktrees alone, or of
 * the selected worktree under the same chip, is not a session coming forward.
 */
export function openedSession(before: Attention, next: Attention): string | null {
	if (!next.visible || !next.focused || next.session === null) return null;
	return before.visible && before.focused && before.session === next.session ? null : next.session;
}

function sameWorktrees(left: readonly AttendedWorktree[], right: readonly AttendedWorktree[]): boolean {
	return left.length === right.length && left.every((worktree, index) => worktree.repository === right[index]!.repository && worktree.worktree === right[index]!.worktree && worktree.id === right[index]!.id);
}

/**
 * What the background refresh and fetching go by: the window's own attention,
 * shown while the window shows or a phone is paired (issue 452), since a
 * paired phone watches the workspace too. Focus and selection stay the
 * window's. Desktop notifications and the save at quit keep the window's own
 * attention, so a phone never counts as someone looking at the desktop.
 */
export function watchedAttention(window: Attention, phoneConnected: boolean): Attention {
	return phoneConnected && !window.visible ? { ...window, visible: true } : window;
}

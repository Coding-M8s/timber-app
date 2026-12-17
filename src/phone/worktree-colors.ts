/**
 * How the phone's Workspace list draws worktree tags and header colors (issue 912): the desktop's full color, a tint
 * over the whole row or header with its bar, or only the thin bar at the left edge, as the phone drew them before.
 * Kept on this phone only. Pure, so it is tested without a page.
 */

export const WORKTREE_COLORS = ["full", "edge"] as const;
export type WorktreeColors = typeof WORKTREE_COLORS[number];

/** A saved choice, or Full color when there is none or it cannot be read. */
export function readWorktreeColors(value: unknown): WorktreeColors {
	return WORKTREE_COLORS.includes(value as WorktreeColors) ? value as WorktreeColors : "full";
}

/** What each choice is called on the Settings screen. */
export const WORKTREE_COLORS_LABELS: Record<WorktreeColors, string> = { full: "Full color", edge: "Left edge only" };

/** The Settings row's title. */
export const WORKTREE_COLORS_TITLE = "Worktree colors";

/** The note under the switch: what it changes, what a press does, and that it stays on this phone. */
export const WORKTREE_COLORS_NOTE = "Press and hold a worktree or a header in the list to pick its tag or color. This choice stays on this phone.";

/**
 * How worktree tags and header colors are drawn: full color, a tint over the whole row or header with its bar, or
 * only the thin bar at the left edge. The desktop keeps the choice in its preferences (issue 1414), and the phone
 * keeps its own (issue 912). Pure, so it is tested without a window.
 */

export const WORKTREE_COLORS = ["full", "edge"] as const;
export type WorktreeColors = typeof WORKTREE_COLORS[number];

export const DEFAULT_WORKTREE_COLORS: WorktreeColors = "full";

/** A saved choice, or undefined when it is not one. */
export const readWorktreeColors = (value: unknown): WorktreeColors | undefined =>
	(WORKTREE_COLORS as readonly unknown[]).includes(value) ? value as WorktreeColors : undefined;

/** What each choice is called in Settings. */
export const WORKTREE_COLORS_LABELS: Record<WorktreeColors, string> = { full: "Full color", edge: "Left edge only" };

/** What the setting is called. */
export const WORKTREE_COLORS_TITLE = "Worktree colors";

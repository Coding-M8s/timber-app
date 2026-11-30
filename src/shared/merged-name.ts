/**
 * The color a merged worktree's name is drawn in, in the sidebar: the
 * theme's merged purple by default, like its merged mark, or another of the
 * theme's colors, or the row's plain text color. Each choice is a theme
 * color, so it follows the theme. Everything here is pure.
 */

export const MERGED_NAME_COLORS = ["purple", "blue", "pink", "yellow", "green", "plain"] as const;
export type MergedNameColor = typeof MERGED_NAME_COLORS[number];

export const DEFAULT_MERGED_NAME_COLOR: MergedNameColor = "purple";

/** The words for each choice in Settings. */
export const MERGED_NAME_COLOR_LABELS: Record<MergedNameColor, string> = {
	purple: "Purple (the merged color)",
	blue: "Blue",
	pink: "Pink",
	yellow: "Yellow",
	green: "Green",
	plain: "No color",
};

/**
 * The custom property the stylesheet draws a merged name with, and what it
 * is set to for each choice. Purple is the theme's merged color; the others
 * are the theme's tag colors of that hue, which every built-in theme keeps in
 * this order; plain is the row's own text color.
 */
export const MERGED_NAME_PROPERTY = "--merged-name";
const MERGED_NAME_VALUES: Record<MergedNameColor, string> = {
	purple: "var(--merged)",
	blue: "var(--tag-1)",
	pink: "var(--tag-2)",
	yellow: "var(--tag-3)",
	green: "var(--tag-4)",
	plain: "currentColor",
};

export const mergedNameValue = (color: MergedNameColor): string => MERGED_NAME_VALUES[color];

/** A saved choice, or undefined when it is not one. */
export const readMergedNameColor = (value: unknown): MergedNameColor | undefined =>
	(MERGED_NAME_COLORS as readonly unknown[]).includes(value) ? value as MergedNameColor : undefined;

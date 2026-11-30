import { MERGED_NAME_PROPERTY, type MergedNameColor, mergedNameValue } from "../shared/merged-name";

/**
 * Draw a merged worktree's name in the chosen color: the page's root gets
 * --merged-name, which the stylesheet reads, so every sidebar row follows it.
 * Without it the name is in the theme's merged color.
 */
export function applyMergedName(color: MergedNameColor, root: { style: { setProperty(name: string, value: string): void } } | undefined = globalThis.document?.documentElement): void {
	root?.style.setProperty(MERGED_NAME_PROPERTY, mergedNameValue(color));
}

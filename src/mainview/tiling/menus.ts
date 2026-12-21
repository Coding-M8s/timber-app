// The tiling entries of a tab's menu and of a pane's menu.
import type { WorktreeMenuItem } from "../worktree-menu-format";
import { canSplitTab, isExpanded, isPinned, othersOf, paneCount, paneOf } from "./layout-state";

const item = (name: string, label: string, off: string | null = null): WorktreeMenuItem => ({ id: `tiling:${name}`, label, disabled: off !== null, note: off, description: off === null ? label : null });

const ONLY_TAB = "It is the only tab of its pane.";

/** The entries a tab's menu gains, after the usual ones. The first of them is marked as set apart by the caller. */
export function tabMenuItems(session: string): WorktreeMenuItem[] {
	const pinned = isPinned(session);
	return [
		item("split-right", "Split right", canSplitTab(session, "right") ? null : ONLY_TAB),
		item("split-down", "Split down", canSplitTab(session, "bottom") ? null : ONLY_TAB),
		item("close-others", "Close others", othersOf(session).length > 0 ? null : "No other tab to close, or the others are pinned."),
		...(paneOf(session).length > 0 ? [item("close-pane", "Close pane")] : []),
		item("rename", "Rename"),
		item(pinned ? "unpin" : "pin", pinned ? "Unpin tab" : "Pin tab"),
	];
}

/** The entries of the menu of a pane's terminal. `find`: finding in a terminal is on (Settings, Terminal), so the menu has Find. */
export function paneMenuItems(hasSelection: boolean, find = false): WorktreeMenuItem[] {
	const several = paneCount() >= 2;
	const copy = item("copy", "Copy", hasSelection ? null : "Nothing is selected.");
	const usual = [copy, item("paste", "Paste"), ...(find ? [item("find", "Find")] : [])];
	usual.at(-1)!.separatorAfter = true;
	return [
		...usual,
		item("pane-right", "Split right"),
		item("pane-down", "Split down"),
		item("equalize", "Equalize pane sizes", several ? null : "There is one pane."),
		item("expand", isExpanded() ? "Collapse pane" : "Expand pane", several || isExpanded() ? null : "There is one pane."),
	];
}

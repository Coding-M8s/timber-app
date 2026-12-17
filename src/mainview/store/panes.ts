// What the store reads of the Workspace tab's panes (issue 746): which pane has the keyboard, which tabs show, and
// what shows after a tab closes. The layouts live in ../tiling/layout-state.ts (saved with the sessions, issue 840); a worktree that has none
// yet is one pane holding every tab.
import { groupOf, leaves, type Leaf } from "../tiling/layout";
import { getLayout } from "../tiling/layout-state";

/** The tabs of the pane that last had the keyboard in a worktree, or every tab (`all`) while it has no layout. */
export function focusedTabs(worktree: string, all: readonly string[]): readonly string[] {
	const layout = getLayout(worktree);
	if (!layout) return all;
	return leaves(layout.tree).find(leaf => leaf.id === layout.focus)?.tabs ?? all;
}

/** The tab each pane of a worktree shows, or none while it has no layout. */
export function visibleTabs(worktree: string): readonly string[] {
	const layout = getLayout(worktree);
	return layout ? leaves(layout.tree).map(leaf => leaf.active).filter(id => id !== "") : [];
}

/**
 * The tab of `id`'s pane used before it, to show once `id` closes, or null
 * when there is none or `id` does not show. Tabs in `gone`, closing with
 * it, are passed over.
 */
export function shownAfterClose(worktree: string, id: string, gone: readonly string[] = [id]): string | null {
	const layout = getLayout(worktree);
	const pane: Leaf | undefined = layout ? groupOf(layout.tree, id) : undefined;
	if (!pane || pane.active !== id) return null;
	const left = (tab: string) => tab !== id && !gone.includes(tab) && pane.tabs.includes(tab);
	return pane.recent.filter(left).at(-1) ?? pane.tabs.find(left) ?? null;
}

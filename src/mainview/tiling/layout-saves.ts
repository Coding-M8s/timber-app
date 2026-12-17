// A worktree's layout as it is saved with its sessions, and back (issue 840). Pure: no React, no DOM.
import { type PaneNode, type PaneRef, type SavedPanes, mapPanes, refKey } from "../../shared/saved-panes";
import { type Ids, type Layout, type Node, leaves } from "./layout";

/** A layout as its tree of panes, by tab id. */
function paneNodeOf(node: Node): PaneNode<string> {
	return node.kind === "leaf" ? { tabs: [...node.tabs], active: node.active } : { axis: node.axis, sizes: [...node.sizes], children: node.children.map(paneNodeOf) };
}

/**
 * What a worktree's layout is reported as, for the saves of its sessions:
 * each tab through `refOf`, which answers null for a tab that is not a
 * session, such as a file or diff tab. Null when no tab is left.
 */
export function savedPanesOf(layout: Layout, pinned: readonly string[], expanded: boolean, refOf: (tab: string) => PaneRef | null): SavedPanes<PaneRef> | null {
	return mapPanes({ tree: paneNodeOf(layout.tree), pinned: [...pinned], ...(expanded ? { expanded: true as const } : {}) }, refOf, refKey);
}

/** A saved layout as the window keeps it again. */
export interface RestoredLayout {
	layout: Layout;
	pinned: string[];
	expanded: boolean;
}

/**
 * A saved layout with each tab the id of the chip that stands for its saved
 * session (`idOf`), and new pane ids. A session with no chip leaves its
 * pane, and an empty pane closes. Null when no tab is left.
 */
export function layoutOfSaved(saved: SavedPanes<number>, idOf: (index: number) => string | null, ids: Ids): RestoredLayout | null {
	const mapped = mapPanes(saved, idOf, id => id);
	if (mapped === null) return null;
	const nodeOf = (pane: PaneNode<string>): Node => "tabs" in pane
		? { kind: "leaf", id: ids.next(), tabs: pane.tabs, active: pane.active, recent: [pane.active] }
		: { kind: "split", id: ids.next(), axis: pane.axis, sizes: pane.sizes, children: pane.children.map(nodeOf) };
	const tree = nodeOf(mapped.tree);
	return { layout: { tree, focus: leaves(tree)[0]!.id }, pinned: mapped.pinned ?? [], expanded: mapped.expanded === true };
}

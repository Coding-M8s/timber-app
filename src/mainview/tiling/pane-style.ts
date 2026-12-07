// Small pure helpers for the look and the dragging of tiling panes.
import type { CSSProperties } from "react";
import { setBoundary } from "./layout";
import { getLayout, host, setLayout } from "./layout-state";

/** The style of a pane: hidden while another is expanded, outlined while it has the focus. */
export function paneStyle(style: CSSProperties, hidden: boolean, focused: boolean): CSSProperties {
	return { ...style, minWidth: 0, minHeight: 0, display: hidden ? "none" : "flex", flexDirection: "column", position: "relative", outline: focused ? "2px solid var(--focus)" : "none", outlineOffset: -2 };
}

/** Where a divider's boundary lies once the pointer moved from where it was pressed, as a share of the split's size. */
export function dividerBoundary(start: { pos: number; boundary: number; size: number }, row: boolean, x: number, y: number): number {
	return start.boundary + ((row ? x : y) - start.pos) / start.size;
}

/** Where the label that follows the pointer sits: beside it, kept inside the window. */
export function labelPlace(x: number, y: number, width = window.innerWidth, height = window.innerHeight): { left: number; top: number } {
	return { left: Math.min(x + 10, width - 180), top: Math.min(y + 10, height - 32) };
}

/** Moves a divider of the shown worktree's layout with the pointer, from where it was pressed. */
export function moveDivider(split: string, index: number, start: { pos: number; boundary: number; size: number }, row: boolean, x: number, y: number): void {
	const worktree = host.worktree;
	const layout = worktree === null ? undefined : getLayout(worktree);
	if (!worktree || !layout) return;
	setLayout(worktree, { ...layout, tree: setBoundary(layout.tree, split, index, dividerBoundary(start, row, x, y)) });
}

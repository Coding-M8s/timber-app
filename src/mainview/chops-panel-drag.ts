import { chopSectionOf, chopSections } from "../shared/chop-groups";
import type { ChopPlace } from "../shared/chop-order";
import { sameChopName } from "../shared/chops";
import type { ChopsPanelModel } from "./chops-panel-format";
import { type ChopsPanelLayout, type PlacedChop, groupWith } from "./chops-panel-layout";

/**
 * Dragging a chop in the chops panel: where it lands for a pointer, and
 * where the line that shows it is drawn. Pure, so it can be tested without
 * a window. A drop on Favorites adds the chop there; a drop below them puts
 * it in its own section, its group or the rest, wherever the pointer is.
 */

/** A chop dragged by its row or tile, and where it would land, or null when a drop does nothing. */
export interface ChopDrag {
	key: string;
	name: string;
	place: ChopPlace | null;
}

/** The box of a chop drawn, without the dragged one. */
export interface ChopSlot {
	name: string;
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** What a drag is measured against. */
export interface ChopDropAreas {
	/** Where Favorites end, or the drop zone that shows while there are none: above it a chop lands in them. Null for neither. */
	line: number | null;
	/** The tiles, and how many are side by side. */
	tiles: readonly ChopSlot[];
	columns: number;
	/** The rows of the chop's own section, or null when it has no place of its own to move in, as a recent chop's row. */
	home: readonly ChopSlot[] | null;
}

const middle = (from: number, to: number) => (from + to) / 2;

/** The tile a pointer is before, going by lines, or null past the last. */
function tileAfter(tiles: readonly ChopSlot[], columns: number, x: number, y: number): string | null {
	const before = tiles.find(tile => {
		if (y < tile.top) return true;
		return y <= tile.bottom && (columns === 1 ? y < middle(tile.top, tile.bottom) : x < middle(tile.left, tile.right));
	});
	return before?.name ?? null;
}

/** Where a dragged chop lands for a pointer at `x` and `y`, or null for nowhere. */
export function chopDropPlace({ line, tiles, columns, home }: ChopDropAreas, x: number, y: number): ChopPlace | null {
	if (line !== null && y < line) return { favorite: true, before: tileAfter(tiles, columns, x, y) };
	if (home === null) return null;
	return { favorite: false, before: home.find(slot => y < middle(slot.top, slot.bottom))?.name ?? null };
}

/** The names of the chops in the section a chop has, or would have out of Favorites, it included. */
export function homeNames(model: Pick<ChopsPanelModel, "rows" | "total">, name: string): string[] {
	const rows = model.rows.map(row => (sameChopName(row.chop.name, name) ? { ...row, favorite: false } : row));
	return chopSectionOf(chopSections(rows, model.total, []), name)?.chops.map(({ chop }) => chop.name) ?? [];
}

/** The rows drawn of the section a dragged chop has out of Favorites. */
function homeRows(layout: Pick<ChopsPanelLayout, "drawn">, home: readonly string[]): PlacedChop[] {
	return layout.drawn.filter(({ part, row }) => part !== "favorites" && part !== "recent" && home.includes(row.chop.name));
}

/** The rows a dragged chop can land among, or null for a recent chop's row, which has no place of its own to move in. */
export function dragHome(layout: Pick<ChopsPanelLayout, "drawn">, model: Pick<ChopsPanelModel, "rows" | "total">, { key, name }: { key: string; name: string }): PlacedChop[] | null {
	const placed = layout.drawn.find(chop => chop.key === key);
	return placed?.part === "recent" ? null : homeRows(layout, homeNames(model, name));
}

/** Where the line that shows a drop is: before or after the thing drawn with this key, or after the heading of the rest. Null for none. */
export type ChopDropMark = { key: string; side: "before" | "after" } | { heading: true } | null;

export function chopDropMark(layout: ChopsPanelLayout, drag: ChopDrag | null, home: readonly string[]): ChopDropMark {
	if (drag === null || drag.place === null) return null;
	const { favorite, before } = drag.place;
	// Before a chop in its place, whose key is its name.
	if (before !== null) return { key: before, side: "before" };
	const last = (favorite ? layout.favorites : homeRows(layout, home)).at(-1);
	if (last !== undefined) return { key: last.key, side: "after" };
	// With no favorite yet, the drop zone shows it.
	if (favorite) return null;
	const group = groupWith(layout, drag.name) ?? layout.groups.find(({ chops }) => chops.some(({ row }) => home.includes(row.chop.name)));
	return group ? { key: group.key, side: "after" } : { heading: true };
}

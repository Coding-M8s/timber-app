import { type ChopGroupChoices, type ChopSections, chopGroupOpen, chopSections, otherChopsHeading } from "../shared/chop-groups";
import { sameChopName } from "../shared/chops";
import { type ChopsPanelModel, type ChopsPanelRow } from "./chops-panel-format";

/**
 * What the chops panel draws, top to bottom (issue 1453): favorites as
 * tiles, recent chops, a heading for each group with its rows while it is
 * open, and the rest. Pure, so it can be tested without a window. A recent
 * chop is drawn twice, there and in its place, so each thing drawn has a key
 * of its own: a chop's in its place is its name.
 */

/** A chop as drawn: a tile among the favorites, else a row. */
export interface PlacedChop {
	key: string;
	row: ChopsPanelRow;
	part: "favorites" | "recent" | "group" | "other";
	/** How many letters its name starts with that its group shares, which are dimmed. */
	shared: number;
}

export interface PlacedGroup {
	key: string;
	/** `ChopGroup.id`. */
	id: string;
	word: string;
	open: boolean;
	/** Its chops, also while it is closed and draws none of them. */
	chops: PlacedChop[];
}

export interface ChopsPanelLayout {
	favorites: PlacedChop[];
	recent: PlacedChop[];
	groups: PlacedGroup[];
	other: PlacedChop[];
	/** The heading over `other`, or null for none: when nothing is above it, and while searching. */
	otherHeading: string | null;
	/** Every chop drawn, top to bottom. */
	drawn: PlacedChop[];
	/** The keys of the chops and group headings drawn, top to bottom, as the arrow keys go through them. */
	keys: string[];
}

/** The model's rows in their sections. While searching they are one list, the best match first. */
export function panelSections(model: Pick<ChopsPanelModel, "rows" | "total" | "searching" | "recent">): ChopSections<ChopsPanelRow> {
	if (model.searching) return { favorites: [], recent: [], groups: [], other: [...model.rows] };
	return chopSections(model.rows, model.total, model.recent);
}

export function chopsPanelLayout(model: Pick<ChopsPanelModel, "rows" | "total" | "searching" | "recent">, choices: ChopGroupChoices): ChopsPanelLayout {
	const sections = panelSections(model);
	const place = (rows: readonly ChopsPanelRow[], part: PlacedChop["part"], shared = 0): PlacedChop[] =>
		rows.map(row => ({ key: part === "recent" ? `recent\n${row.chop.name}` : row.chop.name, row, part, shared }));
	const favorites = place(sections.favorites, "favorites");
	const recent = place(sections.recent, "recent");
	const groups = sections.groups.map(({ id, word, chops }) => ({ key: `group\n${id}`, id, word, open: chopGroupOpen(choices, id, model.total), chops: place(chops, "group", word.length) }));
	const other = place(sections.other, "other");
	const shown = groups.map(group => ({ key: group.key, chops: group.open ? group.chops : [] }));
	const keysOf = (chops: readonly PlacedChop[]) => chops.map(chop => chop.key);
	const above = favorites.length + recent.length + groups.length > 0;
	return {
		favorites, recent, groups, other,
		otherHeading: above ? otherChopsHeading(sections) : null,
		drawn: [...favorites, ...recent, ...shown.flatMap(group => group.chops), ...other],
		keys: [...keysOf(favorites), ...keysOf(recent), ...shown.flatMap(group => [group.key, ...keysOf(group.chops)]), ...keysOf(other)],
	};
}

/** The group a chop is in, open or closed, or null. */
export function groupWith(layout: Pick<ChopsPanelLayout, "groups">, name: string): PlacedGroup | null {
	return layout.groups.find(group => group.chops.some(({ row }) => sameChopName(row.chop.name, name))) ?? null;
}

/** Where the keyboard goes from the list by a key: to the place of another key of `ChopsPanelLayout.keys`, or to the search box. */
export type ListMove = number | "search" | null;

/** From a tile: the arrows go by line and column. From the last line Down leaves the tiles, and Up from the first goes to the search box. */
function moveFromTile(key: string, at: number, tiles: number, columns: number): number | "search" {
	const line = Math.floor(at / columns);
	switch (key) {
		case "ArrowRight":
			return at + 1;
		case "ArrowLeft":
			return at - 1;
		case "ArrowUp":
			return line === 0 ? "search" : at - columns;
		default:
			// A last line that is not full: its last tile, not past it.
			return line < Math.floor((tiles - 1) / columns) ? Math.min(at + columns, tiles - 1) : tiles;
	}
}

/**
 * Where an arrow key, Home, or End moves the keyboard from the place `at`
 * of `count`, of which the first `tiles` are tiles in `columns` columns.
 * Null for any other key and past the ends.
 */
export function listMove(key: string, at: number, { count, tiles, columns }: { count: number; tiles: number; columns: number }): ListMove {
	const steps: Record<string, number | "search"> = { ArrowDown: at + 1, ArrowUp: at === 0 ? "search" : at - 1, Home: 0, End: count - 1 };
	const onTile = at < tiles && ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(key);
	const next = onTile ? moveFromTile(key, at, tiles, columns) : Object.hasOwn(steps, key) ? steps[key]! : null;
	if (next === null || next === "search") return next;
	return next === at || next < 0 || next >= count ? null : next;
}

/** What Left and Right do on a group's heading: close it and open it, or null when it stands so already or for any other key. */
export function groupKeyOpens(key: string, open: boolean): boolean | null {
	const wanted = key === "ArrowRight" ? true : key === "ArrowLeft" ? false : null;
	return wanted === open ? null : wanted;
}

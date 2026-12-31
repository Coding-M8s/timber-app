import { type Layout, pinsOf } from "../shared/layout";
import { type BlockRank, rowRank } from "../shared/row-blocks";
import type { AppState } from "./store/state";

/** The state that says which block of its repository a row is in. */
export type RankState = Pick<AppState, "sidebarTags"> & { layout: Pick<Layout, "pinnedWorktrees">; preferences: Pick<AppState["preferences"], "tags" | "groupByTag"> };

/**
 * The blocks of the window's sidebar: the pinned rows first (issue 848),
 * grouped by tag among themselves (issue 1526), then the rest by tag, or with
 * Group by tag off (issue 1635) only pinned and unpinned. A row
 * moves only in its block, so a drag or Alt+Up and Alt+Down never pins,
 * unpins, or retags it. The pins are the window's own, kept in the layout
 * (`pinnedWorktrees`), so the phone groups by `rowRank` alone.
 */
export function sidebarRank({ layout, preferences: { tags, groupByTag }, sidebarTags }: RankState, repository: string): BlockRank {
	const pins = pinsOf(layout, repository);
	const byTag = rowRank(tags, sidebarTags, repository, groupByTag);
	return path => byTag(path) + (pins.includes(path) ? 0 : tags.length);
}

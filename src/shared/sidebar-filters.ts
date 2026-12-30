import type { Worktree } from "./model";
import { notFromTimber } from "./worktree-origin";
import { MAX_TAGS, type Tag, isTagId } from "./worktree-tags";

/**
 * The sidebar's filter menu (issue 848): kinds of worktree the person hides
 * from the list, beside the typed filter. All off by default, saved in the
 * layout so they survive a restart, and the same for every repository. Pure,
 * so it is tested without a window.
 */
export interface SidebarFilters {
	/** Hide snoozed worktrees (issue 533), but one with a review not seen yet and the selected one (issue 1488). */
	hideSnoozed: boolean;
	/** Hide each repository's primary checkout, which holds its default branch. */
	hidePrimary: boolean;
	/** Show only worktrees created with Timber: hide those it marks as not (issue 324). */
	onlyFromTimber: boolean;
	/** Show only worktrees on a detached HEAD, but those a branch is being rebased in (issue 1544). */
	onlyDetached: boolean;
	/** The ids of the ticked tags (issue 1636): show only worktrees with one of them. None shows every tag. */
	tags: string[];
}

/** A filter that is only on or off. The tags are a list beside these. */
export type SidebarFilterId = Exclude<keyof SidebarFilters, "tags">;

/** The filters in the order the menu lists them. */
export const SIDEBAR_FILTER_IDS: readonly SidebarFilterId[] = ["hideSnoozed", "hidePrimary", "onlyFromTimber", "onlyDetached"];

export function noSidebarFilters(): SidebarFilters {
	return { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false, tags: [] };
}

/** How many filters are on, each ticked tag counting as one. */
export function sidebarFiltersOn(filters: SidebarFilters): number {
	return SIDEBAR_FILTER_IDS.filter(id => filters[id]).length + filters.tags.length;
}

export const sameSidebarFilters = (one: SidebarFilters, other: SidebarFilters) => SIDEBAR_FILTER_IDS.every(id => one[id] === other[id])
	&& one.tags.length === other.tags.length && one.tags.every((tag, index) => tag === other.tags[index]);

/**
 * The filters without the ticked tags that are not among the saved tags, as
 * after one is removed in Settings; the same filters when all are.
 */
export function knownTagFilters(filters: SidebarFilters, saved: readonly Pick<Tag, "id">[]): SidebarFilters {
	const tags = filters.tags.filter(id => saved.some(tag => tag.id === id));
	return tags.length === filters.tags.length ? filters : { ...filters, tags };
}

/** The ticked tags read from a settings file: each tag id once, at most as many as there can be tags. */
function readTagFilters(value: unknown): string[] {
	return Array.isArray(value) ? [...new Set(value.filter(isTagId))].slice(0, MAX_TAGS) : [];
}

/** Filters read from a settings file: each one that is not a boolean is off. */
export function readSidebarFilters(value: unknown): SidebarFilters {
	const filters = noSidebarFilters();
	if (typeof value !== "object" || value === null || Array.isArray(value)) return filters;
	for (const id of SIDEBAR_FILTER_IDS) {
		if ((value as Record<string, unknown>)[id] === true) filters[id] = true;
	}
	filters.tags = readTagFilters((value as Record<string, unknown>).tags);
	return filters;
}

/**
 * Whether a worktree's row passes the filters that are on. `tag` is the id of
 * the worktree's tag as the sidebar shows it, and `snoozed` says
 * whether the worktree shows as snoozed. A snoozed one with a review round
 * not seen yet still passes Hide snoozed, and so does the `selected` one, so
 * that its row does not go as its review is read (issue 1488). The typed
 * filter is applied apart.
 */
export function passesSidebarFilters(worktree: Pick<Worktree, "primary" | "base" | "detached" | "rebasing" | "newReview">, filters: SidebarFilters, tag: string, snoozed: boolean, selected = false): boolean {
	if (filters.tags.length > 0 && !filters.tags.includes(tag)) return false;
	if (filters.hideSnoozed && snoozed && !selected && worktree.newReview === undefined) return false;
	if (filters.hidePrimary && worktree.primary) return false;
	if (filters.onlyFromTimber && notFromTimber(worktree)) return false;
	if (filters.onlyDetached && (!worktree.detached || worktree.rebasing !== undefined)) return false;
	return true;
}

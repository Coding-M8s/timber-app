import type { Worktree } from "./model";
import { notFromTimber } from "./worktree-origin";

/**
 * The sidebar's filter menu (issue 848): kinds of worktree the person hides
 * from the list, beside the typed filter. All off by default, saved in the
 * layout so they survive a restart, and the same for every repository. Pure,
 * so it is tested without a window.
 */
export interface SidebarFilters {
	/** Hide snoozed worktrees (issue 533). */
	hideSnoozed: boolean;
	/** Hide each repository's primary checkout, which holds its default branch. */
	hidePrimary: boolean;
	/** Show only worktrees created with Timber: hide those it marks as not (issue 324). */
	onlyFromTimber: boolean;
	/** Show only worktrees on a detached HEAD. */
	onlyDetached: boolean;
}

export type SidebarFilterId = keyof SidebarFilters;

/** The filters in the order the menu lists them. */
export const SIDEBAR_FILTER_IDS: readonly SidebarFilterId[] = ["hideSnoozed", "hidePrimary", "onlyFromTimber", "onlyDetached"];

export function noSidebarFilters(): SidebarFilters {
	return { hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: false };
}

/** How many filters are on. */
export function sidebarFiltersOn(filters: SidebarFilters): number {
	return SIDEBAR_FILTER_IDS.filter(id => filters[id]).length;
}

export const sameSidebarFilters = (one: SidebarFilters, other: SidebarFilters) => SIDEBAR_FILTER_IDS.every(id => one[id] === other[id]);

/** Filters read from a settings file: each one that is not a boolean is off. */
export function readSidebarFilters(value: unknown): SidebarFilters {
	const filters = noSidebarFilters();
	if (typeof value !== "object" || value === null || Array.isArray(value)) return filters;
	for (const id of SIDEBAR_FILTER_IDS) {
		if ((value as Record<string, unknown>)[id] === true) filters[id] = true;
	}
	return filters;
}

/**
 * Whether a worktree's row passes the filters that are on. `snoozed` says
 * whether the worktree shows as snoozed. The typed filter is applied apart.
 */
export function passesSidebarFilters(worktree: Pick<Worktree, "primary" | "base" | "detached">, filters: SidebarFilters, snoozed: boolean): boolean {
	if (filters.hideSnoozed && snoozed) return false;
	if (filters.hidePrimary && worktree.primary) return false;
	if (filters.onlyFromTimber && notFromTimber(worktree)) return false;
	if (filters.onlyDetached && !worktree.detached) return false;
	return true;
}

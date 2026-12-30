import { SIDEBAR_FILTER_IDS, type SidebarFilterId, type SidebarFilters, noSidebarFilters, sidebarFiltersOn } from "../shared/sidebar-filters";
import type { Tag } from "../shared/worktree-tags";
import type { ChoiceItem } from "./components/RepositoryMenu";
import { tagOfMenuItem } from "./worktree-menu-format";

/**
 * Words for the sidebar's filter menu (issue 848), which hides kinds of
 * worktree beside the typed filter. Pure, so it is tested without a window.
 */

/** A choice of the menu: turn one filter or one tag on or off, or turn every one off. */
export type SidebarFilterChoice = SidebarFilterId | `tag:${string}` | "clear";

/** Each filter's entry, and what it does for assistive technology. */
export const SIDEBAR_FILTER_WORDS: Readonly<Record<SidebarFilterId, { label: string; description: string }>> = {
	hideSnoozed: { label: "Hide snoozed worktrees", description: "Hide the worktrees whose sessions are snoozed until Wake, except the selected one and any with a review you have not seen." },
	hidePrimary: { label: "Hide the primary checkout", description: "Hide each repository's primary checkout, which holds its default branch." },
	onlyFromTimber: { label: "Only worktrees created with Timber", description: "Hide the worktrees not created with Timber, such as those from git worktree add. The primary checkout stays." },
	onlyDetached: { label: "Only detached HEAD", description: "Show only the worktrees on a detached HEAD, with no branch checked out and none being rebased." },
};

export const CLEAR_SIDEBAR_FILTERS = "Clear filters";

/** The menu's name, for assistive technology. */
export const SIDEBAR_FILTERS_MENU = "Filter the worktrees";

/** Sets the entry drawn last so far apart from what follows. */
function separate(items: ChoiceItem<SidebarFilterChoice>[]): void {
	const last = items[items.length - 1];
	if (last) last.separatorAfter = true;
}

/** One tag's entry (issue 1636): its color and name, ticked while the list shows only the ticked tags. */
function tagItem(tag: Tag, filters: SidebarFilters): ChoiceItem<SidebarFilterChoice> {
	const id = `tag:${tag.id}` as const;
	return { id, label: tag.name, description: `Show only worktrees tagged ${tag.name}, or with another ticked tag.`, swatch: tag.color, checked: filters.tags.includes(tag.id), checkbox: true, choice: id };
}

/** The entries: each filter, then each tag of Settings, ticked while on, then Clear, off while none is. */
export function sidebarFilterItems(filters: SidebarFilters, tags: readonly Tag[]): ChoiceItem<SidebarFilterChoice>[] {
	const on = sidebarFiltersOn(filters);
	const items: ChoiceItem<SidebarFilterChoice>[] = SIDEBAR_FILTER_IDS.map(id => ({ id, label: SIDEBAR_FILTER_WORDS[id].label, description: SIDEBAR_FILTER_WORDS[id].description, checked: filters[id], checkbox: true, choice: id }));
	separate(items);
	items.push(...tags.map(tag => tagItem(tag, filters)));
	separate(items);
	items.push({ id: "clear", label: CLEAR_SIDEBAR_FILTERS, description: "Turn every filter of this menu off.", disabled: on === 0, note: on === 0 ? "No filter is on." : null, choice: "clear" });
	return items;
}

/** The filters after a choice: one turned on or off, or none on after Clear. */
export function chooseSidebarFilter(filters: SidebarFilters, choice: SidebarFilterChoice): SidebarFilters {
	if (choice === "clear") return noSidebarFilters();
	const tag = tagOfMenuItem(choice);
	if (tag !== null) return { ...filters, tags: filters.tags.includes(tag) ? filters.tags.filter(id => id !== tag) : [...filters.tags, tag] };
	const id = choice as SidebarFilterId;
	return { ...filters, [id]: !filters[id] };
}

/** The filter button's name and tooltip: what it is, and how many filters are on. */
export function describeFiltersButton(filters: SidebarFilters): string {
	const on = sidebarFiltersOn(filters);
	return on === 0 ? "Filters" : `Filters, ${on} on`;
}

/** What the sidebar says when no worktree shows: the typed filter, the menu, or both, and how to see them again. */
export function describeNothingMatches(typed: boolean, filters: SidebarFilters): string {
	const menu = sidebarFiltersOn(filters) > 0;
	if (typed && menu) return "No worktree matches that filter and the filters that are on. Clear them in Filters to see more.";
	if (menu) return "No worktree passes the filters that are on. Clear them in Filters to see more.";
	return "No worktree matches that filter.";
}

import { type RowArrangement, WORKTREE_SORTS, type WorktreeSort } from "../shared/row-sort";
import type { ChoiceItem } from "./components/RepositoryMenu";

/**
 * Words for the choices of how worktree rows are grouped and sorted (issue
 * 1635), in the sidebar's menu and in Settings, Layout. Pure, so it is tested
 * without a window.
 */

export const SORT_LABELS: Readonly<Record<WorktreeSort, string>> = { "my-order": "My order", issue: "Issue", name: "Name" };

/** What each sort does, for assistive technology. */
const SORT_DESCRIPTIONS: Readonly<Record<WorktreeSort, string>> = {
	"my-order": "The order you dragged the rows into. Rows can be moved only in this one.",
	issue: "The highest issue number first, then the worktrees with no linked issue by branch name.",
	name: "A to Z by the name on the row.",
};

export const GROUP_BY_TAG_LABEL = "Group by tag";

/** The menu's name, for assistive technology. */
export const ARRANGE_MENU = "Group and sort the worktrees";

/** The Settings group and its two fields, also what the Settings search finds. */
export const ROW_SETTINGS_TEXT = { group: "Worktree rows", groupByTag: "Group worktrees by tag", sort: "Sort worktrees by" } as const;

/** The button's name and tooltip: what it is, and the sort while rows are not in My order. */
export function describeArrangeButton(sort: WorktreeSort): string {
	return sort === "my-order" ? "Group and sort" : `Group and sort: by ${SORT_LABELS[sort]}`;
}

/** A choice of the menu: turn Group by tag on or off, or a sort. */
export type ArrangeChoice = "group" | WorktreeSort;

/** The entries: Group by tag, ticked while on, then each sort, the chosen one marked. */
export function arrangeItems({ groupByTag, sort }: RowArrangement): ChoiceItem<ArrangeChoice>[] {
	return [
		{ id: "group", label: GROUP_BY_TAG_LABEL, description: "Keep each tag's worktrees together, in the order of the tags in Settings.", checked: groupByTag, checkbox: true, separatorAfter: true, choice: "group" },
		...WORKTREE_SORTS.map(each => ({ id: each, label: `Sort by ${SORT_LABELS[each]}`, description: SORT_DESCRIPTIONS[each], checked: each === sort, choice: each })),
	];
}

/** What a choice of the menu changes. */
export function arrangeChange(arrangement: RowArrangement, choice: ArrangeChoice): Partial<RowArrangement> {
	return choice === "group" ? { groupByTag: !arrangement.groupByTag } : { sort: choice };
}

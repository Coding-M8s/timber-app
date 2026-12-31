import { compareNames } from "./compare-names";
import type { Worktree } from "./model";
import { worktreeLabel } from "./worktree-label";

/**
 * How the sidebar and the phone order a repository's worktree rows (issue
 * 1635). "my-order" is the dragged order (issue 418), the only one rows can be
 * moved in; the others are worked out from the rows and save nothing. Pure.
 */

export const WORKTREE_SORTS = ["my-order", "issue", "name"] as const;
export type WorktreeSort = typeof WORKTREE_SORTS[number];

export const readWorktreeSort = (value: unknown): WorktreeSort | undefined => (WORKTREE_SORTS.includes(value as WorktreeSort) ? (value as WorktreeSort) : undefined);

/** How every repository's rows are arranged: whether each tag's sit together (issue 1526), and by which sort. Saved in the app's preferences. */
export interface RowArrangement {
	groupByTag: boolean;
	sort: WorktreeSort;
}

export const DEFAULT_ROW_ARRANGEMENT: Readonly<RowArrangement> = { groupByTag: true, sort: "my-order" };

/** An arrangement as a phone got it, checked: anything malformed is undefined. */
export function readRowArrangement(value: unknown): RowArrangement | undefined {
	const { groupByTag, sort } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
	const read = readWorktreeSort(sort);
	return typeof groupByTag === "boolean" && read !== undefined ? { groupByTag, sort: read } : undefined;
}

/** What a row is sorted by. */
export type SortedRow = Pick<Worktree, "path" | "branch" | "rebasing" | "head" | "issue">;

// Two detached rows can read the same, so the path settles it.
const byName = (one: SortedRow, other: SortedRow): number => compareNames(worktreeLabel(one), worktreeLabel(other)) || compareNames(one.path, other.path);

/** A linked issue's key as its project, none for a GitHub number, and its number. */
interface Key {
	project: string;
	number: number;
}

/** The key of a row's linked issue, or null when it has none that can be read. */
function keyOf(row: SortedRow): Key | null {
	if (row.issue?.kind !== "linked") return null;
	const [, project = "", number] = /^(?:(.+)-)?(\d+)$/.exec(row.issue.key) ?? [];
	return number === undefined ? null : { project, number: Number(number) };
}

/** GitHub numbers come first, having no project; then Jira and Linear keys by project; in each, the highest number first. */
const byKey = (one: Key, other: Key): number => compareNames(one.project, other.project) || other.number - one.number;

/** Rows with a linked issue first; those without one, or with one that cannot be read, follow by name. */
function byIssue(one: SortedRow, other: SortedRow): number {
	const first = keyOf(one);
	const second = keyOf(other);
	if (first === null || second === null) return Number(first === null) - Number(second === null) || byName(one, other);
	return byKey(first, second) || byName(one, other);
}

/** Each sort's comparison, null for the order the rows came in. Another sort is one entry more. */
const COMPARISONS: Record<WorktreeSort, ((one: SortedRow, other: SortedRow) => number) | null> = {
	"my-order": null,
	issue: byIssue,
	name: byName,
};

/** The rows in the order `sort` gives them, as a new list. */
export function sortRows<Row extends SortedRow>(rows: readonly Row[], sort: WorktreeSort): Row[] {
	const comparison = COMPARISONS[sort];
	return comparison === null ? [...rows] : [...rows].sort(comparison);
}

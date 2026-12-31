/*
 * Where the keyboard goes once a deleted branch leaves the Branches section
 * (issue 1614).
 */

/**
 * The branch the keyboard goes to when `deleted` left the list: the first one
 * after it in `before`, the list as it was, that is still listed in `now`,
 * else the nearest one before it. Null when none is left.
 */
export function neighbourBranch(before: readonly string[], deleted: string, now: readonly string[]): string | null {
	const at = before.indexOf(deleted);
	if (at < 0) return null;
	const listed = new Set(now);
	return before.slice(at + 1).find(name => listed.has(name)) ?? before.slice(0, at).findLast(name => listed.has(name)) ?? null;
}

/**
 * What the section does with a delete it was told of: `keep` this list as the
 * one the branch was in, `wait` while the dialog is open and the rows are
 * inert, or `move` on, the branch being gone.
 */
export function afterDelete(
	deleted: { repository: string; branch: string } | null, repository: string, names: readonly string[], dialogOpen: boolean,
): "keep" | "wait" | "move" {
	if (deleted?.repository !== repository || names.includes(deleted.branch)) return "keep";
	return dialogOpen ? "wait" : "move";
}

/** The part of the section's body this needs, so it can be tested without a window. */
export interface BranchRows {
	querySelectorAll(selectors: string): Iterable<{ dataset: { branch?: string }; focus(): void }>;
	closest(selectors: string): { querySelector(selectors: string): { focus(): void } | null } | null;
}

/** Put the keyboard on the row of `branch`, or on the section's heading when there is no such row. */
export function focusBranch(branch: string | null, body: BranchRows): void {
	const row = [...body.querySelectorAll("[data-branch]")].find(element => element.dataset.branch === branch);
	(row ?? body.closest("section")?.querySelector(".section-fold"))?.focus();
}

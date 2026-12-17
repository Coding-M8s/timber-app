import type { Repository } from "../../shared/model";
import { applyOrder, sameOrder } from "../../shared/repository-order";
import { type RepositoryGroups } from "../../shared/repository-groups";
import type { SidebarState } from "../../shared/sidebar-state";

/**
 * What a `sidebarChanged` the window heard says about the list (issue 913): the order of the repositories, the
 * order of each one's worktrees, and the groups. The saved tags are not here: the store takes them on their own.
 * Pure, so it is tested without a window.
 */

/**
 * `repositories` in the heard order, each with its worktrees in the heard order. Only an order is applied:
 * a repository the state does not list stays (after the listed ones), and one it lists that is not on screen is
 * not made up, so the list never loses or gains a repository. The same array when nothing moves.
 */
export function withHeardOrders(repositories: readonly Repository[], heard: SidebarState): readonly Repository[] {
	const ordered = applyOrder(repositories, heard.repositories).map(repository => {
		const order = heard.worktreeOrders[repository.path];
		if (order === undefined) return repository;
		const worktrees = applyOrder(repository.worktrees, order);
		return sameOrder(worktrees, repository.worktrees) ? repository : { ...repository, worktrees };
	});
	const unchanged = ordered.every((repository, at) => repository === repositories[at]);
	return unchanged ? repositories : ordered;
}

/** Whether two sets of groups are the same groups with the same members. Membership keys may come in another order. */
export function sameGroups(one: RepositoryGroups, other: RepositoryGroups): boolean {
	const own = Object.entries(one.membership);
	return JSON.stringify(one.groups) === JSON.stringify(other.groups)
		&& own.length === Object.keys(other.membership).length
		&& own.every(([path, group]) => other.membership[path] === group);
}

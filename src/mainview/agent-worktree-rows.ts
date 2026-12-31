import { type NestedRows, nestAgentWorktrees } from "../shared/agent-worktrees";
import type { Repository, Worktree } from "../shared/model";
import { groupArenaRows } from "./arena-format";
import { inBlocks } from "../shared/row-blocks";
import { sortRows } from "../shared/row-sort";
import { type RankState, sidebarRank } from "./sidebar-pins";
import type { AppState } from "./store/state";

type SortState = { preferences: Pick<AppState["preferences"], "worktreeSort"> };

/**
 * A repository's rows as the sidebar draws them (issue 503): an arena's
 * attempts apart, and the other rows split into those at the top level and
 * the agent worktrees under each, sorted as Sort by says (issue 1635). Pure.
 */
export function nestedRowsOf(state: NestingState & RankState & SortState, repository: Repository): NestedRows<Worktree> {
	const { top, children } = nestingOf(state, repository);
	const sorted = (rows: readonly Worktree[]) => sortRows(rows, state.preferences.worktreeSort);
	// Pinned rows first (issue 848), then by tag (issue 1526), only at the top level: an agent worktree stays under its row, whatever its tag.
	return { top: inBlocks(sorted(top), sidebarRank(state, repository.path)), children: new Map([...children].map(([path, rows]) => [path, sorted(rows)])) };
}

/**
 * Every worktree of a repository in the sidebar's order, whatever is
 * collapsed or filtered there: each top-level row with its agent worktrees
 * after it, then the arenas' attempts.
 */
export function sidebarOrderOf(state: NestingState & RankState & SortState, repository: Repository): Worktree[] {
	const { top, children } = nestedRowsOf(state, repository);
	const attempts = groupArenaRows(repository.worktrees, state.arenas[repository.path]).arenas.flatMap(arena => arena.rows.map(row => row.worktree));
	return [...top.flatMap(row => [row, ...(children.get(row.path) ?? [])]), ...attempts];
}

type NestingState = Pick<AppState, "arenas" | "agentParents">;

/** Which rows sit under which, in the saved order: for what needs only the agent worktrees under a row. */
export function nestingOf(state: NestingState, repository: Repository): NestedRows<Worktree> {
	return nestAgentWorktrees(groupArenaRows(repository.worktrees, state.arenas[repository.path]).plain, state.agentParents[repository.path]);
}

/** The path of the worktree whose list of agent worktrees holds this one, or null when it is at the top level or not listed. */
export function agentListHolding(state: Pick<AppState, "arenas" | "agentParents" | "repositories">, repositoryPath: string, worktreeId: string): string | null {
	const repository = state.repositories.find(candidate => candidate.path === repositoryPath);
	if (!repository) return null;
	for (const [parent, children] of nestingOf(state, repository).children) {
		if (children.some(child => child.id === worktreeId)) return parent;
	}
	return null;
}

/** One list of agent worktrees as the sidebar draws it. */
export interface AgentListRows {
	/** Every agent worktree under the row, for the count. */
	all: Worktree[];
	/** Those that show when it is open: all of them, or those that match the filter. */
	shown: Worktree[];
	open: boolean;
}

/** What a repository's plain rows show: the top-level rows, the list under each that has one, and the paths of every row drawn. */
export interface ShownAgentRows {
	top: Worktree[];
	lists: ReadonlyMap<string, AgentListRows>;
	/** In the order drawn, each top-level row with its open list after it: Shift-click ranges over it (issue 849). */
	drawn: ReadonlySet<string>;
}

/**
 * Which rows show, from the nesting of every row of the repository and the
 * rows that match the filter (all of them when none is typed). A list is
 * open as the person left it; while a filter is typed it is open only when
 * one of its rows matches, and shows only those. A top-level row shows when
 * it matches, or one of its agent worktrees does, so a match is seen under
 * its parent; a parent that shows only for its agent worktrees, as under a
 * filter of the Filters menu (issue 848), has its list open, so what it
 * shows for is in sight.
 */
export function shownAgentRows(nested: NestedRows<Worktree>, matches: readonly Worktree[], query: string, openLists: readonly string[]): ShownAgentRows {
	const matching = new Set(matches.map(worktree => worktree.path));
	const lists = new Map<string, AgentListRows>();
	const top: Worktree[] = [];
	const drawn = new Set<string>();
	for (const row of nested.top) {
		const all = nested.children.get(row.path) ?? [];
		const shown = all.filter(child => matching.has(child.path));
		if (!matching.has(row.path) && shown.length === 0) continue;
		top.push(row);
		drawn.add(row.path);
		if (all.length === 0) continue;
		const open = query === "" && matching.has(row.path) ? openLists.includes(row.path) : shown.length > 0;
		lists.set(row.path, { all, shown, open });
		if (open) for (const child of shown) drawn.add(child.path);
	}
	return { top, lists, drawn };
}

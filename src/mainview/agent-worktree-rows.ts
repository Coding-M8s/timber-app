import { type NestedRows, nestAgentWorktrees } from "../shared/agent-worktrees";
import type { Repository, Worktree } from "../shared/model";
import { groupArenaRows } from "./arena-format";
import { type Layout, pinsOf } from "../shared/layout";
import { pinnedFirst } from "./sidebar-pins";
import type { AppState } from "./store/state";

/**
 * A repository's rows as the sidebar draws them (issue 503): an arena's
 * attempts apart, and the other rows split into those at the top level and
 * the agent worktrees under each. Pure.
 */
/** The state the rows are read from. Without the layout no row is pinned, as when only the agent worktrees are asked for. */
type RowsState = Pick<AppState, "arenas" | "agentParents"> & { layout?: Pick<Layout, "pinnedWorktrees"> };

export function nestedRowsOf(state: RowsState, repository: Repository): NestedRows<Worktree> {
	const nested = nestAgentWorktrees(groupArenaRows(repository.worktrees, state.arenas[repository.path]).plain, state.agentParents[repository.path]);
	// Pinned rows first (issue 848), only at the top level: an agent worktree stays under its row.
	const top = state.layout === undefined ? nested.top : pinnedFirst(nested.top, pinsOf(state.layout, repository.path));
	return top === nested.top ? nested : { ...nested, top: [...top] };
}

/** The path of the worktree whose list of agent worktrees holds this one, or null when it is at the top level or not listed. */
export function agentListHolding(state: Pick<AppState, "arenas" | "agentParents" | "repositories">, repositoryPath: string, worktreeId: string): string | null {
	const repository = state.repositories.find(candidate => candidate.path === repositoryPath);
	if (!repository) return null;
	for (const [parent, children] of nestedRowsOf(state, repository).children) {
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

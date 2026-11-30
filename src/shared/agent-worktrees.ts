/**
 * Agent worktrees under the worktree of the session that made them (issue
 * 503). The main process reads Claude Code's transcripts for which session
 * made which worktree (src/bun/agent-worktrees.ts); this decides, purely,
 * which rows of the sidebar sit under which.
 */

/**
 * For each worktree path an agent transcript names a parent for, the
 * parent session's working folder, as its own transcript says it. A path
 * that is not a key has no known parent.
 */
export type AgentWorktreeParents = Readonly<Record<string, string>>;

/** The rows of a repository's list, split into those at the top level and, by the path of each, the agent worktrees under it. */
export interface NestedRows<Row> {
	top: Row[];
	children: ReadonlyMap<string, Row[]>;
}

/**
 * Split rows, in the order shown, into the top level and the agent worktrees
 * under each top-level row. A row sits under another only when its parent
 * is one of these rows and not itself; a parent that is itself an agent
 * worktree passes its rows up to the top-level one it sits under, so the
 * list is one level deep. A chain that loops leaves its rows at the top.
 * Every list keeps the order of `rows`.
 */
export function nestAgentWorktrees<Row extends { path: string }>(rows: readonly Row[], parents: AgentWorktreeParents | undefined): NestedRows<Row> {
	if (parents === undefined || Object.keys(parents).length === 0) return { top: [...rows], children: new Map() };
	const listed = new Set(rows.map(row => row.path));
	const parentOf = (path: string): string | null => {
		const parent = parents[path];
		return parent !== undefined && parent !== path && listed.has(parent) ? parent : null;
	};
	/** The top-level row a row sits under, or null when it is at the top itself. */
	const ancestorOf = (path: string): string | null => {
		const seen = new Set([path]);
		let ancestor: string | null = null;
		for (let parent = parentOf(path); parent !== null; parent = parentOf(parent)) {
			if (seen.has(parent)) return null;
			seen.add(parent);
			ancestor = parent;
		}
		return ancestor;
	};
	const top: Row[] = [];
	const children = new Map<string, Row[]>();
	for (const row of rows) {
		const ancestor = ancestorOf(row.path);
		if (ancestor === null) {
			top.push(row);
			continue;
		}
		const list = children.get(ancestor);
		if (list) list.push(row);
		else children.set(ancestor, [row]);
	}
	return { top, children };
}

/** The paths of the rows at the top level, the only ones that move. */
export function topLevelPaths<Row extends { path: string }>(rows: readonly Row[], parents: AgentWorktreeParents | undefined): string[] {
	return nestAgentWorktrees(rows, parents).top.map(row => row.path);
}

/** How the toggle line names its list: "1 agent worktree", "8 agent worktrees". */
export function agentWorktreeCount(count: number): string {
	return `${count} agent ${count === 1 ? "worktree" : "worktrees"}`;
}

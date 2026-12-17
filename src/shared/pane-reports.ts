import { type PaneRef, type SavedPanes, indexRefs, mapPanes, readPanes, readRef, refKey, withDocLimit, withoutDocs } from "./saved-panes";
import { type RestoreTag, SAVED_SESSIONS_PER_WORKTREE, type SavedSessions } from "./saved-sessions";

/**
 * The pane layout of each worktree as the save of the sessions keeps it
 * (issue 840), with its kept file and diff tabs (issue 909): as the window last reported it, or as the file had it for a
 * worktree the window has not reported. The main process and the mock
 * engine keep one each and hand `all()` to `buildSavedSessions`. Pure.
 */
export interface PaneReports {
	/** Keep the layouts a file had, but for worktrees reported already. */
	seed(read: SavedSessions | null): void;
	/** The window's layout of a worktree, each tab a `PaneRef`, or null for none. What cannot be trusted is left out. */
	report(worktree: unknown, panes: unknown): void;
	/** A running session was put to sleep: its tab is its sleeping chip's from now on, by its saved index. */
	slept(id: string, tag: RestoreTag): void;
	/** A sleeping chip was closed: its tab goes now, as a session put to sleep later may take its index. */
	dropped(tag: RestoreTag): void;
	/** These worktrees are gone: their layouts go with them. */
	forget(worktrees: readonly string[]): void;
	/** The worktree `from` is now `to`: its layout goes along, without its file and diff tabs, which the window does not move (issue 909). */
	move(from: string, to: string): void;
	all(): ReadonlyMap<string, SavedPanes<PaneRef>>;
}

export function createPaneReports(): PaneReports {
	const panes = new Map<string, SavedPanes<PaneRef>>();

	/** Change the tabs of a worktree's layout: a tab `map` answers null for leaves its pane. */
	function remap(worktree: string, map: (ref: PaneRef) => PaneRef | null): void {
		const kept = panes.get(worktree);
		if (kept === undefined) return;
		const next = mapPanes(kept, map, refKey);
		if (next === null) panes.delete(worktree);
		else panes.set(worktree, next);
	}

	return {
		seed(read) {
			if (read === null) return;
			for (const [worktree, entry] of Object.entries(read.worktrees)) if (entry.panes !== undefined && !panes.has(worktree)) panes.set(worktree, indexRefs(entry.panes));
		},
		report(worktree, reported) {
			if (typeof worktree !== "string" || worktree === "") return;
			const read = readPanes(reported, withDocLimit(raw => readRef(raw, SAVED_SESSIONS_PER_WORKTREE)), refKey);
			if (read === null) panes.delete(worktree);
			else panes.set(worktree, read);
		},
		slept: (id, tag) => remap(tag.worktree, ref => "session" in ref && ref.session === id ? { index: tag.index } : ref),
		dropped: tag => remap(tag.worktree, ref => "index" in ref && ref.index === tag.index ? null : ref),
		forget(worktrees) {
			for (const worktree of worktrees) panes.delete(worktree);
		},
		move(from, to) {
			const kept = panes.get(from);
			panes.delete(from);
			const moved = kept === undefined ? null : withoutDocs(kept, refKey);
			if (moved !== null) panes.set(to, moved);
		},
		all: () => panes,
	};
}

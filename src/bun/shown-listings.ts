import type { Repository, WorktreeChanges } from "../shared/model";

/**
 * The listings the window was last given, by repository: what its sidebar row
 * and header show of each worktree (issue 1369). Only the window's own
 * `listRepositories` and `loadRepository` answers count. A phone's reads, and
 * the reads of the Changes view, chops, and launches, never reach the sidebar,
 * so they are not kept here.
 */
export interface ShownListings {
	/** Run one of the window's reads, and keep what it answers once it ends, unless a read begun later answered first. */
	shown<T extends Repository | Repository[] | null>(read: () => Promise<T>): Promise<T>;
	/**
	 * The changes the window shows of a worktree, by its registered path, once
	 * the window's reads under way now have ended. Null when no listing the
	 * window was given has the worktree.
	 */
	changesOf(place: { repository: string; worktree: string }): Promise<WorktreeChanges | null>;
}

export function createShownListings(): ShownListings {
	/** How many reads have begun, so an older read that ends late does not replace a newer one. */
	let begun = 0;
	const kept = new Map<string, { order: number; repository: Repository }>();
	const running = new Set<Promise<unknown>>();

	function keep(order: number, answer: Repository | Repository[] | null): void {
		const listed = answer === null ? [] : Array.isArray(answer) ? answer : [answer];
		for (const repository of listed) {
			// A failed read carries no worktrees, and the window keeps showing the last good list.
			if (repository.failure !== null) continue;
			const before = kept.get(repository.path);
			if (before === undefined || before.order < order) kept.set(repository.path, { order, repository });
		}
	}

	return {
		async shown(read) {
			const order = ++begun;
			const run = read();
			running.add(run);
			try {
				const answer = await run;
				keep(order, answer);
				return answer;
			} finally {
				running.delete(run);
			}
		},

		async changesOf({ repository, worktree }) {
			await Promise.allSettled([...running]);
			const listed = kept.get(repository)?.repository.worktrees.find(candidate => candidate.path === worktree);
			return listed?.changes ?? null;
		},
	};
}

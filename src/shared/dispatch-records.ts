import { crewRefusalFile } from "./crew";
import { noCrewPlan, withCrewReply } from "./crew-plan";
import { type SavedDispatches, WORKERS_AT_ONCE } from "./dispatch-queue";
import { withoutFollowUps } from "./follow-up-queue";
import { goodListings, type Repository } from "./model";
import { scorecardAfterRemoval } from "./scorecard";

/**
 * The rules for what Dispatch keeps of a repository: which records belong to a
 * worktree, when they go with it, and the refusal of a `send` that loses its
 * worker. Where they are kept is a `DispatchStorage`: the settings file in the
 * app (../bun/dispatched-workers.ts), memory in the mock.
 */
export interface DispatchRecords {
	/** What is kept of a repository: its workers, the oldest first, its queue, in order, and its limit. */
	read(repository: string): Promise<SavedDispatches>;
	/** Change it, after every change asked for before, in one write. Throws when it could not be saved. */
	change(repository: string, next: (saved: SavedDispatches) => SavedDispatches): Promise<void>;
	/** A mark to take before a listing starts: a worker added after it is newer than what the listing saw. */
	mark(): number;
	/** Drop the records whose worktree listings no longer name, so a worktree made later at the same path is not taken for one. Only a listing that worked counts. Answers the repositories that lost one. */
	forgetRemoved(repositories: readonly Repository[], mark: number): Promise<string[]>;
}

/** Where they are kept. */
export interface DispatchStorage {
	read(repository: string): Promise<SavedDispatches>;
	/**
	 * Change these repositories', after every change asked for before, in one
	 * write. `next` gets the records as they are kept, not a copy: what is new
	 * in its answer is told from them by identity. Throws when it could not be saved.
	 */
	update(repositories: readonly string[], next: (repository: string, saved: SavedDispatches) => SavedDispatches): Promise<void>;
}

/** What is kept of a repository that has nothing yet. */
export const NO_DISPATCHES: SavedDispatches = { workers: [], queue: [], limit: WORKERS_AT_ONCE };

/** Records that last as long as the app runs, in `kept`. */
export function memoryDispatchStorage(kept = new Map<string, SavedDispatches>()): DispatchStorage {
	return {
		read: async repository => kept.get(repository) ?? NO_DISPATCHES,
		async update(repositories, next) {
			for (const path of repositories) kept.set(path, next(path, kept.get(path) ?? NO_DISPATCHES));
		},
	};
}

/** The worktrees `after` has a record of and `before` has none of. */
function newWorktrees(before: readonly { worktree: string }[] = [], after: readonly { worktree: string }[] = []): string[] {
	const known = new Set(before.map(each => each.worktree));
	return after.flatMap(each => known.has(each.worktree) ? [] : [each.worktree]);
}

/** What a worktree's record of failing checks is counted as when added. */
const checksKey = (worktree: string) => `checks:${worktree}`;

export function createDispatchRecords(storage: DispatchStorage): DispatchRecords {
	// A count of workers and follow-ups added, and the count each was added at in this run. One kept from before is older than any listing.
	let changes = 0;
	const addedAt = new Map<string, number>();

	/** Count the workers and follow-ups that are new, before the write, so a listing that began earlier never drops one. */
	function countAdded(before: SavedDispatches, after: SavedDispatches): void {
		for (const worker of after.workers) if (!before.workers.includes(worker)) addedAt.set(worker.worktree, ++changes);
		const known = new Set((before.followUps ?? []).map(each => each.id));
		for (const { id } of after.followUps ?? []) if (!known.has(id)) addedAt.set(id, ++changes);
		for (const worktree of newWorktrees(before.switches, after.switches)) addedAt.set(worktree, ++changes);
		for (const worktree of newWorktrees(before.checkReturns, after.checkReturns)) addedAt.set(checksKey(worktree), ++changes);
		for (const worktree of newWorktrees(before.reviews, after.reviews)) addedAt.set(worktree, ++changes);
		for (const worktree of newWorktrees(before.merges?.pulls, after.merges?.pulls)) addedAt.set(worktree, ++changes);
	}

	/** Whether a worker or follow-up is still there: its worktree is listed, or it was added after the listing began. */
	function stays(repository: Repository, mark: number): (worktree: string, added: string) => boolean {
		const listed = new Set(repository.worktrees.map(worktree => worktree.path));
		return (worktree, added) => listed.has(worktree) || (addedAt.get(added) ?? 0) > mark;
	}

	function losesAny({ workers, followUps = [], switches = [], checkReturns = [], reviews = [], merges }: SavedDispatches, repository: Repository, mark: number): boolean {
		const still = stays(repository, mark);
		return !workers.every(worker => worker.attempt !== undefined || still(worker.worktree, worker.worktree))
			|| ![...switches, ...reviews, ...merges?.pulls ?? []].every(one => still(one.worktree, one.worktree)) || !followUps.every(each => still(each.worktree, each.id))
			|| !checkReturns.every(each => still(each.worktree, checksKey(each.worktree)));
	}

	/** What is left of a repository's, with a refusal for each `send` that was not answered. */
	function withoutRemoved(saved: SavedDispatches, repository: Repository, mark: number): SavedDispatches {
		const still = stays(repository, mark);
		const gone = (saved.followUps ?? []).filter(each => !still(each.worktree, each.id));
		const unanswered = gone.flatMap(each => each.ask === undefined ? [] : [{ id: each.id, session: each.ask.session }]);
		const crewPlan = unanswered.reduce((plan, request) => withCrewReply(plan, request, crewRefusalFile(request.id, "The worker's worktree was removed.")), saved.crewPlan ?? noCrewPlan());
		return {
			...withoutFollowUps(saved, each => gone.includes(each)),
			// A race's (issue 1244) are settled from its arena: a pick can move the winner's folder.
			workers: saved.workers.filter(worker => worker.attempt !== undefined || still(worker.worktree, worker.worktree)),
			...(saved.switches === undefined ? {} : { switches: saved.switches.filter(each => still(each.worktree, each.worktree)) }),
			...(saved.checkReturns === undefined ? {} : { checkReturns: saved.checkReturns.filter(each => still(each.worktree, checksKey(each.worktree))) }),
			...(saved.reviews === undefined ? {} : { reviews: saved.reviews.filter(each => still(each.worktree, each.worktree)) }),
			...(saved.merges === undefined ? {} : { merges: { ...saved.merges, pulls: saved.merges.pulls.filter(each => still(each.worktree, each.worktree)) } }),
			...(unanswered.length === 0 ? {} : { crewPlan }),
			...(saved.scorecard === undefined ? {} : { scorecard: scorecardAfterRemoval(saved, worktree => still(worktree, worktree)) }),
		};
	}

	return {
		read: async repository => structuredClone(await storage.read(repository)),
		change: (repository, next) => storage.update([repository], (_path, saved) => {
			const after = next(saved);
			countAdded(saved, after);
			return after;
		}),
		mark: () => changes,
		async forgetRemoved(repositories, mark) {
			const losing: Repository[] = [];
			for (const repository of goodListings(repositories)) {
				const saved = await storage.read(repository.path);
				if (losesAny(saved, repository, mark)) losing.push(repository);
			}
			// Most listings drop nothing: those never wait for the other changes to the file.
			if (losing.length === 0) return [];
			const paths = losing.map(repository => repository.path);
			// Only tidying: the next listing tries again.
			await storage.update(paths, (path, saved) => withoutRemoved(saved, losing.find(repository => repository.path === path)!, mark)).catch(() => {});
			return paths;
		},
	};
}

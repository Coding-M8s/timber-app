import { crewRefusalFile } from "../shared/crew";
import { isEmptyCrewPlan, noCrewPlan, withCrewReply } from "../shared/crew-plan";
import { type SavedDispatches, WORKERS_AT_ONCE } from "../shared/dispatch-queue";
import type { Repository } from "../shared/model";
import type { SavedRepository, Settings } from "../shared/settings";
import { overrideRepositoryPaths } from "./git-engine";
import type { SettingsHolder } from "./settings";
import { goodListings } from "./sidebar-tags";

/**
 * What Dispatch keeps of a repository, in the settings file on its entry, so
 * it goes with it when it leaves the list: the workers it made (issue 1091),
 * the queue, and the limit (issue 1092). While TIMBER_APP_REPOS names the
 * list there is no entry to keep them on, and they last as long as the app
 * runs.
 */
export interface DispatchedWorkers {
	/** What is kept of a repository: its workers, the oldest first, its queue, in order, and its limit. */
	read(repository: string): Promise<SavedDispatches>;
	/** Change it, after every change asked for before, in one write. Throws when it could not be saved. */
	change(repository: string, next: (saved: SavedDispatches) => SavedDispatches): Promise<void>;
	/** A mark to take before a listing starts: a worker added after it is newer than what the listing saw. */
	mark(): number;
	/** Drop the workers, and the follow-ups that wait, whose worktree listings no longer name, so a worktree made later at the same path is not taken for one. Only a listing that worked counts. Answers the repositories that lost one. */
	forgetRemoved(repositories: readonly Repository[], mark: number): Promise<string[]>;
}

/** The worktrees `after` has a record of and `before` has none of. */
function newWorktrees(before: readonly { worktree: string }[] = [], after: readonly { worktree: string }[] = []): string[] {
	const known = new Set(before.map(each => each.worktree));
	return after.flatMap(each => known.has(each.worktree) ? [] : [each.worktree]);
}

/** What a worktree's record of failing checks is counted as when added. */
const checksKey = (worktree: string) => `checks:${worktree}`;

const NOTHING: SavedDispatches = { workers: [], queue: [], limit: WORKERS_AT_ONCE };

const savedOf = (entry: SavedRepository | undefined): SavedDispatches => ({
	workers: entry?.dispatched ?? [], queue: entry?.dispatchQueue ?? [], limit: entry?.workersAtOnce ?? WORKERS_AT_ONCE,
	...(entry?.crewPlan === undefined ? {} : { crewPlan: entry.crewPlan }),
	...(entry?.followUps === undefined ? {} : { followUps: entry.followUps }),
	...(entry?.switches === undefined ? {} : { switches: entry.switches }),
	...(entry?.checkReturns === undefined ? {} : { checkReturns: entry.checkReturns }),
	...(entry?.lead === undefined ? {} : { lead: entry.lead }),
	...(entry?.reviews === undefined ? {} : { reviews: entry.reviews }),
});

/** The entry with what Dispatch keeps, each part only once there is any, so an older file stays as it was. */
function withSaved({ dispatched: _workers, dispatchQueue: _queue, crewPlan: _plan, followUps: _followUps, switches: _switches, checkReturns: _checkReturns, reviews: _reviews, lead: _lead, workersAtOnce, ...rest }: SavedRepository, { workers, queue, limit, crewPlan, followUps, switches, checkReturns, reviews, lead }: SavedDispatches): SavedRepository {
	return {
		...rest,
		...(workers.length > 0 ? { dispatched: workers } : {}),
		...(queue.length > 0 ? { dispatchQueue: queue } : {}),
		...(crewPlan === undefined || isEmptyCrewPlan(crewPlan) ? {} : { crewPlan }),
		...(followUps === undefined || followUps.length === 0 ? {} : { followUps }),
		...(switches === undefined || switches.length === 0 ? {} : { switches }),
		...(checkReturns === undefined || checkReturns.length === 0 ? {} : { checkReturns }),
		...(lead === undefined ? {} : { lead }),
		...(reviews === undefined || reviews.length === 0 ? {} : { reviews }),
		...(workersAtOnce !== undefined || limit !== WORKERS_AT_ONCE ? { workersAtOnce: limit } : {}),
	};
}

export function createDispatchedWorkers(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): DispatchedWorkers {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	const unsaved = new Map<string, SavedDispatches>();
	// A count of workers and follow-ups added, and the count each was added at in this run. One read from the file is older than any listing.
	let changes = 0;
	const addedAt = new Map<string, number>();

	const current = async (repository: string) => overridden()
		? unsaved.get(repository) ?? NOTHING
		: savedOf((await holder.current()).repositories.find(entry => entry.path === repository));

	/** Count the workers and follow-ups that are new, before the write, so a listing that began earlier never drops one. */
	function countAdded(before: SavedDispatches, after: SavedDispatches): void {
		for (const worker of after.workers) if (!before.workers.includes(worker)) addedAt.set(worker.worktree, ++changes);
		const known = new Set((before.followUps ?? []).map(each => each.id));
		for (const { id } of after.followUps ?? []) if (!known.has(id)) addedAt.set(id, ++changes);
		for (const worktree of newWorktrees(before.switches, after.switches)) addedAt.set(worktree, ++changes);
		for (const worktree of newWorktrees(before.checkReturns, after.checkReturns)) addedAt.set(checksKey(worktree), ++changes);
		for (const worktree of newWorktrees(before.reviews, after.reviews)) addedAt.set(worktree, ++changes);
	}

	async function changeAll(next: (repository: string, saved: SavedDispatches) => SavedDispatches, only: readonly string[]): Promise<void> {
		if (overridden()) {
			for (const path of only) unsaved.set(path, next(path, unsaved.get(path) ?? NOTHING));
			return;
		}
		await holder.inTurn(async () => {
			const settings = await holder.current();
			const repositories = settings.repositories.map(entry => only.includes(entry.path) ? withSaved(entry, next(entry.path, savedOf(entry))) : entry);
			await holder.save({ ...settings, repositories } satisfies Settings);
		});
	}

	/** Whether a worker or follow-up is still there: its worktree is listed, or it was added after the listing began. */
	function stays(repository: Repository, mark: number): (worktree: string, added: string) => boolean {
		const listed = new Set(repository.worktrees.map(worktree => worktree.path));
		return (worktree, added) => listed.has(worktree) || (addedAt.get(added) ?? 0) > mark;
	}

	function losesAny({ workers, followUps = [], switches = [], checkReturns = [], reviews = [] }: SavedDispatches, repository: Repository, mark: number): boolean {
		const still = stays(repository, mark);
		return !workers.every(worker => worker.attempt !== undefined || still(worker.worktree, worker.worktree))
			|| ![...switches, ...reviews].every(one => still(one.worktree, one.worktree)) || !followUps.every(each => still(each.worktree, each.id))
			|| !checkReturns.every(each => still(each.worktree, checksKey(each.worktree)));
	}

	/** What is left of a repository's, with a refusal for each `send` that was not answered. */
	function withoutRemoved(saved: SavedDispatches, repository: Repository, mark: number): SavedDispatches {
		const still = stays(repository, mark);
		const gone = (saved.followUps ?? []).filter(each => !still(each.worktree, each.id));
		const unanswered = gone.flatMap(each => each.ask === undefined ? [] : [{ id: each.id, session: each.ask.session }]);
		const crewPlan = unanswered.reduce((plan, request) => withCrewReply(plan, request, crewRefusalFile(request.id, "The worker's worktree was removed.")), saved.crewPlan ?? noCrewPlan());
		return {
			...saved,
			// A race's (issue 1244) are settled from its arena: a pick can move the winner's folder.
			workers: saved.workers.filter(worker => worker.attempt !== undefined || still(worker.worktree, worker.worktree)),
			...(saved.followUps === undefined ? {} : { followUps: saved.followUps.filter(each => !gone.includes(each)) }),
			...(saved.switches === undefined ? {} : { switches: saved.switches.filter(each => still(each.worktree, each.worktree)) }),
			...(saved.checkReturns === undefined ? {} : { checkReturns: saved.checkReturns.filter(each => still(each.worktree, checksKey(each.worktree))) }),
			...(saved.reviews === undefined ? {} : { reviews: saved.reviews.filter(each => still(each.worktree, each.worktree)) }),
			...(unanswered.length === 0 ? {} : { crewPlan }),
		};
	}

	return {
		read: async repository => structuredClone(await current(repository)),
		change: (repository, next) => changeAll((_path, saved) => {
			const after = next(saved);
			countAdded(saved, after);
			return after;
		}, [repository]),
		mark: () => changes,
		async forgetRemoved(repositories, mark) {
			const losing: Repository[] = [];
			for (const repository of goodListings(repositories)) {
				const saved = await current(repository.path);
				if (losesAny(saved, repository, mark)) losing.push(repository);
			}
			// Most listings drop nothing: those never wait for the other changes to the file.
			if (losing.length === 0) return [];
			const paths = losing.map(repository => repository.path);
			// Only tidying: the next listing tries again.
			await changeAll((path, saved) => withoutRemoved(saved, losing.find(repository => repository.path === path)!, mark), paths).catch(() => {});
			return paths;
		},
	};
}

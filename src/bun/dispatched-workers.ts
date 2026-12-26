import { isEmptyCrewPlan } from "../shared/crew-plan";
import type { DispatchedWorker } from "../shared/dispatch";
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
	/** Drop the workers whose worktree listings no longer name, so a worktree made later at the same path is not taken for one. Only a listing that worked counts. Answers the repositories that lost one. */
	forgetRemoved(repositories: readonly Repository[], mark: number): Promise<string[]>;
}

const NOTHING: SavedDispatches = { workers: [], queue: [], limit: WORKERS_AT_ONCE };

const savedOf = (entry: SavedRepository | undefined): SavedDispatches => ({
	workers: entry?.dispatched ?? [], queue: entry?.dispatchQueue ?? [], limit: entry?.workersAtOnce ?? WORKERS_AT_ONCE,
	...(entry?.crewPlan === undefined ? {} : { crewPlan: entry.crewPlan }),
});

/** The entry with what Dispatch keeps, each part only once there is any, so an older file stays as it was. */
function withSaved({ dispatched: _workers, dispatchQueue: _queue, crewPlan: _plan, workersAtOnce, ...rest }: SavedRepository, { workers, queue, limit, crewPlan }: SavedDispatches): SavedRepository {
	return {
		...rest,
		...(workers.length > 0 ? { dispatched: workers } : {}),
		...(queue.length > 0 ? { dispatchQueue: queue } : {}),
		...(crewPlan === undefined || isEmptyCrewPlan(crewPlan) ? {} : { crewPlan }),
		...(workersAtOnce !== undefined || limit !== WORKERS_AT_ONCE ? { workersAtOnce: limit } : {}),
	};
}

export function createDispatchedWorkers(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): DispatchedWorkers {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	const unsaved = new Map<string, SavedDispatches>();
	// A count of workers added, and the count each worktree's was added at in this run. One read from the file is older than any listing.
	let changes = 0;
	const addedAt = new Map<string, number>();

	const current = async (repository: string) => overridden()
		? unsaved.get(repository) ?? NOTHING
		: savedOf((await holder.current()).repositories.find(entry => entry.path === repository));

	/** Count the workers that are new, before the write, so a listing that began earlier never drops one. */
	function countAdded(before: SavedDispatches, after: SavedDispatches): void {
		for (const worker of after.workers) if (!before.workers.includes(worker)) addedAt.set(worker.worktree, ++changes);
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

	return {
		read: async repository => structuredClone(await current(repository)),
		change: (repository, next) => changeAll((_path, saved) => {
			const after = next(saved);
			countAdded(saved, after);
			return after;
		}, [repository]),
		mark: () => changes,
		async forgetRemoved(repositories, mark) {
			const kept = (repository: Repository) => {
				const listed = new Set(repository.worktrees.map(worktree => worktree.path));
				return (worker: DispatchedWorker) => listed.has(worker.worktree) || (addedAt.get(worker.worktree) ?? 0) > mark;
			};
			const losing: Repository[] = [];
			for (const repository of goodListings(repositories)) {
				const { workers } = await current(repository.path);
				if (!workers.every(kept(repository))) losing.push(repository);
			}
			// Most listings drop nothing: those never wait for the other changes to the file.
			if (losing.length === 0) return [];
			const paths = losing.map(repository => repository.path);
			// Only tidying: the next listing tries again.
			await changeAll((path, saved) => ({ ...saved, workers: saved.workers.filter(kept(losing.find(repository => repository.path === path)!)) }), paths).catch(() => {});
			return paths;
		},
	};
}

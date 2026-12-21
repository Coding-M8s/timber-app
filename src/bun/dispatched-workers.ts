import { type DispatchedWorker, withDispatchedWorker } from "../shared/dispatch";
import type { Repository } from "../shared/model";
import type { SavedRepository, Settings } from "../shared/settings";
import { overrideRepositoryPaths } from "./git-engine";
import type { SettingsHolder } from "./settings";
import { goodListings } from "./sidebar-tags";

/**
 * The workers Dispatch made (issue 1091), kept in the settings file on their
 * repository's entry, so they go with it when it leaves the list. While
 * TIMBER_APP_REPOS names the list there is no entry to keep them on, and
 * they last as long as the app runs.
 */
export interface DispatchedWorkers {
	/** A repository's workers, the oldest first. */
	load(repository: string): Promise<DispatchedWorker[]>;
	/** Keep a worker, in place of an earlier one of the same worktree. Throws when it could not be saved. */
	add(repository: string, worker: DispatchedWorker): Promise<void>;
	/** A mark to take before a listing starts: a worker added after it is newer than what the listing saw. */
	mark(): number;
	/** Drop the workers whose worktree listings no longer name, so a worktree made later at the same path is not taken for one. Only a listing that worked counts. Answers the repositories that lost one. */
	forgetRemoved(repositories: readonly Repository[], mark: number): Promise<string[]>;
}

export function createDispatchedWorkers(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): DispatchedWorkers {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	const unsaved = new Map<string, DispatchedWorker[]>();
	// A count of workers added, and the count each worktree's was added at in this run. One read from the file is older than any listing.
	let changes = 0;
	const addedAt = new Map<string, number>();

	const change = (settings: Settings, path: string, next: (workers: readonly DispatchedWorker[]) => DispatchedWorker[]): Settings => ({
		...settings,
		repositories: settings.repositories.map((entry): SavedRepository => {
			if (entry.path !== path) return entry;
			const { dispatched = [], ...rest } = entry;
			const workers = next(dispatched);
			return workers.length > 0 ? { ...rest, dispatched: workers } : rest;
		}),
	});

	return {
		async load(repository) {
			if (overridden()) return [...unsaved.get(repository) ?? []];
			const { repositories } = await holder.current();
			return structuredClone(repositories.find(entry => entry.path === repository)?.dispatched ?? []);
		},
		async add(repository, worker) {
			addedAt.set(worker.worktree, ++changes);
			if (overridden()) return void unsaved.set(repository, withDispatchedWorker(unsaved.get(repository) ?? [], worker));
			await holder.inTurn(async () => holder.save(change(await holder.current(), repository, workers => withDispatchedWorker(workers, worker))));
		},
		mark: () => changes,
		async forgetRemoved(repositories, mark) {
			if (overridden()) return [];
			const read = goodListings(repositories);
			const kept = (repository: Repository) => {
				const listed = new Set(repository.worktrees.map(worktree => worktree.path));
				return (worker: DispatchedWorker) => listed.has(worker.worktree) || (addedAt.get(worker.worktree) ?? 0) > mark;
			};
			const stale = (settings: Settings) => read.filter(repository => settings.repositories.find(entry => entry.path === repository.path)?.dispatched?.some(worker => !kept(repository)(worker)));
			// Most listings drop nothing: those never wait for the other changes to the file.
			if (stale(await holder.current()).length === 0) return [];
			return await holder.inTurn(async () => {
				const current = await holder.current();
				const losing = stale(current);
				const next = losing.reduce((settings, repository) => change(settings, repository.path, workers => workers.filter(kept(repository))), current);
				// Only tidying: the next listing tries again.
				if (next !== current) await holder.save(next).catch(() => {});
				return losing.map(repository => repository.path);
			});
		},
	};
}

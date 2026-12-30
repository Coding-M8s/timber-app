import { isEmptyCrewPlan } from "../shared/crew-plan";
import { type SavedDispatches, WORKERS_AT_ONCE } from "../shared/dispatch-queue";
import { createDispatchRecords, type DispatchRecords, memoryDispatchStorage } from "../shared/dispatch-records";
import type { SavedRepository, Settings } from "../shared/settings";
import { overrideRepositoryPaths } from "./git-engine";
import type { SettingsHolder } from "./settings";

/**
 * What Dispatch keeps of a repository, in the settings file on its entry, so
 * it goes with it when it leaves the list: the workers it made (issue 1091),
 * the queue, and the limit (issue 1092). While TIMBER_APP_REPOS names the
 * list there is no entry to keep them on, and they last as long as the app
 * runs. The rules for the records are ../shared/dispatch-records.ts.
 */

/** The parts that are there: one that is undefined or an empty list is left out, so an older file stays as it was. */
function present<Parts extends Record<string, unknown>>(parts: Parts): { [Part in keyof Parts]?: Exclude<Parts[Part], undefined> } {
	const there = Object.entries(parts).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0));
	return Object.fromEntries(there) as { [Part in keyof Parts]?: Exclude<Parts[Part], undefined> };
}

const savedOf = (entry: SavedRepository = {} as SavedRepository): SavedDispatches => ({
	workers: entry.dispatched ?? [], queue: entry.dispatchQueue ?? [], limit: entry.workersAtOnce ?? WORKERS_AT_ONCE,
	...present({
		crewPlan: entry.crewPlan, followUps: entry.followUps, switches: entry.switches, checkReturns: entry.checkReturns, merges: entry.merges,
		lead: entry.lead, reviews: entry.reviews, scorecard: entry.scorecard,
	}),
});

/** The entry with what Dispatch keeps, each part only once there is any. */
function withSaved({ dispatched: _workers, dispatchQueue: _queue, crewPlan: _plan, followUps: _followUps, switches: _switches, checkReturns: _checkReturns, merges: _merges, reviews: _reviews, lead: _lead, scorecard: _scorecard, workersAtOnce, ...rest }: SavedRepository, { workers, queue, limit, crewPlan, ...kept }: SavedDispatches): SavedRepository {
	return {
		...rest,
		...present({ ...kept, dispatched: workers, dispatchQueue: queue }),
		...(crewPlan === undefined || isEmptyCrewPlan(crewPlan) ? {} : { crewPlan }),
		...(workersAtOnce !== undefined || limit !== WORKERS_AT_ONCE ? { workersAtOnce: limit } : {}),
	};
}

export function createDispatchedWorkers(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): DispatchRecords {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	const unsaved = memoryDispatchStorage();

	return createDispatchRecords({
		read: async repository => overridden()
			? unsaved.read(repository)
			: savedOf((await holder.current()).repositories.find(entry => entry.path === repository)),
		async update(only, next) {
			if (overridden()) return unsaved.update(only, next);
			await holder.inTurn(async () => {
				const settings = await holder.current();
				const repositories = settings.repositories.map(entry => only.includes(entry.path) ? withSaved(entry, next(entry.path, savedOf(entry))) : entry);
				await holder.save({ ...settings, repositories } satisfies Settings);
			});
		},
	});
}

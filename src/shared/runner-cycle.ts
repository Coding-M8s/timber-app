import { type DispatchClock, SYSTEM_CLOCK } from "./dispatch-runner";
import { createTurns } from "./turns";

/**
 * The cycle of a runner of Orchestration (issue 1407): look at each
 * repository, tell only a change, wake at the next time, and forget a removed
 * repository. Each runner keeps its own step.
 *
 * - What a runner holds of a repository is made by `keep` and reached by
 *   `kept`, so a removal drops all of it at once.
 * - A removal drops it now, and again once the work that runs in the
 *   repository's turn ends. A late event of a removed repository may make an
 *   empty one again; nothing is told or woken from it.
 */

/** How often what waits for a plan limit is looked at again, at most: as often as a client may be asked. */
export const RECHECK_MILLISECONDS = 5 * 60_000;

export interface RunnerCycleParts<View> {
	includes(repository: string): Promise<boolean>;
	repositories(): Promise<readonly string[]>;
	tell(view: View): void;
	/** The system's by default; tests stand in. */
	clock?: DispatchClock;
}

export interface RunnerCycleOptions<View, Kept> {
	parts: RunnerCycleParts<View>;
	/** What there is to tell of a repository now. */
	view(repository: string): Promise<View>;
	/** The view with nothing to say, which is not told on its own. */
	empty(repository: string): View;
	/** What the runner holds of one repository. */
	keep?(): Kept;
	/** Let go of what was held, such as a timer of the runner's own. */
	discard?(kept: Kept): void;
}

export function createRunnerCycle<View, Kept = undefined>({ parts, view, empty, keep, discard }: RunnerCycleOptions<View, Kept>) {
	const clock = parts.clock ?? SYSTEM_CLOCK;
	const turn = createTurns();
	const entries = new Map<string, { kept: Kept; told?: string; off?: (() => void) | undefined }>();
	/** How often each repository was removed. */
	const removals = new Map<string, number>();

	function entryOf(repository: string) {
		const entry = entries.get(repository) ?? { kept: keep?.() as Kept };
		entries.set(repository, entry);
		return entry;
	}

	function drop(repository: string): void {
		const entry = entries.get(repository);
		if (entry === undefined) return;
		entry.off?.();
		discard?.(entry.kept);
		entries.delete(repository);
	}

	return {
		/** One piece of work of a repository at a time. */
		turn,
		kept: (repository: string): Kept => entryOf(repository).kept,
		/** Whether anything was told of it. */
		told: (repository: string) => entries.get(repository)?.told !== undefined,
		/** Tell it when it changed. Answers what it is, or null for a repository not in the list. */
		async tell(repository: string): Promise<View | null> {
			const before = removals.get(repository);
			if (!await parts.includes(repository)) return null;
			const now = await view(repository);
			// Removed while it was read, and also when it was added again meanwhile.
			if (removals.get(repository) !== before) return null;
			const entry = entryOf(repository);
			const text = JSON.stringify(now);
			if (text !== (entry.told ?? JSON.stringify(empty(repository)))) {
				entry.told = text;
				parts.tell(now);
			}
			return now;
		},
		/**
		 * Run `again` at the earliest of `times` that is still to come, and no
		 * later than in 5 minutes. A time that is past or unknown (NaN) waits
		 * those 5 minutes. With no time, nothing waits. It replaces what waited.
		 */
		wake(repository: string, times: readonly number[], again: () => void): void {
			const entry = entryOf(repository);
			entry.off?.();
			entry.off = undefined;
			if (times.length === 0) return;
			const now = clock.now();
			const next = Math.min(now + RECHECK_MILLISECONDS, ...times.filter(time => time > now));
			entry.off = clock.later(next - now, () => {
				entry.off = undefined;
				again();
			});
		},
		/** Look at every repository. */
		lookAll(look: (repository: string) => Promise<unknown>): void {
			void parts.repositories().then(all => Promise.all(all.map(look))).catch(() => {});
		},
		/** The repository was removed. */
		forget(repository: string): void {
			removals.set(repository, (removals.get(repository) ?? 0) + 1);
			drop(repository);
			// The turns are kept, so one added again still works one at a time.
			void turn(repository, async () => drop(repository));
		},
	};
}

import type { Schedule } from "../../shared/schedule";
import { keepEntries } from "./records";
import { type AppState, timberReady } from "./state";

/** The parts of the app's state that say which repositories may be read. */
export type RepositoryReadsState = Pick<AppState, "repositories" | "timber">;

/**
 * Reads of one kind of answer that each listed repository has, such as its
 * pull requests. A repository is read only while Timber is ready and it is
 * listed and available, and what it answered is dropped when it left the
 * list meanwhile. `answers` gives what is on screen, and `forget` keeps
 * only some of it.
 */
export function repositoryReads<Answer>(state: () => RepositoryReadsState, answers: () => Readonly<Record<string, Answer>>, forget: (kept: Readonly<Record<string, Answer>>) => void) {
	const reading = new Set<string>();
	return {
		/** Ask for the repository's answer, and hand it to `keep` unless the repository left the list. */
		async read(path: string, ask: () => Promise<Answer>, keep: (answer: Answer) => void): Promise<void> {
			if (!timberReady(state()) || !state().repositories.some(repository => repository.path === path && repository.available)) return;
			let answer: Answer;
			reading.add(path);
			try {
				answer = await ask();
			} finally {
				reading.delete(path);
			}
			// A repository that left the list meanwhile keeps nothing.
			if (state().repositories.some(repository => repository.path === path)) keep(answer);
		},
		/** Forget the answers of repositories no longer listed, and read every one that has none yet. */
		catchUp(refresh: (path: string) => Promise<void>): void {
			const { repositories } = state();
			const listed = new Set(repositories.map(repository => repository.path));
			const kept = keepEntries(answers(), path => listed.has(path));
			if (kept !== answers()) forget(kept);
			for (const repository of repositories) {
				// One that is being read for the first time is not asked again.
				if (repository.available && !(repository.path in answers()) && !reading.has(repository.path)) void refresh(repository.path);
			}
		},
	};
}

/**
 * Asks of one kind, per repository, at least `milliseconds` apart: the
 * first runs at once, and those that come meanwhile become one more when
 * the time is up. `allowed` is checked for each, the last one too.
 */
export function spacedAsks(schedule: Schedule, milliseconds: number, allowed: (path: string) => boolean, ask: (path: string) => void): (path: string) => void {
	/** Repositories whose spacing is running, and whether an ask came meanwhile. */
	const spacing = new Map<string, { asked: boolean }>();
	const request = (path: string): void => {
		if (!allowed(path)) return;
		const running = spacing.get(path);
		if (running) {
			running.asked = true;
			return;
		}
		const started = { asked: false };
		spacing.set(path, started);
		schedule(() => {
			spacing.delete(path);
			if (started.asked) request(path);
		}, milliseconds);
		ask(path);
	};
	return request;
}

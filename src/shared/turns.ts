/** Run one piece of work of each repository after every one asked for before, whether or not that one failed. */
export function createTurns() {
	const turns = new Map<string, Promise<unknown>>();
	return function turn<Value>(repository: string, run: () => Promise<Value>): Promise<Value> {
		const next = (turns.get(repository) ?? Promise.resolve()).then(run, run);
		turns.set(repository, next.catch(() => {}));
		return next;
	};
}

/**
 * Reads the window asks for again and again, each key's at most once in
 * `gap` milliseconds: a request sooner gets the last answer, and requests
 * while a read runs share it. There is no timer here.
 */
export function createSpacedReads<Answer>({ gap, now }: { gap: number; now: () => number }) {
	const recent = new Map<string, { at: number; answer: Answer }>();
	const running = new Map<string, Promise<Answer>>();
	return (key: string, readNow: () => Promise<Answer>): Promise<Answer> => {
		const last = recent.get(key);
		if (last && now() - last.at < gap) return Promise.resolve(last.answer);
		const pending = running.get(key);
		if (pending) return pending;
		const at = now();
		for (const [other, kept] of recent) if (at - kept.at >= gap) recent.delete(other);
		const read = readNow()
			.then(answer => {
				recent.set(key, { at, answer });
				return answer;
			})
			.finally(() => running.delete(key));
		running.set(key, read);
		return read;
	};
}

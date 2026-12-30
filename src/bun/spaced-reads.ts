/**
 * Reads the window asks for again and again, each key's at most once in
 * `gap` milliseconds: a request sooner gets the last answer, and requests
 * while a read runs share it. There is no timer here. `forget` is for a
 * change the app made itself: the next request reads anew, and shares no read
 * that began before it.
 */
export function createSpacedReads<Answer>({ gap, now }: { gap: number; now: () => number }) {
	const recent = new Map<string, { at: number; answer: Answer }>();
	const running = new Map<string, Promise<Answer>>();
	let era = 0;
	const read = (key: string, readNow: () => Promise<Answer>): Promise<Answer> => {
		const last = recent.get(key);
		if (last && now() - last.at < gap) return Promise.resolve(last.answer);
		const pending = running.get(key);
		if (pending) return pending;
		const at = now();
		const asked = era;
		for (const [other, kept] of recent) if (at - kept.at >= gap) recent.delete(other);
		const reading = readNow()
			.then(answer => {
				if (asked === era) recent.set(key, { at, answer });
				return answer;
			})
			.finally(() => {
				if (asked === era) running.delete(key);
			});
		running.set(key, reading);
		return reading;
	};
	const forget = () => {
		era += 1;
		recent.clear();
		running.clear();
	};
	return { read, forget };
}

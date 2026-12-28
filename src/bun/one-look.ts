/**
 * `look` at a watched folder, one run at a time: a call during one asks for
 * one more after it, since that run may already be past what changed. Answers
 * once done. Nothing runs once `closed` says so.
 */
export function oneLookAtATime(look: () => Promise<void>, closed: () => boolean): () => Promise<void> {
	let running: Promise<void> | null = null;
	let again = false;
	return () => {
		if (closed()) return Promise.resolve();
		if (running) {
			again = true;
			return running;
		}
		running = (async () => {
			do {
				again = false;
				await look();
			} while (again && !closed());
		})().finally(() => {
			running = null;
		});
		return running;
	};
}

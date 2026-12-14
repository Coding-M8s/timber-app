import type { rmSync } from "node:fs";

const HELD = new Set(["EBUSY", "EPERM", "ENOTEMPTY"]);
const ATTEMPTS = 20;
const PAUSE_MS = 100;

/**
 * `remove`, where removing a folder is tried again for up to two seconds while Windows still holds a file in it, as
 * it does for a moment after a program in that folder ran. Any other error, and one that stays, is thrown as it is.
 */
export function retryingRemove(remove: typeof rmSync, pause: (milliseconds: number) => void = Bun.sleepSync): typeof rmSync {
	return (path, options) => {
		for (let attempt = 1; ; attempt += 1) {
			try {
				return remove(path, options);
			} catch (error) {
				const held = HELD.has((error as NodeJS.ErrnoException).code ?? "");
				if (!options?.recursive || !held || attempt === ATTEMPTS) throw error;
				pause(PAUSE_MS);
			}
		}
	};
}

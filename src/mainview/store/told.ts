/*
 * What the window last told the engine about one thing it cares about, such
 * as its attention or the folders to watch. The window tells the engine
 * again only when the value's key changes. A call that throws, as it does
 * while the bridge is not up yet, is forgotten, so the next update tells the
 * same value again. There is no timer: the next change of the window's state
 * is the retry.
 */

export interface Told<T> {
	/** Tell the engine `value` unless its key is the one last told. */
	update(value: T): void;
	/** Forget what was told, so the next update tells the engine whatever it is. */
	forget(): void;
}

/** One value told to the engine through `call`, compared by `key`, by default its JSON. */
export function told<T>(call: (value: T) => void, key: (value: T) => string = value => JSON.stringify(value)): Told<T> {
	let last: string | undefined;
	return {
		update(value) {
			const next = key(value);
			if (next === last) return;
			// Kept before the call, so a change the call itself sets off is not told twice.
			last = next;
			try {
				call(value);
			} catch {
				// The bridge may not be up yet. The next update tells the engine again, unless a newer value got through meanwhile.
				if (last === next) last = undefined;
			}
		},
		forget() {
			last = undefined;
		},
	};
}

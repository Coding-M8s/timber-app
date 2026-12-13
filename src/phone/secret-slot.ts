/** One thing kept on the phone. Where the browser refuses to keep it, it lasts while the page is open. */
export interface SecretSlot {
	get(): string | null;
	/** Answers whether the phone kept it. */
	set(value: string): boolean;
	clear(): void;
	/** Whether the browser lets the page read what it keeps. */
	readable(): boolean;
}

/** A slot in localStorage. A value the browser did not keep is held here, so the pairing lasts as long as the page. */
export function secretSlot(storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem"> | null, key: string): SecretSlot {
	let held: string | null = null;
	const read = (): { ok: boolean; value: string | null } => {
		try {
			const kept = storage();
			return kept === null ? { ok: false, value: null } : { ok: true, value: kept.getItem(key) };
		} catch {
			return { ok: false, value: null };
		}
	};
	return {
		get: () => held ?? read().value,
		set(value) {
			try {
				storage()?.setItem(key, value);
			} catch {
				// Held below.
			}
			const kept = read().value === value;
			held = kept ? null : value;
			return kept;
		},
		clear() {
			held = null;
			try {
				storage()?.removeItem(key);
			} catch {
				// Nothing was kept.
			}
		},
		readable: () => read().ok,
	};
}

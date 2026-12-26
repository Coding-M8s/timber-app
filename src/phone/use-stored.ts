import { useState } from "react";
import type { TextSizeStore } from "./platform";

/**
 * A value the phone keeps, read again when the kept text changes, so a change made in Settings over this screen shows
 * on it (issue 1192). It is held here too: a browser that refuses the write (a private tab) keeps it for this visit.
 */
export function useStored<T>(store: Pick<TextSizeStore, "get" | "set"> | undefined, read: (text: string | null) => T): [T, (next: T, text: string) => void] {
	const text = store?.get() ?? null;
	const [held, setHeld] = useState(() => ({ text, value: read(text) }));
	let { value } = held;
	if (held.text !== text) {
		value = read(text);
		setHeld({ text, value });
	}
	const save = (next: T, written: string) => {
		store?.set(written);
		// What the store says now, not what was written: a refused write must not read back as a change.
		setHeld({ text: store?.get() ?? null, value: next });
	};
	return [value, save];
}

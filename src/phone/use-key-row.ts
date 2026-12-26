import { useLayoutEffect, useRef } from "react";
import { type KeyRow, addKey, moveKey, readKeyRow, removeKey, stepKey, writeKeyRow } from "./key-row";
import type { TextSizeStore } from "./platform";
import { FOOT_KEYS, type FootKey } from "./terminal-keys";
import { useStored } from "./use-stored";

export interface KeyRowChanges {
	row: KeyRow;
	turn(on: boolean): void;
	move(key: FootKey, before: FootKey | null): void;
	step(key: FootKey, step: -1 | 1): void;
	add(key: FootKey): void;
	reset(): void;
	/** `shown` are the keys that are drawn: the last of them stays. */
	remove(key: FootKey, shown: readonly FootKey[]): void;
}

/**
 * This phone's key row (issue 1158), saved at each change. Settings may lie over the Terminal (issue 1192), so each
 * reads the other's change from the store. `usable` is the row that is changed, from the one saved.
 */
export function useKeyRow(store: TextSizeStore | undefined, usable: (keys: readonly FootKey[]) => readonly FootKey[] = keys => keys): KeyRowChanges {
	const [row, keepRow] = useStored(store, readKeyRow);
	const save = (next: KeyRow) => keepRow(next, writeKeyRow(next));
	const keep = (keys: readonly FootKey[]) => save({ ...row, keys });
	const keys = usable(row.keys);
	return {
		row: { ...row, keys },
		turn: on => save({ ...row, on }),
		move: (key, before) => keep(moveKey(keys, key, before)),
		step: (key, step) => keep(stepKey(keys, key, step)),
		add: key => keep(addKey(keys, key)),
		remove: (key, shown) => keep(removeKey(keys, key, shown)),
		reset: () => keep(FOOT_KEYS),
	};
}

/** Focuses what a selector finds once a change is drawn: a button that went, or whose row was drawn in another place, loses the focus. */
export function useFocusAfter(): (selector: string) => void {
	const wanted = useRef<string | null>(null);
	useLayoutEffect(() => {
		if (wanted.current === null) return;
		document.querySelector<HTMLElement>(wanted.current)?.focus({ preventScroll: true });
		wanted.current = null;
	});
	return selector => void (wanted.current = selector);
}

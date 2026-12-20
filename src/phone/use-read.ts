import { useCallback, useEffect, useRef, useState } from "react";
import { type Read, createReadQueue } from "./read-queue";

export { type Read, type ReadOutcome, createReadQueue, readFailed } from "./read-queue";

/**
 * A read of the desktop, asked for again with `load`, or with `loadQuiet` when an event said it changed, which shows
 * nothing while it runs. Reads asked while one runs collapse (see `createReadQueue`). Nothing after the screen is
 * gone. Starts as reading, so the caller calls `load` for the first read.
 */
export function useRead<T>(run: () => Promise<T>): [Read<T>, () => void, () => void] {
	const [read, setRead] = useState<Read<T>>({ result: null, problem: null, reading: true });
	const alive = useRef(true);
	const latest = useRef(run);
	latest.current = run;
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const [ask] = useState(() => createReadQueue<T>({
		run: () => latest.current(),
		alive: () => alive.current,
		ended: (outcome, reading) => {
			setRead(before => ({ ...before, ...outcome, reading }));
		},
	}));

	// `load` changes with `run`, so a screen that reads again when its read changes (another engine) does.
	const load = useCallback(() => {
		setRead(before => ({ ...before, reading: true }));
		ask(false);
	}, [ask, run]);
	const loadQuiet = useCallback(() => ask(true), [ask, run]);
	return [read, load, loadQuiet];
}

/**
 * Calls `again` when `key` changes after the first render, which the first read of the screen covers. A key that
 * changes while `again` is a function that does nothing is still noted, so the read is not made late.
 */
export function useReadAgain(key: unknown, again: () => void): void {
	const seen = useRef(key);
	useEffect(() => {
		if (Object.is(seen.current, key)) return;
		seen.current = key;
		again();
	}, [key, again]);
}

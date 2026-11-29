import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";

/** The last answer read, why the latest read failed if it did, and whether one is running. A failed read keeps the last answer. */
export interface Read<T> {
	result: T | null;
	problem: string | null;
	reading: boolean;
}

/**
 * A read of the desktop, asked for again with `load`. The bridge shares an
 * identical read that is still running, so a read asked for while another
 * runs waits for it and then asks again. Only the last read asked for is
 * shown, and nothing after the screen is gone. Starts as reading, so the
 * caller calls `load` for the first read.
 */
export function useRead<T>(run: () => Promise<T>): [Read<T>, () => void] {
	const [read, setRead] = useState<Read<T>>({ result: null, problem: null, reading: true });
	const running = useRef<Promise<unknown>>(Promise.resolve());
	const latest = useRef(0);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);

	const load = useCallback(() => {
		latest.current += 1;
		const mine = latest.current;
		setRead(before => ({ ...before, reading: true }));
		const started = running.current.then(run);
		running.current = started.catch(() => undefined);
		started.then(
			result => ({ result, problem: null, reading: false }),
			(error: unknown) => ({ problem: messageOf(error), reading: false }),
		).then(next => {
			if (!alive.current || latest.current !== mine) return;
			setRead(before => ({ ...before, ...next }));
		});
	}, [run]);

	return [read, load];
}

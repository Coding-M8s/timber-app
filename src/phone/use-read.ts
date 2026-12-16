import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";

/** The last answer read, why the latest read failed if it did, and whether one is running. A failed read keeps the last answer. */
export interface Read<T> {
	result: T | null;
	problem: string | null;
	reading: boolean;
}

/** Whether the latest read failed, or the desktop answered that it could not. */
export const readFailed = (read: Read<{ outcome: string }>): boolean => read.problem !== null || (read.result !== null && read.result.outcome !== "read");

/** What one read came to: its answer, or why there is none. */
export type ReadOutcome<T> = { result: T; problem: null } | { problem: string };

export interface ReadQueueOptions<T> {
	/** The read itself. Asked again at each start, so a run that changed since is the one used. */
	run: () => Promise<T>;
	/** A read ended: what it came to, and whether a read the person can see is still outstanding. */
	ended: (outcome: ReadOutcome<T>, reading: boolean) => void;
}

/**
 * The reads of one screen, one at a time. The bridge shares an identical read that is still running, so a read asked
 * for while another runs waits for it and then asks again, and a burst of edits would make a long queue: only the
 * newest waiting ask runs after the running one, and the ones before it are dropped. A quiet ask is one the person
 * did not make (an event told it): it sets no `reading`, so no strip shows and nothing jumps. A waiting ask that is
 * not quiet keeps `reading` on until it ends.
 */
export function createReadQueue<T>({ run, ended }: ReadQueueOptions<T>) {
	let running = false;
	/** The newest ask made while one runs, and whether it is not quiet. */
	let waiting: { loud: boolean } | null = null;

	const start = (): void => {
		running = true;
		let started: Promise<T>;
		try {
			started = run();
		} catch (error) {
			started = Promise.reject(error);
		}
		started.then(
			(result): ReadOutcome<T> => ({ result, problem: null }),
			(error: unknown): ReadOutcome<T> => ({ problem: messageOf(error) }),
		).then(outcome => {
			running = false;
			const next = waiting;
			waiting = null;
			ended(outcome, next?.loud ?? false);
			if (next !== null) start();
		});
	};

	/** Ask for a read. The caller shows `reading` at once for one that is not quiet. */
	return (quiet: boolean): void => {
		if (running) waiting = { loud: !quiet || (waiting?.loud ?? false) };
		else start();
	};
}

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
		ended: (outcome, reading) => {
			if (alive.current) setRead(before => ({ ...before, ...outcome, reading }));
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

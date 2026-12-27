import { useCallback, useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { SleepingSession } from "../shared/sleeping-sessions";
import type { TerminalSession } from "../shared/terminal";
import { stillAsleep, wakeInTurn } from "./sleeping-plan";
import { useRead } from "./use-read";

export interface UseSleepingOptions {
	engine: PhoneEngine;
	/** The repository's path, and the worktree. */
	repository: string;
	worktree: { id: string; path: string };
	sessions: readonly TerminalSession[];
	connected: boolean;
	/** A session woke: the page puts it in its list. With `open`, its terminal opens. */
	onSession: (session: TerminalSession, open: boolean) => void;
}

/**
 * The sleeping sessions of the shown worktree and their starts (issues 1164 and 1221). Read when the tab opens, on each
 * connection, and again when the desktop says that they or the saved agents changed, and when a start did not work. A
 * session heard to run leaves the list at once, without a read.
 */
export function useSleeping({ engine, repository, worktree, sessions, connected, onSession }: UseSleepingOptions) {
	const [read, load, loadQuiet] = useRead(useCallback(() => engine.listSleepingSessions({ repository, worktree: worktree.path }), [engine, repository, worktree.path]));
	useEffect(() => {
		if (!connected) return;
		const stops = [engine.onSleepingSessionsChanged(loadQuiet), engine.onAgentsChanged(loadQuiet)];
		load();
		return () => {
			for (const stop of stops) stop();
		};
	}, [engine, connected, load, loadQuiet]);
	const asleep = stillAsleep(read.result ?? [], worktree.id, sessions);
	const listed = asleep.map(({ index }) => index).join();
	/** The place of the session starting now, and whether every one is being started. */
	const [starting, setStarting] = useState<number | null>(null);
	const [waking, setWaking] = useState(false);
	/** Why each session did not start, by its place. */
	const [failures, setFailures] = useState<Record<number, string>>({});
	useEffect(() => {
		const places = new Set(listed.split(",").map(Number));
		setFailures(all => Object.fromEntries(Object.entries(all).filter(([index]) => places.has(Number(index)))));
	}, [listed]);
	const busy = useRef(false);
	/** Whether the list still shows: a start that ends after it was left must not take the screen. */
	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	/** Start these one after another, and open the terminal when `open`. */
	const startEach = async (listed: readonly SleepingSession[], open: boolean) => {
		if (busy.current) return;
		busy.current = true;
		await wakeInTurn(engine, { repository, worktree: worktree.path }, listed, {
			starting: setStarting,
			woke: session => onSession(session, open && shown.current),
			failed: (index, message) => setFailures(({ [index]: _before, ...others }) => message === null ? others : { ...others, [index]: message }),
		});
		busy.current = false;
		loadQuiet();
	};
	const wake = (session: SleepingSession) => void startEach([session], true);
	/** Start every one that can, and stay on the list. */
	const wakeAll = async () => {
		if (busy.current) return;
		setWaking(true);
		await startEach(asleep.filter(({ problem }) => problem === null), false);
		setWaking(false);
	};
	return { asleep, problem: read.problem, starting, waking, failures, wake, wakeAll: () => void wakeAll() };
}

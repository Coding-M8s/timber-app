import { useCallback, useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { SleepingSession } from "../shared/sleeping-sessions";
import type { TerminalSession } from "../shared/terminal";
import type { ActionOutcome } from "./action-plan";
import { runWake, stillAsleep } from "./sleeping-plan";
import { useBackCloses } from "./use-back-closes";
import { useRead } from "./use-read";

export interface UseSleepingOptions {
	engine: PhoneEngine;
	/** The repository's path, and the worktree. */
	repository: string;
	worktree: { id: string; path: string };
	sessions: readonly TerminalSession[];
	connected: boolean;
	/** A session woke: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
}

/**
 * The sleeping sessions of the shown worktree and the sheet that starts one (issue 1164). Read when the tab opens, on
 * each connection, and again when the desktop says that they or the saved agents changed, when a sheet opens, and when
 * a start did not work. A session heard to run leaves the list at once, without a read.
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
	const [asked, setAsked] = useState<number | null>(null);
	const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
	/** What the sheet showed when Start was pressed. It stays shown while that runs, though the session leaves the list. */
	const [running, setRunning] = useState<SleepingSession | null>(null);
	const busy = useRef(false);
	const close = () => {
		if (busy.current) return false;
		setAsked(null);
		return true;
	};
	const asking = running ?? asleep.find(({ index }) => index === asked) ?? null;
	useBackCloses(asking !== null, close);
	const start = async (shown: SleepingSession) => {
		if (busy.current) return;
		busy.current = true;
		setRunning(shown);
		setOutcome(null);
		const ended = await runWake(engine, { repository, worktree: worktree.path, index: shown.index, key: shown.key });
		busy.current = false;
		setRunning(null);
		if ("session" in ended) {
			setAsked(null);
			onSession(ended.session);
			return;
		}
		setOutcome(ended.outcome);
		loadQuiet();
	};
	const open = (index: number) => {
		setOutcome(null);
		setAsked(index);
		loadQuiet();
	};
	return { asleep, problem: read.problem, asking, running: running !== null, outcome, open, close, start };
}

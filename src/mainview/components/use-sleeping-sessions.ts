import { useEffect, useState } from "react";
import type { SleepingSession } from "../../shared/sleeping-sessions";
import type { AppStore } from "../store/store";

/**
 * What the shown worktree's sleeping chips would start (issue 1221), by their index: the command line each runs and why
 * one cannot, as the main process works them out for a phone too. One read for the worktree, again when `changed` is
 * another word, and none while nothing sleeps (""). A chip starts without waiting for it.
 */
export function useSleepingSessions(store: Pick<AppStore, "listSleepingSessions">, repository: string, worktree: string, changed: string): ReadonlyMap<number, SleepingSession> {
	const [read, setRead] = useState<{ worktree: string; sessions: ReadonlyMap<number, SleepingSession> }>({ worktree, sessions: new Map() });
	useEffect(() => {
		if (changed === "") return;
		let live = true;
		store.listSleepingSessions({ repository, worktree }).then(list => {
			if (live) setRead({ worktree, sessions: new Map(list.map(session => [session.index, session])) });
		}, () => {
			// Then the pane says what starts without the command, and Start says why it does not.
		});
		return () => {
			live = false;
		};
	}, [store, repository, worktree, changed]);
	return read.worktree === worktree ? read.sessions : NONE;
}

const NONE: ReadonlyMap<number, SleepingSession> = new Map();

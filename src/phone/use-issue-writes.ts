import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { IssueWrites, IssueWritesState } from "./issue-writes";

/** Making and changing a repository's issues (issue 1166), with what is typed for them and how it went. */
export interface Writing {
	writes: IssueWrites;
	state: IssueWritesState;
}

const nothing = () => () => undefined;

/** The writes with their state now, or null while the desktop does not allow them. Each new connection asks how what waits went. */
export function useIssueWrites(writes: IssueWrites | null, engine: object | null, connected: boolean): Writing | null {
	const now = () => writes?.getState() ?? null;
	const state = useSyncExternalStore(writes?.subscribe ?? nothing, now, now);
	useEffect(() => {
		if (connected && engine !== null) writes?.resume();
	}, [writes, engine, connected]);
	return useMemo(() => writes === null || state === null ? null : { writes, state }, [writes, state]);
}

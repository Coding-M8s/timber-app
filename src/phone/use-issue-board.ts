import { useEffect, useMemo, useSyncExternalStore } from "react";
import { boardView, labelRead } from "../mainview/store/issue-board";
import type { PhoneIssueBoard } from "./issue-board";

/**
 * The board of one repository as it is now, read when its screen opens and
 * again for each new connection (`engine` is another one then). Nothing is
 * read while the phone is not connected; what was read stays.
 */
export function useIssueBoard(issues: PhoneIssueBoard, engine: object | null, connected: boolean) {
	const state = useSyncExternalStore(issues.subscribe, issues.getState, issues.getState);
	useEffect(() => {
		if (connected && engine !== null) void issues.refresh();
	}, [issues, engine, connected]);
	return useMemo(() => {
		const view = boardView(state.board, state.list);
		return { ...state, view, label: labelRead(state.board, view, state.quick) };
	}, [state]);
}

export type ShownBoard = ReturnType<typeof useIssueBoard>;

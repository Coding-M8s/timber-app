import { useEffect } from "react";
import { groupLabel } from "../../shared/repository-groups";
import type { AppState } from "../store/state";
import { useAppState, useStore } from "../store/react";

/** A repository's or a group's header, as its icon and color dialogs name it. */
export type HeaderOf = { kind: "repository"; path: string } | { kind: "group"; id: string };

/** The header's name as the sidebar shows it, or null once its repository or group has left the list. */
export function headerName(state: Pick<AppState, "repositories" | "repositoryGroups">, target: HeaderOf): string | null {
	if (target.kind === "repository") return state.repositories.find(candidate => candidate.path === target.path)?.name ?? null;
	return state.repositoryGroups.groups.some(candidate => candidate.id === target.id) ? groupLabel(state.repositoryGroups.groups, target.id) : null;
}

/**
 * The name of the header a dialog is for, closing the dialog once its
 * repository or group has left the list. Null then, and the dialog draws
 * nothing.
 */
export function useHeaderName(target: HeaderOf): string | null {
	const store = useStore();
	const state = useAppState();
	const name = headerName(state, target);
	const gone = name === null;
	useEffect(() => {
		if (gone && state.loaded) store.closeDialog();
	}, [gone, state.loaded, store]);
	return name;
}

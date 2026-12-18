import { useEffect } from "react";
import { arenaSight } from "../../shared/arenas";
import { groupLabel } from "../../shared/repository-groups";
import type { HeaderTarget } from "../../shared/worktree-tags";
import { arenaTitle } from "../arena-format";
import type { AppState } from "../store/state";
import { useAppState, useStore } from "../store/react";

/**
 * The header's name as the sidebar shows it, or null once its repository,
 * group, or arena has left the list. An arena is named by its title while
 * the latest listing of its repository shows it.
 */
export function headerName(state: Pick<AppState, "repositories" | "repositoryGroups" | "arenas">, target: HeaderTarget): string | null {
	if (target.kind === "arena") {
		const listed = state.repositories.some(candidate => candidate.path === target.repository);
		const shows = listed && Object.hasOwn(state.arenas, target.repository) && arenaSight(state.arenas[target.repository])?.shown.has(target.name) === true;
		return shows ? arenaTitle(target.name) : null;
	}
	if (target.kind === "repository") return state.repositories.find(candidate => candidate.path === target.path)?.name ?? null;
	return state.repositoryGroups.groups.some(candidate => candidate.id === target.id) ? groupLabel(state.repositoryGroups.groups, target.id) : null;
}

/**
 * The name of the header a dialog is for, closing the dialog once its
 * repository, group, or arena has left the list. Null then, and the dialog draws
 * nothing.
 */
export function useHeaderName(target: HeaderTarget): string | null {
	const store = useStore();
	const state = useAppState();
	const name = headerName(state, target);
	const gone = name === null;
	useEffect(() => {
		if (gone && state.loaded) store.closeDialog();
	}, [gone, state.loaded, store]);
	return name;
}

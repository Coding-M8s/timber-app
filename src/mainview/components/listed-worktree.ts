import { useEffect, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { AppState } from "../store/state";
import type { AppStore } from "../store/store";

/**
 * The worktree a dialog about one worktree is for, as the list has it now,
 * with the registered path it was opened for, kept for when the worktree
 * leaves the list so the footer still names it. A dialog for a worktree that
 * was never in the list closes itself: it has nothing to show, and `never`
 * says so for the render.
 */
export function useListedWorktree(store: Pick<AppStore, "closeDialog">, state: Pick<AppState, "repositories">, request: { repository: string; worktree: string }): { repository: Repository | undefined; worktree: Worktree | null; path: string; never: boolean } {
	const repository = state.repositories.find(candidate => candidate.path === request.repository);
	const worktree = repository?.worktrees.find(candidate => candidate.id === request.worktree) ?? null;
	const [path] = useState(() => worktree?.path ?? "");
	const never = !worktree && path === "";
	useEffect(() => {
		if (never) store.closeDialog();
	}, [never, store]);
	return { repository, worktree, path, never };
}

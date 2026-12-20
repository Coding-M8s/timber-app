import type { Repository } from "../shared/model";
import { type AppState, selectedWorktree } from "./store/state";

/**
 * Where Sign in runs an agent's own login (issue 348), and its words. Pure:
 * the store starts the session (`AppStore.signInAgent`), and the main
 * process says what runs. The app has no session outside a worktree, so the
 * login runs in one; it does not depend on the folder.
 */

/** A worktree a login session can start in: the repository's primary checkout path, the worktree's path, and how it is named. */
export interface SignInPlace {
	repository: string;
	worktree: string;
	where: string;
}

/** Why Settings offers no Sign in: there is no worktree to start the session in. */
export const NO_SIGN_IN_PLACE = "Add a repository to sign in from here: the login runs in a session in one of its worktrees.";

/** A repository's primary checkout, where the New worktree dialog's Sign in runs, or null when it is not listed. */
export function primaryPlace(repository: Pick<Repository, "path" | "name" | "worktrees">): SignInPlace | null {
	const primary = repository.worktrees.find(worktree => worktree.primary);
	return primary === undefined ? null : { repository: repository.path, worktree: primary.path, where: `${repository.name}'s primary checkout, ${primary.path}` };
}

/** Where Settings' Sign in runs: the selected worktree, else the first listed repository's primary checkout, or null for none. */
export function settingsSignInPlace(state: Pick<AppState, "selection" | "repositories">): SignInPlace | null {
	const selected = selectedWorktree(state);
	if (selected !== null) return { repository: selected.repository.path, worktree: selected.worktree.path, where: selected.worktree.path };
	for (const repository of state.repositories) {
		const place = primaryPlace(repository);
		if (place !== null) return place;
	}
	return null;
}

/** What the Sign in dialog says before it runs an agent's login. */
export function signInDialogWords(agent: string, place: SignInPlace): { title: string; lead: string; note: string } {
	return {
		title: `Sign in to ${agent}`,
		lead: `Runs ${agent}'s own login in a new session in ${place.where}. Answer its questions there, and finish in the browser if it opens one.`,
		note: `Your sign-in stays with ${agent}. The app keeps no token, key, or anything the login prints, and asks again whether ${agent} is signed in once the session ends.`,
	};
}

import type { AddHostRepositoryResult } from "../shared/host-folders";
import type { RemoveRepositoryResult, Repository } from "../shared/model";
import { PERMISSION_REFUSED, type PhonePermissions } from "../shared/phone/settings";
import type { TerminalSession } from "../shared/terminal";

/**
 * The words and path rules of adding and removing a repository from the phone (issue 914), kept apart from the
 * screens so they are tested without a browser.
 */

/** A path without the slashes at its end, so "/work/" and "/work" are one folder. A path that is only slashes stays "/". */
function trimmed(path: string): string {
	const without = path.replace(/\/+$/, "");
	return without === "" && path !== "" ? "/" : without;
}

/** The path of the folder `name` inside the folder at `parent`: the parent, a "/", and the name. */
export function childPath(parent: string, name: string): string {
	const base = trimmed(parent);
	return base === "/" ? `/${name}` : `${base}/${name}`;
}

/** Whether two paths are the same folder, by their words. */
export function samePath(one: string, other: string): boolean {
	return trimmed(one) === trimmed(other);
}

/** Whether a repository with this path is in the list. A list not read yet has none. */
export function isListed(repositories: readonly Pick<Repository, "path">[] | null, path: string): boolean {
	return (repositories ?? []).some(repository => samePath(repository.path, path));
}

/** The list with `repository` at its end unless it is there. A list not read yet stays unread: the read that comes brings it. */
export function withListed(repositories: Repository[] | null, repository: Repository): Repository[] | null {
	if (repositories === null || isListed(repositories, repository.path)) return repositories;
	return [...repositories, repository];
}

/** The words for the list being on the desktop's override, which cannot be changed from a phone. */
export const OVERRIDDEN_WORDS = "The list comes from TIMBER_APP_REPOS on the desktop, so it cannot be changed here.";

/**
 * What an add that did not add says, in plain words, or null when it added (the page goes on to Workspace then).
 * `folder` is the name the person pressed, for the words about a folder that is not a repository.
 */
export function addProblem(result: AddHostRepositoryResult, folder: string): string | null {
	switch (result.outcome) {
		case "added": return null;
		case "already-listed": return `${folder} is already in your list.`;
		case "not-a-repository": return `${folder} is not the main folder of a Git repository. A linked worktree, or a folder inside a repository, cannot be added here.`;
		case "cancelled": return "Nothing was added.";
		case "overridden": return OVERRIDDEN_WORDS;
		default: return result.message;
	}
}

/** What a remove that did not remove says, or null when it removed. */
export function removeProblem(result: RemoveRepositoryResult): string | null {
	if (result.outcome === "removed") return null;
	return result.outcome === "overridden" ? OVERRIDDEN_WORDS : result.message;
}

/** Why a repository's sheet cannot remove it now, or null. Permissions not known yet do not turn it off: the desktop refuses what is not allowed. */
export function removeOff(permissions: PhonePermissions | null, connected: boolean): string | null {
	if (!connected) return "Not connected to Timber, so nothing can be removed.";
	return permissions?.repositories === false ? PERMISSION_REFUSED.repositories : null;
}

/** The confirm sheet's title. */
export const removeTitle = (name: string): string => `Remove ${name}?`;

/** The confirm sheet's note: what removing does and does not do. */
export const REMOVE_NOTE = "Only Timber's list changes. No file is deleted.";

/** How many sessions run in the repository at this path. */
export function runningCount(sessions: readonly Pick<TerminalSession, "repository" | "state">[], path: string): number {
	return sessions.filter(session => session.repository === path && session.state.kind === "running").length;
}

/** The warning for `count` running sessions, or null when none run. */
export function removeWarning(count: number): string | null {
	if (count <= 0) return null;
	return count === 1
		? "1 session runs here. Removing the repository ends it."
		: `${count} sessions run here. Removing the repository ends them.`;
}

/** The line under a listing that was cut: how many folders are not shown. */
export function moreWords(more: number): string {
	return more === 1 ? "1 more folder is not shown." : `${more} more folders are not shown.`;
}

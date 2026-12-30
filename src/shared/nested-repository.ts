/**
 * A nested repository in the Changes list (issue 1586): a folder inside a
 * worktree that is a Git checkout of its own, such as a clone or another
 * worktree. Git does not look inside one, so `git status` lists the whole
 * folder as one untracked entry whose path ends in `/`, such as `vendor/lib/`.
 * Every other untracked entry is a file, since the status is read with
 * `--untracked-files=all`. `git add` would record the folder as a gitlink,
 * not its files, so it is never staged, discarded, or shown as a diff from
 * the list. Pure, so the window, the phone, and both engines decide alike.
 */

import { type FileChangeTarget, relativePathProblem } from "./file-changes";

/** Whether a listed change is a nested repository: an untracked entry Git lists with a trailing `/`. */
export const isNestedRepository = (file: Pick<FileChangeTarget, "area" | "path">) => file.area === "untracked" && file.path.endsWith("/");

/**
 * Why a requested change's path cannot name a listed entry, or null when it
 * can. As `relativePathProblem`, except that a nested repository keeps the
 * one `/` Git ends its path with, and the rest is checked as strictly.
 */
export function requestedPathProblem(file: Pick<FileChangeTarget, "area" | "path">): string | null {
	if (!isNestedRepository(file)) return relativePathProblem(file.path);
	return relativePathProblem(file.path.slice(0, -1)) === null ? null : `${file.path} is not a path inside the worktree.`;
}

/** The folder a nested repository's entry names, without the `/` Git ends it with. */
export const nestedRepositoryFolder = (path: string) => (path.endsWith("/") ? path.slice(0, -1) : path);

/** What the list calls a nested repository, in place of "Untracked". */
export const NESTED_REPOSITORY_LABEL = "Nested repository";

/** What a nested repository is, in one sentence that begins with its folder. */
const whatItIs = (path: string) => `${nestedRepositoryFolder(path)} is a Git checkout of its own inside this worktree, such as a clone or another worktree.`;

/** Why a nested repository has no Stage: the row's tooltip, and the refusal of a request to stage it. */
export function nestedRepositoryNotStaged(path: string): string {
	return `${whatItIs(path)} Staging it would add it as a gitlink, not its files, so it is not staged from here.`;
}

/** Why a nested repository is not discarded. */
export function nestedRepositoryNotDiscarded(path: string): string {
	return `${whatItIs(path)} Its folder is never deleted from here.`;
}

/** What shows in place of a nested repository's diff, and the answer to a request for one. */
export function nestedRepositoryNoDiff(path: string): { title: string; text: string } {
	return { title: NESTED_REPOSITORY_LABEL, text: `${whatItIs(path)} It has no diff here: open it on its own to see its changes.` };
}

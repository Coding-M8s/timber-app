/**
 * Listing every file of a worktree at once, for quick open. Pure: the main
 * process asks Git (see src/bun/worktree-file-list.ts), and the mock engine
 * and the tests use these too.
 */

import { relativePathProblem } from "./file-changes";

/** Ask for the files of a worktree in a repository from the app's list. */
export interface WorktreeFilesRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** Whether files Git ignores are listed too, after the others. */
	ignored: boolean;
}

/** One file of a worktree. */
export interface ListedFile {
	/** Relative to the worktree, with `/` between folders. */
	path: string;
	/** Whether Git ignores it. */
	ignored: boolean;
}

/** At most this many files are listed: the ones Git does not ignore first. */
export const MAX_QUICK_OPEN_FILES = 50_000;

export type WorktreeFilesResult =
	/** `complete` is false when some files are not listed: past `MAX_QUICK_OPEN_FILES`, or ignored ones Git could not list in time. */
	| { outcome: "listed"; files: ListedFile[]; complete: boolean }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/**
 * The paths in `git ls-files -z` output: split on NUL, a last piece with no
 * NUL after it (output cut short) left out, and anything that is not a
 * plain relative path dropped, such as a nested repository's folder, which
 * Git ends with `/`.
 */
export function pathsOfListing(output: string): string[] {
	const pieces = output.split("\0");
	pieces.pop();
	return pieces.filter(path => !path.endsWith("/") && relativePathProblem(path) === null);
}

/**
 * The tracked paths in `git ls-files -z --stage` output, without
 * submodules (mode 160000), which are folders here, and each once, as a
 * file with a conflict is listed once for each of its stages.
 */
export function trackedOfStage(output: string): string[] {
	const lines = output.split("\0");
	lines.pop();
	const paths: string[] = [];
	for (const line of lines) {
		const tab = line.indexOf("\t");
		if (tab < 0 || line.startsWith("160000 ")) continue;
		paths.push(line.slice(tab + 1));
	}
	return [...new Set(paths)].filter(path => relativePathProblem(path) === null);
}

/**
 * The files to answer with: the ones Git does not ignore, then the ignored
 * ones, each sorted and listed once, at most `MAX_QUICK_OPEN_FILES`. `cut` says
 * something was left out before, such as ignored files Git did not finish
 * listing.
 */
export function listedFiles(kept: readonly string[], ignored: readonly string[], cut: boolean): { files: ListedFile[]; complete: boolean } {
	const order = (one: string, other: string) => one < other ? -1 : one > other ? 1 : 0;
	const seen = new Set<string>();
	const files: ListedFile[] = [];
	const add = (paths: readonly string[], isIgnored: boolean) => {
		for (const path of [...paths].sort(order)) {
			if (seen.has(path)) continue;
			seen.add(path);
			files.push({ path, ignored: isIgnored });
		}
	};
	add(kept, false);
	add(ignored, true);
	return { files: files.slice(0, MAX_QUICK_OPEN_FILES), complete: !cut && files.length <= MAX_QUICK_OPEN_FILES };
}

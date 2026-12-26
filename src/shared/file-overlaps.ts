/**
 * The files two workers both change (issue 1234): a likely merge conflict,
 * told on their cards of the Orchestration board before either has a pull
 * request. Pure: the main process reads Git (../bun/file-overlaps.ts), the
 * mock engine its pretend files, and the window draws what they answer.
 */

import type { FileChange } from "./file-changes";

/** A pair of workers lists at most this many of the files they share; the rest are only counted. */
export const MAX_OVERLAP_FILES = 50;

/** Ask which files the worktrees of a repository from the app's list both change. */
export interface FileOverlapsRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktrees to compare, by registered path. One that Timber does not list, or whose folder is gone, is left out. */
	worktrees: string[];
}

/** Two worktrees that change the same files. */
export interface FileOverlap {
	worktrees: [string, string];
	/** The files both change, in order, at most `MAX_OVERLAP_FILES`. */
	files: string[];
	/** How many files both change. */
	total: number;
}

export type FileOverlapsResult =
	/** `unread` names the worktrees Git could not say about, which are in no overlap of this answer. */
	| { ok: true; overlaps: FileOverlap[]; unread: string[] }
	| { ok: false; message: string };

/** What one worktree changes, as paths relative to it. */
export interface WorktreeChangedPaths {
	worktree: string;
	paths: readonly string[];
}

/** The paths these changes touch: a rename changes where it came from too, a copy does not. */
export function changedPaths(changes: readonly Pick<FileChange, "kind" | "path" | "previousPath">[]): string[] {
	const paths = changes.flatMap(({ kind, path, previousPath }) => kind === "renamed" && previousPath !== null ? [path, previousPath] : [path]);
	return [...new Set(paths)];
}

/** Every pair of worktrees that change a file in common, in the order given. */
export function fileOverlaps(changed: readonly WorktreeChangedPaths[]): FileOverlap[] {
	const sets = changed.map(({ worktree, paths }) => ({ worktree, paths: new Set(paths) }));
	return sets.flatMap((one, index) => {
		const sorted = [...one.paths].sort();
		return sets.slice(index + 1).flatMap((other): FileOverlap[] => {
			const shared = sorted.filter(path => other.paths.has(path));
			return shared.length === 0 ? [] : [{ worktrees: [one.worktree, other.worktree], files: shared.slice(0, MAX_OVERLAP_FILES), total: shared.length }];
		});
	});
}

/** What to hold after an answer: its overlaps, and those held for a worktree it could not read, so one slow read clears no warning. */
export function keptOverlaps(held: readonly FileOverlap[], answer: { overlaps: readonly FileOverlap[]; unread: readonly string[] }): FileOverlap[] {
	return [...answer.overlaps, ...held.filter(overlap => overlap.worktrees.some(worktree => answer.unread.includes(worktree)))];
}

/** What one worker shares with another. */
export interface SharedWith {
	/** The other worktree's path. */
	worktree: string;
	files: string[];
	total: number;
}

/**
 * What `worktree` shares with each other worktree, in the order of
 * `compared`, the ones that are compared now. Nothing when `worktree` is not
 * one of them, as once it is merged.
 */
export function overlapsOf(worktree: string, overlaps: readonly FileOverlap[], compared: readonly string[]): SharedWith[] {
	if (!compared.includes(worktree)) return [];
	return compared.flatMap(other => {
		const found = other === worktree ? undefined : overlaps.find(({ worktrees }) => worktrees.includes(worktree) && worktrees.includes(other));
		return found === undefined ? [] : [{ worktree: other, files: found.files, total: found.total }];
	});
}

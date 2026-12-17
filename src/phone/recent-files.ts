import type { ListedFile } from "../shared/worktree-file-list";
import { type QuickOpenRow, findFiles } from "../mainview/find-files";

/**
 * The files opened lately in the phone's Files tab (issue 915), per worktree: kept on this phone only, newest
 * first, each once. Which worktrees are remembered is bounded too, the one used least lately dropped first, so
 * what is kept stays small. Pure, so it is tested without a page.
 */

/** The most files remembered for one worktree. */
export const MAX_RECENT_FILES = 20;

/** The most worktrees remembered. */
export const MAX_RECENT_WORKTREES = 20;

/**
 * The files remembered, by the worktree's path. The worktrees are in order of use, the one used least lately
 * first. A Map, so a path such as "__proto__" is only a key.
 */
export type RecentFiles = ReadonlyMap<string, readonly string[]>;

const NONE: RecentFiles = new Map();

/** The remembered files a saved value holds. A missing, unreadable, or wrongly shaped value is none; a path repeated in a worktree counts once. */
export function readRecentFiles(text: string | null): RecentFiles {
	if (text === null) return NONE;
	try {
		const value: unknown = JSON.parse(text);
		if (!Array.isArray(value)) return NONE;
		const read = new Map<string, readonly string[]>();
		for (const entry of value) {
			if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || !Array.isArray(entry[1]) || !entry[1].every(path => typeof path === "string")) return NONE;
			read.delete(entry[0]);
			const paths = [...new Set<string>(entry[1])].slice(0, MAX_RECENT_FILES);
			if (paths.length > 0) read.set(entry[0], paths);
		}
		return new Map([...read].slice(-MAX_RECENT_WORKTREES));
	} catch {
		return NONE;
	}
}

/** What is saved for these files: a list of [worktree, paths] pairs, the worktree used least lately first. */
export const serializeRecentFiles = (recents: RecentFiles): string => JSON.stringify([...recents]);

/**
 * The files remembered after this one is opened in a worktree: first among its worktree's files, once, at most
 * `MAX_RECENT_FILES` of them, and its worktree the one used last, at most `MAX_RECENT_WORKTREES` kept.
 */
export function withRecentFile(recents: RecentFiles, worktree: string, path: string): RecentFiles {
	const next = new Map(recents);
	const before = next.get(worktree) ?? [];
	next.delete(worktree);
	next.set(worktree, [path, ...before.filter(each => each !== path)].slice(0, MAX_RECENT_FILES));
	return new Map([...next].slice(-MAX_RECENT_WORKTREES));
}

/** The one list for a worktree with no recent files, so a memo that depends on the list does not run again at every render. */
const NO_PATHS: readonly string[] = Object.freeze([]);

/** The files opened lately in a worktree, newest first. */
export function recentIn(recents: RecentFiles, worktree: string): readonly string[] {
	return recents.get(worktree) ?? NO_PATHS;
}

/**
 * The rows for typed text, at most `limit`: the recent files that match, in the order they were opened, then the
 * other matches as `findFiles` orders them, no path twice. A recent file that is not among `files` is left out, as
 * is one that was deleted. With nothing typed, every recent file that is listed comes first.
 */
export function recentFirst(files: readonly ListedFile[], recent: readonly string[], text: string, limit: number): QuickOpenRow[] {
	// Only the recent files that are listed are ranked for the recency part, and `limit` plus their count of the rest, so a row is never built for every file.
	const wanted = new Set(recent);
	const listedRecent = files.filter(file => wanted.has(file.path));
	const ranked = new Map(findFiles(listedRecent, text, listedRecent.length).map(row => [row.path, row] as const));
	const rows: QuickOpenRow[] = [];
	const seen = new Set<string>();
	for (const path of recent) {
		const row = ranked.get(path);
		if (row === undefined || seen.has(path)) continue;
		seen.add(path);
		rows.push(row);
	}
	for (const row of findFiles(files, text, limit + rows.length)) {
		if (rows.length >= limit) break;
		if (!seen.has(row.path)) rows.push(row);
	}
	return rows.slice(0, limit);
}

/** What the worktree screen is given: the files remembered and a way to remember another. */
export interface RecentFilesView {
	files: RecentFiles;
	record: (worktree: string, path: string) => void;
}

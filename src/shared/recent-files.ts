/**
 * The files opened lately, per worktree, newest first, each once: the phone's Files tab keeps them on the phone
 * (issue 915), and the window in its layout (issue 1417). Which worktrees are remembered is bounded too, the one
 * used least lately dropped first, so what is kept stays small. Pure, so it is tested without a page.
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

/** The same as saved: [worktree, paths] pairs, the worktree used least lately first. */
export type RecentFileEntries = [worktree: string, paths: readonly string[]][];

const NONE: RecentFiles = new Map();

/** The remembered files a saved text holds. A missing, unreadable, or wrongly shaped one is none. */
export function readRecentFiles(text: string | null): RecentFiles {
	if (text === null) return NONE;
	try {
		return recentFilesFrom(JSON.parse(text));
	} catch {
		return NONE;
	}
}

/** The remembered files a saved value holds. A missing or wrongly shaped value is none; a path repeated in a worktree counts once. */
export function recentFilesFrom(value: unknown): RecentFiles {
	if (!Array.isArray(value)) return NONE;
	const read = new Map<string, readonly string[]>();
	for (const entry of value) {
		if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || !Array.isArray(entry[1]) || !entry[1].every(path => typeof path === "string")) return NONE;
		read.delete(entry[0]);
		const paths = [...new Set<string>(entry[1])].slice(0, MAX_RECENT_FILES);
		if (paths.length > 0) read.set(entry[0], paths);
	}
	return new Map([...read].slice(-MAX_RECENT_WORKTREES));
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

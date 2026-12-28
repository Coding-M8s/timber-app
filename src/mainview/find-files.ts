import type { ListedFile } from "../shared/worktree-file-list";
import { fuzzy } from "./fuzzy";

/**
 * Finding files by a few typed letters, for quick open and for the phone's
 * file search. Pure and free of the window's store, so the phone page can
 * load it without the rest of the interface.
 */

/** At most this many files show, as in the command palette. */
export const QUICK_OPEN_LIMIT = 50;

/** A file the query found, with where its letters fell. */
export interface QuickOpenRow {
	path: string;
	/** The file's own name, the last part of its path. */
	name: string;
	/** The folder it is in, relative to the worktree, or "" at the top. */
	folder: string;
	ignored: boolean;
	/** Indexes into `name`, for highlighting. */
	namePositions: readonly number[];
	/** Indexes into `folder`, for highlighting. */
	folderPositions: readonly number[];
}

/** A file's name and folder from its path. */
function partsOf(path: string): { name: string; folder: string } {
	const slash = path.lastIndexOf("/");
	return slash < 0 ? { name: path, folder: "" } : { name: path.slice(slash + 1), folder: path.slice(0, slash) };
}

/** Positions into the whole path, split into the folder's and the name's. */
function split(positions: readonly number[], folder: string): { namePositions: number[]; folderPositions: number[] } {
	const start = folder === "" ? 0 : folder.length + 1;
	return {
		folderPositions: positions.filter(index => index < folder.length),
		namePositions: positions.filter(index => index >= start).map(index => index - start),
	};
}

interface Hit {
	/** 0 the file's name has the letters, 1 only its whole path has them. Lower is better. */
	tier: number;
	score: number;
	positions: number[];
}

/** How well a path matches the letters: in its name first, then anywhere in it. A query with `/` in it is about the folders too, so it is matched against the whole path. */
function hit(path: string, name: string, letters: string): Hit | null {
	if (!letters.includes("/")) {
		const inName = fuzzy(name, letters);
		if (inName) return { tier: 0, score: inName.score, positions: inName.positions.map(index => index + path.length - name.length) };
	}
	const inPath = fuzzy(path, letters);
	return inPath ? { tier: 1, score: inPath.score, positions: inPath.positions } : null;
}

/**
 * The files a search finds, best first, at most `limit`. With nothing
 * typed, the files in the listing's order: the ones Git does not ignore
 * first, by path. With something typed (spaces left out, case ignored):
 * files whose name has its letters in order, then those whose path has
 * them; within each, files Git does not ignore first, then the better match
 * (`fuzzy`), then the shorter path, then the listing's order.
 */
export function findFiles(files: readonly ListedFile[], search: string, limit = QUICK_OPEN_LIMIT): QuickOpenRow[] {
	const letters = search.toLowerCase().replace(/\s+/g, "");
	const rowOf = (file: ListedFile, positions: readonly number[]): QuickOpenRow => {
		const { name, folder } = partsOf(file.path);
		return { path: file.path, name, folder, ignored: file.ignored, ...split(positions, folder) };
	};
	if (letters === "") return files.slice(0, limit).map(file => rowOf(file, []));
	const found: { file: ListedFile; hit: Hit; order: number }[] = [];
	files.forEach((file, order) => {
		const matched = hit(file.path, partsOf(file.path).name, letters);
		if (matched) found.push({ file, hit: matched, order });
	});
	found.sort((a, b) =>
		a.hit.tier - b.hit.tier
		|| Number(a.file.ignored) - Number(b.file.ignored)
		|| b.hit.score - a.hit.score
		|| a.file.path.length - b.file.path.length
		|| a.order - b.order);
	return found.slice(0, limit).map(item => rowOf(item.file, item.hit.positions));
}

/** The heading over the recent files while nothing is typed. */
export const RECENT_HEADING = "Recently opened";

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

import { lstat, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { messageOf } from "../shared/error-message";
import { relativePathProblem } from "../shared/file-changes";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { MAX_SHOWN_FOLDERS, type ShownFile, type ShownFileNews, type ShownFileWatch, shownFileKey } from "../shared/shown-files";
import { isCompletePath } from "../shared/worktree-files";
import { hearsEveryChange } from "./local-file-system";
import { type DirectoryWatch, type WatchDirectory, watchWithNode } from "./repository-watcher";
import { EDIT_MOST_MILLISECONDS, EDIT_QUIET_MILLISECONDS } from "./worktree-edits";

export interface ShownFilesDependencies {
	/** Told what is new about a shown file. */
	onNews: (news: ShownFileNews) => void;
	watchDirectory?: WatchDirectory;
	/** Whether a watch of a folder hears every local change. Tests may pass another (see ./local-file-system.ts). */
	hearsEveryChange?: (path: string) => Promise<boolean>;
	schedule?: Schedule;
	/** A change is told once nothing more happened to the file for this long, or at most `mostMilliseconds` after the first. */
	quietMilliseconds?: number;
	mostMilliseconds?: number;
	maxFolders?: number;
	warn?: (message: string) => void;
}

/** The folders of the files the window's file tabs show, watched (issue 923). */
export interface ShownFiles {
	/** Watch the folders of these files, and stop watching any other. An empty list stops every watch. A newer call wins over an older one still starting. */
	watch(request: ShownFileWatch): Promise<void>;
	/** Stop every watch and every pending report. */
	close(): void;
}

/** Where a shown file is: the real folder to watch, its name there, and whether nothing in its path is a link and it has one name only. */
interface Place {
	folder: string;
	name: string;
	plain: boolean;
}

/** A shown file in a watched folder. */
interface Watched {
	file: ShownFile;
	name: string;
	plain: boolean;
	cancelQuiet: (() => void) | null;
	cancelMost: (() => void) | null;
}

interface Folder {
	path: string;
	/** The folder's inode when its watch started: another one there means it was made again, and the watch hears nothing more. */
	inode: bigint | null;
	/** Null when it could not be watched, or its watch broke or lost its folder. */
	watch: DirectoryWatch | null;
	/** Its file system reports every local change. */
	hears: boolean;
	files: Map<string, Watched>;
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

/**
 * Where a shown file is, with the path rules of `readFileStamp`: relative and
 * never stepping out for a file of a worktree, complete for a file outside.
 * Null when the path breaks them, or its folder is not there: it is not
 * watched. It is plain when the real path of its folder is the path as
 * written, under the worktree's real path, and the file is not a link and
 * has no other name: a change through a link or another name would happen in
 * another folder, which nobody watches.
 */
async function placeOf(file: ShownFile): Promise<Place | null> {
	const written = await writtenPath(file);
	if (written === null) return null;
	const folder = dirname(written);
	let real: string;
	try {
		real = await realpath(folder);
	} catch {
		return null;
	}
	return { folder: real, name: basename(written), plain: real === folder && await oneName(written) };
}

/** The complete path of a shown file as written, a worktree's under its real path; null when it breaks the rules. */
async function writtenPath(file: ShownFile): Promise<string | null> {
	const asked = file as Partial<{ repository: string; worktree: unknown; path: string }> | null;
	if (typeof asked?.path !== "string" || asked.path.includes("\0")) return null;
	if (!("worktree" in asked)) return isCompletePath(asked.path) && isAbsolute(asked.path) ? resolve(asked.path) : null;
	return typeof asked.worktree === "string" ? inWorktree(asked.worktree, asked.path) : null;
}

/** The complete path of a file of a worktree, under the worktree's real path; null when the path steps out, or the worktree is not there. */
async function inWorktree(worktree: string, path: string): Promise<string | null> {
	if (!isAbsolute(worktree) || relativePathProblem(path) !== null) return null;
	try {
		return join(await realpath(worktree), ...path.split("/"));
	} catch {
		return null;
	}
}

/** Whether the file is not a link and has no other name. A file not there yet is heard when it comes; anything else is not known. */
async function oneName(path: string): Promise<boolean> {
	try {
		const found = await lstat(path);
		return !found.isSymbolicLink() && found.nlink <= 1;
	} catch (error) {
		return codeOf(error) === "ENOENT";
	}
}

type Placed = { file: ShownFile; key: string; place: Place };

/** The shown files by the folder to watch, at most `maxFolders` of them, and the files of no folder. */
function byFolders(placed: readonly { file: ShownFile; key: string; place: Place | null }[], maxFolders: number): { byFolder: Map<string, Placed[]>; unplaced: ShownFile[] } {
	const byFolder = new Map<string, Placed[]>();
	const unplaced: ShownFile[] = [];
	for (const { file, key, place } of placed) {
		const folder = place?.folder;
		if (folder === undefined || (!byFolder.has(folder) && byFolder.size >= maxFolders)) unplaced.push(file);
		else byFolder.set(folder, [...byFolder.get(folder) ?? [], { file, key, place: place! }]);
	}
	return { byFolder, unplaced };
}

async function inodeOf(folder: string): Promise<bigint | null> {
	try {
		return (await stat(folder, { bigint: true })).ino;
	} catch {
		return null;
	}
}

/**
 * Watches the folder of each file a file tab shows, so the window hears a
 * change to it at once, also for an ignored file and a file outside every
 * worktree, which the watch of the selected worktree does not hear.
 *
 * - A folder, not the file: an editor that saves by renaming replaces the
 *   file, and a watch of the file itself would stop. Each folder alone,
 *   never what is below it, and one watch for every shown file in it.
 * - An event that names a shown file, or no name, tells the window it
 *   changed once its events settle. The window reads its stamp and decides.
 * - A file is covered while its folder's watch runs on a file system that
 *   reports every local change, and it is plain (see `placeOf`). Each ask is
 *   answered with covered or uncovered for each of its files, with the ask's
 *   number. A watch that breaks, or whose folder goes or is made again,
 *   makes its files uncovered and changed; the window's next check after a
 *   change asks again, which watches the folder again if it is back.
 * - Nothing here reads a file, runs Git or Timber, or writes anything. A
 *   warning names a folder and nothing else.
 */
export function createShownFiles(dependencies: ShownFilesDependencies): ShownFiles {
	const {
		onNews, watchDirectory = watchWithNode, hearsEveryChange: hears = hearsEveryChange, schedule = scheduleWithTimer,
		quietMilliseconds = EDIT_QUIET_MILLISECONDS, mostMilliseconds = EDIT_MOST_MILLISECONDS, maxFolders = MAX_SHOWN_FOLDERS,
		warn = message => console.warn(message),
	} = dependencies;
	/** By real folder path. */
	const folders = new Map<string, Folder>();
	let calls = 0;
	/** The folders a watch could not start for, already told. */
	const warned = new Set<string>();
	/** The ask of the last `watch` that took effect: every news carries it. */
	let current = 0;

	const tell = (file: ShownFile, news: ShownFileNews["news"]) => onNews({ ask: current, file, news });
	const covered = (folder: Folder, watched: Watched) => folder.watch !== null && folder.hears && watched.plain;

	function quiet(watched: Watched): void {
		watched.cancelQuiet?.();
		watched.cancelMost?.();
		watched.cancelQuiet = null;
		watched.cancelMost = null;
	}

	function changed(watched: Watched): void {
		const due = () => {
			quiet(watched);
			tell(watched.file, "changed");
		};
		watched.cancelQuiet?.();
		watched.cancelQuiet = schedule(due, quietMilliseconds);
		watched.cancelMost ??= schedule(due, mostMilliseconds);
	}

	/** The folder's watch heard nothing more, or broke: its files are uncovered and may have changed. */
	function lose(folder: Folder): void {
		folder.watch?.close();
		folder.watch = null;
		for (const watched of folder.files.values()) {
			quiet(watched);
			tell(watched.file, "uncovered");
			tell(watched.file, "changed");
		}
	}

	/** An event named the folder itself: when the folder is gone, or another one, its watch hears nothing more. */
	async function checkFolder(folder: Folder): Promise<void> {
		const inode = await inodeOf(folder.path);
		if (folders.get(folder.path) !== folder || folder.watch === null) return;
		if (inode === null || inode !== folder.inode) lose(folder);
	}

	function start(folder: Folder): void {
		try {
			folder.watch = watchDirectory(folder.path, false, name => {
				if (folders.get(folder.path) !== folder) return;
				for (const watched of folder.files.values()) if (name === null || watched.name === name) changed(watched);
				// Bun names the folder itself as it is removed; an event with no name may be that too.
				if (name === null || name === basename(folder.path)) void checkFolder(folder);
			}, error => {
				warn(`Stopped watching ${folder.path}: ${messageOf(error)}`);
				if (folders.get(folder.path) === folder) lose(folder);
			});
			warned.delete(folder.path);
		} catch (error) {
			// Told once per folder: the window asks again after each change to a file nobody watches.
			if (codeOf(error) !== "ENOENT" && !warned.has(folder.path)) {
				warned.add(folder.path);
				warn(`Could not watch ${folder.path}: ${messageOf(error)}`);
			}
			folder.watch = null;
		}
	}

	function closeFolder(folder: Folder): void {
		folder.watch?.close();
		folder.watch = null;
		for (const watched of folder.files.values()) quiet(watched);
		folders.delete(folder.path);
	}

	/** Watch a folder, unless its watch runs on the same folder, as its inode says, on a file system as it was. */
	function keepWatching({ path, hears: heard, inode }: { path: string; hears: boolean; inode: bigint | null }): void {
		const folder: Folder = folders.get(path) ?? { path, inode, watch: null, hears: heard, files: new Map() };
		folders.set(path, folder);
		if (folder.watch !== null && folder.inode === inode && folder.hears === heard) return;
		folder.watch?.close();
		Object.assign(folder, { inode, hears: heard, watch: null });
		start(folder);
	}

	/** The folder's shown files are these now, and each is told whether it is covered. A file still shown keeps a report on its way. */
	function keepFiles(folder: Folder, shown: readonly Placed[]): void {
		const before = folder.files;
		folder.files = new Map(shown.map(({ file, key, place }) => {
			const watched = before.get(key) ?? { file, name: place.name, plain: place.plain, cancelQuiet: null, cancelMost: null };
			return [key, Object.assign(watched, { file, name: place.name, plain: place.plain })];
		}));
		for (const [key, watched] of before) if (!folder.files.has(key)) quiet(watched);
		for (const watched of folder.files.values()) tell(watched.file, covered(folder, watched) ? "covered" : "uncovered");
	}

	return {
		async watch({ ask, files }) {
			const mine = ++calls;
			const asked = (Array.isArray(files) ? files : []).filter(file => typeof file === "object" && file !== null);
			const unique = [...new Map(asked.map(file => [shownFileKey(file), file])).values()];
			const placed = await Promise.all(unique.map(async file => ({ file, key: shownFileKey(file), place: await placeOf(file) })));
			const { byFolder, unplaced } = byFolders(placed, maxFolders);
			// Each folder looked at again: one made again, as after a folder above it was renamed, is watched again.
			const looked = await Promise.all([...byFolder.keys()].map(async path => ({ path, hears: await hears(path), inode: await inodeOf(path) })));
			// A newer ask came while this one looked: that one wins.
			if (mine !== calls) return;
			current = ask;
			for (const folder of [...folders.values()]) if (!byFolder.has(folder.path)) closeFolder(folder);
			for (const each of looked) keepWatching(each);
			for (const [path, shown] of byFolder) keepFiles(folders.get(path)!, shown);
			for (const file of unplaced) tell(file, "uncovered");
		},

		close() {
			calls++;
			for (const folder of [...folders.values()]) closeFolder(folder);
		},
	};
}

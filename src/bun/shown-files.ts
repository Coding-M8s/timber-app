import { lstat, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { messageOf } from "../shared/error-message";
import { relativePathProblem } from "../shared/file-changes";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { MAX_SHOWN_FOLDERS, type ShownFile, type ShownFileCover, type ShownFileNews, type ShownFileWatch, shownFileKey } from "../shared/shown-files";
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
	/** How long after a change is told the file is looked at once more, in case the watch dropped an event. */
	lookAgainMilliseconds?: number;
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

/** How long after a change is told a shown file is looked at once more, as the session status watch looks at its folder (src/bun/status-files.ts). */
const LOOK_AGAIN_MILLISECONDS = 250;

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
	/** What `look` found when its last change was told: a look again tells another change only when this moved. */
	stamp: string | null;
	cancelQuiet: (() => void) | null;
	cancelMost: (() => void) | null;
	cancelLook: (() => void) | null;
	/** Moves each time its reports are called off: a look still on its way when it moved tells nothing. */
	turn: number;
}

/** What one `lstat` of a shown file says: whether it is not a link and has one name, and its stamp. */
interface Look {
	plain: boolean;
	stamp: string;
}

interface Folder {
	path: string;
	/** The folder's inode when its watch started: another one there means it was made again, and the watch hears nothing more. */
	inode: bigint | null;
	/** Null when it could not be watched, or its watch broke or lost its folder: its files are unwatched. */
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
	return { folder: real, name: basename(written), plain: real === folder && (await look(written)).plain };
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

/**
 * Whether the file is not a link and has no other name, and a stamp that
 * changes with it, from one `lstat`: no byte of it is read. A file not there
 * yet is plain, since it is heard when it comes; anything else is not known.
 */
async function look(path: string): Promise<Look> {
	try {
		const found = await lstat(path, { bigint: true });
		return { plain: !found.isSymbolicLink() && found.nlink <= 1n, stamp: `${found.dev}:${found.ino}:${found.size}:${found.mtimeNs}:${found.ctimeNs}` };
	} catch (error) {
		const code = codeOf(error);
		return code === "ENOENT" ? { plain: true, stamp: "missing" } : { plain: false, stamp: `failed:${code ?? ""}` };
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
 *   Before telling, an `lstat` of the file: a link, or a file with another
 *   name, is told watched first. Bun's watch can drop an event that lands
 *   while the one before it is handled, so the file is looked at once more
 *   `lookAgainMilliseconds` later, and told changed again only when its
 *   `lstat` moved.
 * - A file is covered while its folder's watch runs on a file system that
 *   reports every local change, and it is plain (see `placeOf`); watched
 *   while the watch runs but may miss a change to it; unwatched while no
 *   watch runs for it. Each ask is answered with one of the three for each
 *   of its files, with the ask's number. A watch that breaks, or whose
 *   folder goes or is made again, makes its files unwatched and changed; the
 *   window's next check after a change to an unwatched file asks again,
 *   which watches the folder again if it is back (issue 1016).
 * - Nothing here reads a file's content, runs Git or Timber, or writes
 *   anything. A warning names a folder and nothing else.
 */
export function createShownFiles(dependencies: ShownFilesDependencies): ShownFiles {
	const {
		onNews, watchDirectory = watchWithNode, hearsEveryChange: hears = hearsEveryChange, schedule = scheduleWithTimer,
		quietMilliseconds = EDIT_QUIET_MILLISECONDS, mostMilliseconds = EDIT_MOST_MILLISECONDS, lookAgainMilliseconds = LOOK_AGAIN_MILLISECONDS,
		maxFolders = MAX_SHOWN_FOLDERS,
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
	/** Covered while its folder's watch runs on a file system that hears every change and it is plain; watched while the watch runs anyway. */
	const coverOf = (folder: Folder, watched: Watched): ShownFileCover => {
		if (folder.watch === null) return "unwatched";
		return folder.hears && watched.plain ? "covered" : "watched";
	};

	function stopTimers(watched: Watched): void {
		watched.cancelQuiet?.();
		watched.cancelMost?.();
		watched.cancelLook?.();
		watched.cancelQuiet = null;
		watched.cancelMost = null;
		watched.cancelLook = null;
	}

	/** Call off every report of the file, also a look on its way. */
	function quiet(watched: Watched): void {
		stopTimers(watched);
		watched.turn++;
	}

	/**
	 * Look at the file, and tell what it found unless its reports were called
	 * off meanwhile: watched when it is no longer plain, then changed when
	 * `always`, or when its stamp moved since the last change told. A change
	 * told is looked at once more later.
	 */
	async function lookAndTell(folder: Folder, watched: Watched, always: boolean): Promise<void> {
		const turn = watched.turn;
		const found = await look(join(folder.path, watched.name));
		if (watched.turn !== turn || (!always && found.stamp === watched.stamp)) return;
		// A newer ask may have found it plain before this look: the link found here wins, the safe way.
		if (watched.plain && !found.plain) {
			watched.plain = false;
			tell(watched.file, "watched");
		}
		watched.stamp = found.stamp;
		tell(watched.file, "changed");
		watched.cancelLook?.();
		watched.cancelLook = schedule(() => {
			watched.cancelLook = null;
			void lookAndTell(folder, watched, false);
		}, lookAgainMilliseconds);
	}

	function changed(folder: Folder, watched: Watched): void {
		const due = () => {
			// Also calls off a look once more still on its way, so an older stamp is never kept after a newer one.
			quiet(watched);
			void lookAndTell(folder, watched, true);
		};
		// The report on its way looks again itself.
		watched.cancelLook?.();
		watched.cancelLook = null;
		watched.cancelQuiet?.();
		watched.cancelQuiet = schedule(due, quietMilliseconds);
		watched.cancelMost ??= schedule(due, mostMilliseconds);
	}

	/** The folder's watch heard nothing more, or broke: its files are unwatched and may have changed. */
	function lose(folder: Folder): void {
		folder.watch?.close();
		folder.watch = null;
		for (const watched of folder.files.values()) {
			quiet(watched);
			tell(watched.file, "unwatched");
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
				for (const watched of folder.files.values()) if (name === null || watched.name === name) changed(folder, watched);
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

	/** The folder's shown files are these now, and each is told how well a watch covers it. A file still shown keeps a report on its way. */
	function keepFiles(folder: Folder, shown: readonly Placed[]): void {
		const before = folder.files;
		folder.files = new Map(shown.map(({ file, key, place }) => {
			const watched: Watched = before.get(key)
				?? { file, name: place.name, plain: place.plain, stamp: null, cancelQuiet: null, cancelMost: null, cancelLook: null, turn: 0 };
			return [key, Object.assign(watched, { file, name: place.name, plain: place.plain })];
		}));
		for (const [key, watched] of before) if (!folder.files.has(key)) quiet(watched);
		for (const watched of folder.files.values()) tell(watched.file, coverOf(folder, watched));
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
			for (const file of unplaced) tell(file, "unwatched");
		},

		close() {
			calls++;
			for (const folder of [...folders.values()]) closeFolder(folder);
		},
	};
}

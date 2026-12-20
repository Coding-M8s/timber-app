import { lstat, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { messageOf } from "../shared/error-message";
import { relativePathProblem } from "../shared/file-changes";
import type { Schedule } from "../shared/schedule";
import { MAX_SHOWN_FOLDERS, type ShownFile, type ShownFileNews, type ShownFileWatch, shownFileKey } from "../shared/shown-files";
import { isCompletePath } from "../shared/worktree-files";
import { type CoveredWatch, type CoveredWatchContext, WATCH_MOST_MILLISECONDS, WATCH_QUIET_MILLISECONDS, type WatchCoverage, coveredWatch } from "./covered-watch";
import { type DirectoryWatch, type WatchDirectory, watchWithNode } from "./repository-watcher";

export interface ShownFilesDependencies {
	/** Told when a shown file changed on disk. */
	onNews: (news: ShownFileNews) => void;
	watchDirectory?: WatchDirectory;
	/** Whether a watch of a folder hears every local change. Tests may pass another (see ./local-file-system.ts). */
	hearsEveryChange?: (path: string) => Promise<boolean>;
	schedule?: Schedule;
	now?: () => number;
	/** A change is told once nothing more happened to the file for this long, or at most `mostMilliseconds` after the first. */
	quietMilliseconds?: number;
	mostMilliseconds?: number;
	/** How long after a change is told the file is looked at once more, in case the watch dropped an event. */
	lookAgainMilliseconds?: number;
	maxFolders?: number;
	/** Called when a shown file's internal coverage changes (used by tests to inspect link and `nlink` coverage). */
	onCoverage?: (file: ShownFile, coverage: WatchCoverage) => void;
	warn?: (message: string) => void;
}

/** The folders of the files the window's file tabs show, watched and checked on disk (issues 923 and 1041). */
export interface ShownFiles {
	/** Watch the folders of these files, and stop watching any other. An empty list stops every watch. A newer call wins over an older one still starting. */
	watch(request: ShownFileWatch): Promise<void>;
	/** Stop every watch and every pending report. */
	close(): void;
}

/** How often an uncovered shown file is checked on disk. */
const UNCOVERED_FILE_CHECK_MILLISECONDS = 2000;
/** How often a covered shown file is checked on disk, in case a watch missed something. */
const COVERED_FILE_CHECK_MILLISECONDS = 30_000;
/** How long after a change is told a shown file is looked at once more, as the session status watch looks at its folder (src/bun/status-files.ts). */
const LOOK_AGAIN_MILLISECONDS = 250;

/** Where a shown file lives: its written path, the real folder to watch (null when missing), and its name there. */
interface Place {
	written: string;
	folder: string | null;
	name: string;
	sameFolder: boolean;
}

/** What one `lstat` (plus `stat` for a symlink) says: whether it is not a link and has one name, and its stamp. */
interface Look {
	plain: boolean;
	stamp: string;
}

interface PoolListener {
	name: string;
	onEvent: () => void;
	onBroken: () => void;
}

interface FolderSlot {
	path: string;
	inode: bigint | null;
	watch: DirectoryWatch | null;
	listeners: Set<PoolListener>;
}

interface Entry {
	key: string;
	file: ShownFile;
	written: string;
	folder: string | null;
	/** True when explicitly denied by `maxFolders` (not merely missing when `watch()` ran). */
	capped: boolean;
	plain: boolean;
	watch: CoveredWatch;
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

async function inodeOf(folder: string): Promise<bigint | null> {
	try {
		return (await stat(folder, { bigint: true })).ino;
	} catch {
		return null;
	}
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

async function placeOf(file: ShownFile): Promise<Place | null> {
	const written = await writtenPath(file);
	if (written === null) return null;
	const folder = dirname(written);
	try {
		const real = await realpath(folder);
		return { written, folder: real, name: basename(written), sameFolder: real === folder };
	} catch {
		return { written, folder: null, name: basename(written), sameFolder: false };
	}
}

const stampParts = (found: { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }) =>
	`${found.dev}:${found.ino}:${found.size}:${found.mtimeNs}:${found.ctimeNs}`;

/**
 * Inspect `written` with `lstat`, and follow symlinks with `stat` so edits to
 * a symlink's target and retargeting or deleting the link both change the stamp.
 * A missing file is plain (heard when it appears).
 */
async function look(written: string): Promise<Look> {
	try {
		const found = await lstat(written, { bigint: true });
		if (!found.isSymbolicLink()) {
			return { plain: found.nlink <= 1n, stamp: stampParts(found) };
		}
		let target: string;
		try {
			target = stampParts(await stat(written, { bigint: true }));
		} catch (error) {
			target = `missing:${codeOf(error) ?? ""}`;
		}
		return { plain: false, stamp: `${stampParts(found)}|${target}` };
	} catch (error) {
		const code = codeOf(error);
		return code === "ENOENT" ? { plain: true, stamp: "missing" } : { plain: false, stamp: `failed:${code ?? ""}` };
	}
}

function chooseWatchedFolders(placed: readonly { key: string; place: Place }[], maxFolders: number): Set<string> {
	const allowed = new Set<string>();
	for (const { place } of placed) {
		if (place.folder === null) continue;
		if (!allowed.has(place.folder) && allowed.size >= maxFolders) continue;
		allowed.add(place.folder);
	}
	return allowed;
}

/**
 * Watches the folder of each file a file tab shows, through `coveredWatch`
 * (see ./covered-watch.ts) with waits of 2 s (uncovered) and 30 s (covered).
 * Multiple files in the same folder share one OS watch handle, at most
 * `maxFolders` folders at once. Valid files whose folder is missing or past
 * the cap still get an unwatched `coveredWatch` so their 2 s check runs and
 * missing folders are watched again once they return (issue 1016).
 */
export function createShownFiles(dependencies: ShownFilesDependencies): ShownFiles {
	const {
		onNews,
		watchDirectory = watchWithNode,
		hearsEveryChange,
		schedule,
		now,
		quietMilliseconds = WATCH_QUIET_MILLISECONDS,
		mostMilliseconds = WATCH_MOST_MILLISECONDS,
		lookAgainMilliseconds = LOOK_AGAIN_MILLISECONDS,
		maxFolders = MAX_SHOWN_FOLDERS,
		onCoverage = () => {},
		warn = message => console.warn(message),
	} = dependencies;

	const entries = new Map<string, Entry>();
	const slots = new Map<string, FolderSlot>();
	const warned = new Set<string>();
	let calls = 0;
	let current = 0;

	const tell = (file: ShownFile) => onNews({ ask: current, file });

	function closeSlotWatch(slot: FolderSlot): void {
		slot.watch?.close();
		slot.watch = null;
	}

	function breakSlot(slot: FolderSlot, except?: PoolListener): void {
		closeSlotWatch(slot);
		for (const listener of [...slot.listeners]) {
			if (listener !== except) listener.onBroken();
		}
		if (slot.listeners.size === 0) slots.delete(slot.path);
	}

	function checkSlotInode(slot: FolderSlot): void {
		void inodeOf(slot.path).then(inode => {
			if (slots.get(slot.path) !== slot || slot.watch === null) return;
			if (inode !== null && inode === slot.inode) return;
			breakSlot(slot);
		});
	}

	function startSlotWatch(slot: FolderSlot): boolean {
		try {
			slot.watch = watchDirectory(
				slot.path,
				false,
				name => {
					if (slots.get(slot.path) !== slot) return;
					for (const listener of [...slot.listeners]) {
						if (name === null || listener.name === name) listener.onEvent();
					}
					if (name === null || name === basename(slot.path)) checkSlotInode(slot);
				},
				error => {
					if (slots.get(slot.path) !== slot) return;
					warn(`Stopped watching ${slot.path}: ${messageOf(error)}`);
					breakSlot(slot);
				},
			);
			warned.delete(slot.path);
			return true;
		} catch (error) {
			if (codeOf(error) !== "ENOENT" && !warned.has(slot.path)) {
				warned.add(slot.path);
				warn(`Could not watch ${slot.path}: ${messageOf(error)}`);
			}
			slot.watch = null;
			return false;
		}
	}

	/** Whether `folderPath` may be attached to the shared pool without exceeding `maxFolders`. */
	function canWatchFolder(folderPath: string): boolean {
		return slots.has(folderPath) || slots.size < maxFolders;
	}

	function createEntry(key: string, file: ShownFile, place: Place, capped: boolean): Entry {
		const entry: Entry = {
			key,
			file,
			written: place.written,
			folder: place.folder,
			capped,
			plain: false,
			watch: null as unknown as CoveredWatch,
		};
		let activeContext: CoveredWatchContext | null = null;
		let myListener: PoolListener | null = null;
		const pooled: WatchDirectory = (folder, _recursive, onEvent) => {
			let slot = slots.get(folder);
			if (!slot) {
				slot = { path: folder, inode: null, watch: null, listeners: new Set() };
				slots.set(folder, slot);
			}
			if (slot.watch === null && !startSlotWatch(slot)) {
				if (slot.listeners.size === 0) slots.delete(folder);
				throw Object.assign(new Error(`Could not watch ${folder}`), { code: "EUNWATCHED" });
			}
			const listener: PoolListener = {
				name: basename(entry.written),
				onEvent: () => onEvent(basename(entry.written)),
				onBroken: () => activeContext?.broken(true),
			};
			myListener = listener;
			slot.listeners.add(listener);
			return {
				close() {
					const active = slots.get(folder);
					if (myListener === listener) myListener = null;
					if (!active) return;
					active.listeners.delete(listener);
					if (active.listeners.size === 0) {
						closeSlotWatch(active);
						slots.delete(folder);
					}
				},
			};
		};
		const notWatching = { watching: false, hearsPaths: [] as string[], complete: false };

		async function refreshSlotInode(folderPath: string, context: CoveredWatchContext): Promise<{ inode: bigint | null; closed: boolean }> {
			const currentInode = await inodeOf(folderPath);
			if (context.closed) return { inode: null, closed: true };
			const existing = slots.get(folderPath);
			if (existing && existing.inode !== null && currentInode !== existing.inode) {
				// Notify sibling listeners sharing the dead slot before closing its watch.
				breakSlot(existing, myListener ?? undefined);
				const after = slots.get(folderPath);
				if (after) after.inode = currentInode;
			}
			return { inode: currentInode, closed: false };
		}

		async function flushShownFile(folderPath: string) {
			const after = await look(entry.written);
			if (entry.plain && !after.plain) entry.plain = false;
			const live = Boolean(slots.get(folderPath)?.watch);
			return { changed: true, watching: live, complete: live && entry.plain };
		}

		async function startEntry(context: CoveredWatchContext) {
			activeContext = context;
			const nowPlace = await placeOf(entry.file);
			if (context.closed || nowPlace === null) return notWatching;
			entry.written = nowPlace.written;
			entry.folder = nowPlace.folder;
			if (nowPlace.folder === null || entry.capped || !canWatchFolder(nowPlace.folder)) return notWatching;
			const folderPath = nowPlace.folder;
			const { inode, closed } = await refreshSlotInode(folderPath, context);
			if (closed) return notWatching;
			const found = await look(nowPlace.written);
			if (context.closed) return notWatching;
			entry.plain = nowPlace.sameFolder && found.plain;
			try {
				context.watch(folderPath, () => context.bump());
			} catch {
				return notWatching;
			}
			const slot = slots.get(folderPath);
			if (slot && slot.inode === null) slot.inode = inode;
			return {
				watching: true,
				hearsPaths: [folderPath],
				complete: entry.plain,
				flush: () => flushShownFile(folderPath),
			};
		}

		entry.watch = coveredWatch({
			target: { start: startEntry },
			readStamp: async () => (await look(entry.written)).stamp,
			onChanged: () => tell(entry.file),
			onCoverage: coverage => onCoverage(entry.file, coverage),
			waits: {
				quietMilliseconds,
				mostMilliseconds,
				uncoveredMilliseconds: UNCOVERED_FILE_CHECK_MILLISECONDS,
				coveredMilliseconds: COVERED_FILE_CHECK_MILLISECONDS,
				lookAgainMilliseconds,
			},
			watchDirectory: pooled,
			...(hearsEveryChange === undefined ? {} : { hearsEveryChange }),
			...(schedule === undefined ? {} : { schedule }),
			...(now === undefined ? {} : { now }),
			warn,
		});
		return entry;
	}

	async function restartMovedFolders(folderPaths: readonly string[]): Promise<Set<string>> {
		const restarted = new Set<string>();
		const checks = await Promise.all(folderPaths.map(async path => ({ path, inode: await inodeOf(path) })));
		for (const { path, inode } of checks) {
			const slot = slots.get(path);
			if (!slot) continue;
			if (slot.inode !== null && inode === slot.inode && slot.watch !== null) continue;
			closeSlotWatch(slot);
			slot.inode = inode;
			restarted.add(path);
		}
		return restarted;
	}

	function pruneEntries(keptKeys: ReadonlySet<string>): void {
		for (const [key, entry] of [...entries]) {
			if (keptKeys.has(key)) continue;
			entry.watch.close();
			entries.delete(key);
		}
	}

	function syncEntry(key: string, file: ShownFile, place: Place, capped: boolean, movedFolders: ReadonlySet<string>): Promise<void> | null {
		const existing = entries.get(key);
		if (!existing) {
			const created = createEntry(key, file, place, capped);
			entries.set(key, created);
			// Notify once after the watch attaches so any edit between the window's open read and watch start is checked.
			return created.watch.ready.then(() => {
				if (entries.get(key) === created) tell(created.file);
			});
		}
		existing.file = file;
		const changed = existing.capped !== capped || existing.folder !== place.folder || existing.written !== place.written;
		const moved = place.folder !== null && movedFolders.has(place.folder);
		const retry = !capped && place.folder !== null && existing.watch.coverage() === "unwatched";
		existing.capped = capped;
		existing.folder = place.folder;
		existing.written = place.written;
		return changed || moved || retry ? existing.watch.restart() : null;
	}

	async function placeAskedFiles(files: ShownFile[]): Promise<{ key: string; file: ShownFile; place: Place }[]> {
		const asked = (Array.isArray(files) ? files : []).filter(file => typeof file === "object" && file !== null);
		const unique = [...new Map(asked.map(file => [shownFileKey(file), file])).values()];
		const results = await Promise.all(unique.map(async file => ({ file, key: shownFileKey(file), place: await placeOf(file) })));
		return results.filter((each): each is { file: ShownFile; key: string; place: Place } => each.place !== null);
	}

	return {
		async watch({ ask, files }) {
			const mine = ++calls;
			const placed = await placeAskedFiles(files);
			const allowedFolders = chooseWatchedFolders(placed, maxFolders);
			if (mine !== calls) return;

			current = ask;
			pruneEntries(new Set(placed.map(each => each.key)));
			const movedFolders = await restartMovedFolders([...allowedFolders]);
			if (mine !== calls) return;

			const pending = placed
				.map(({ file, key, place }) => {
					const capped = place.folder !== null && !allowedFolders.has(place.folder);
					return syncEntry(key, file, place, capped, movedFolders);
				})
				.filter((promise): promise is Promise<void> => promise !== null);
			await Promise.all(pending);
		},

		close() {
			calls++;
			for (const entry of [...entries.values()]) entry.watch.close();
			entries.clear();
			for (const slot of [...slots.values()]) closeSlotWatch(slot);
			slots.clear();
		},
	};
}

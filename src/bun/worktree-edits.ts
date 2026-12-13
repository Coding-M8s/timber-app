import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { Attention } from "../shared/attention";
import { messageOf } from "../shared/error-message";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { readGit } from "./read-git";
import { type DirectoryWatch, type WatchDirectory, watchWithNode } from "./repository-watcher";

/**
 * The worktree the window itself wants to hear edits of: the selected one, while the window is visible. The window's
 * own attention, not a phone's: a phone that keeps the refresh going does not make the window look at a worktree.
 */
export function editPlaceOf(attention: Attention): WatchedPlace | null {
	const { selected } = attention;
	return attention.visible && selected !== null ? { repository: selected.repository, worktree: selected.worktree } : null;
}

/** The most folders of one worktree watched at once, shallowest first. Past it, edits in the rest show at the next check. */
export const MAX_EDIT_FOLDERS = 4000;
/** An edit is reported once nothing more happened for this long, or at most `EDIT_MOST_MILLISECONDS` after the first. */
export const EDIT_QUIET_MILLISECONDS = 100;
export const EDIT_MOST_MILLISECONDS = 500;
/** Git is stopped after this long, and counts as having said nothing. */
const GIT_MILLISECONDS = 30_000;
/** The most `git ls-files` may print for the folders to watch. */
const LIST_BYTES = 64 * 1024 * 1024;
const NOT_WATCHED = "The worktree was not watched.";

/** A worktree, as the window and a phone name it. */
export interface WatchedPlace {
	repository: string;
	worktree: string;
}

export interface WorktreeEditsDependencies {
	/** How a worktree is found: the last listing is enough (see ./listed-worktree.ts), so watching never waits for `timber ls`. */
	find: LaunchFinders;
	/** Called once for a burst of edits in a watched worktree, with its place. */
	onEdited: (place: WatchedPlace) => void;
	/** The Git executable. Tests may pass another. */
	git?: string;
	watchDirectory?: WatchDirectory;
	schedule?: Schedule;
	quietMilliseconds?: number;
	mostMilliseconds?: number;
	maxFolders?: number;
	warn?: (message: string) => void;
}

/**
 * The files of the worktrees people look at, watched for edits (issue 867).
 * An owner is the window, or one phone's socket; each has at most one
 * worktree. Owners of the same worktree share its watches.
 */
export interface WorktreeEdits {
	/**
	 * `owner` now looks at `place`, or at nothing for null, which ends what it
	 * looked at before. Resolves once the watch runs, or could not start. A
	 * newer call of the same owner wins over an older one still starting.
	 */
	want(owner: string, place: WatchedPlace | null): Promise<void>;
	/** Stop every watch and every pending report. */
	stop(): void;
	/**
	 * Close the watches of every worktree whose repository is not in `repositories`, and forget their owners: a
	 * repository the app no longer lists ends its watches. An owner may `want` the place again later.
	 */
	keepRepositories(repositories: readonly string[]): void;
}

/** What one burst of events in a worktree holds, until it is looked at. */
interface Burst {
	/** The paths relative to the worktree whose ignored state decides whether to report. */
	paths: Set<string>;
	/** Something that always reports: a change of the index or HEAD, or an event with no name. */
	forced: boolean;
	/** The folders may have changed: an event with no name, or a changed .gitignore. */
	rescan: boolean;
	/** Watched folders an event of their parent named: each came, went, or was replaced, so its watch and those below it are dead or stale. */
	replaced: Set<string>;
}

const emptyBurst = (): Burst => ({ paths: new Set(), forced: false, rescan: false, replaced: new Set() });

interface Entry {
	key: string;
	place: WatchedPlace;
	owners: Set<string>;
	closed: boolean;
	/** Stops the Git this entry runs, as soon as it closes. */
	abort: AbortController;
	/** Resolves once the watches run, or could not start. */
	ready: Promise<void>;
	folders: Map<string, DirectoryWatch>;
	gitWatch: DirectoryWatch | null;
	burst: Burst;
	cancelQuiet: (() => void) | null;
	cancelMost: (() => void) | null;
	/** One check at a time: events meanwhile make the next burst. */
	checking: boolean;
	/** A burst came due while one was checked. */
	due: boolean;
	warned: boolean;
}

/** The names in a Git directory whose change is a change of what the worktree holds. */
const GIT_NAMES: readonly string[] = ["index", "HEAD", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];

const keyOf = (place: WatchedPlace) => `${place.repository}\0${place.worktree}`;
const depthOf = (folder: string) => folder === "" ? 0 : folder.split("/").length;

/**
 * The folders that hold a file Git lists as tracked or as untracked and not
 * ignored, with their parents, and the worktree's own folder (""). Shallowest
 * first, so a cap keeps the folders nearest the top.
 */
export function foldersOfListing(listing: string, maxFolders: number): { folders: string[]; capped: boolean } {
	const found = new Set<string>([""]);
	for (const entry of listing.split("\0")) {
		if (entry === "") continue;
		// A nested repository is listed as its folder, with a slash.
		const folder = entry.endsWith("/") ? entry.slice(0, -1) : entry.slice(0, Math.max(entry.lastIndexOf("/"), 0));
		const parts = folder === "" ? [] : folder.split("/");
		for (let length = 1; length <= parts.length; length++) found.add(parts.slice(0, length).join("/"));
	}
	const sorted = [...found].sort((one, other) => depthOf(one) - depthOf(other) || (one < other ? -1 : one > other ? 1 : 0));
	return sorted.length > maxFolders ? { folders: sorted.slice(0, maxFolders), capped: true } : { folders: sorted, capped: false };
}

/**
 * Hears edits in the files of the worktrees some owner shows.
 *
 * - Only a worktree Timber lists in a repository of the app's list is watched.
 * - Each folder is watched alone, never what is below it: the folders that
 *   hold a file Git lists as tracked or as untracked and not ignored, so
 *   `node_modules` and build output are never watched. At most `maxFolders`
 *   of them, shallowest first. The worktree's own Git directory is watched
 *   too, for its index and HEAD, so staging and committing are heard.
 * - A burst of events becomes one report. Before it, Git is asked which of
 *   the burst's paths it ignores, and only a path that is not ignored reports.
 *   Git that fails counts as not ignored.
 * - A folder that appeared, an event with no name, or a changed .gitignore
 *   lists the folders again. When folders were added, it reports once more,
 *   since files may have been written in them before the watch ran.
 * - Every Git run is read-only: no optional locks and no file system
 *   monitor, so reading never rewrites the index and never reports itself.
 * - Git is stopped with the watch: closing a worktree's watch stops the Git it
 *   was running, and says nothing.
 * - Nothing here reads or logs a file's content or name. A warning names a
 *   worktree's path, or a folder's path in it, and nothing else.
 */
export function createWorktreeEdits(dependencies: WorktreeEditsDependencies): WorktreeEdits {
	const {
		find, onEdited, git = "git", watchDirectory = watchWithNode, schedule = scheduleWithTimer,
		quietMilliseconds = EDIT_QUIET_MILLISECONDS, mostMilliseconds = EDIT_MOST_MILLISECONDS, maxFolders = MAX_EDIT_FOLDERS,
		warn = message => console.warn(message),
	} = dependencies;
	const entries = new Map<string, Entry>();
	/** The key of each owner's worktree. A newer `want` of an owner replaces its older one, so it wins whenever the older one finishes starting. */
	const owners = new Map<string, string>();

	function closeEntry(entry: Entry): void {
		entry.closed = true;
		entry.abort.abort();
		entry.cancelQuiet?.();
		entry.cancelMost?.();
		entry.cancelQuiet = null;
		entry.cancelMost = null;
		for (const watch of entry.folders.values()) watch.close();
		entry.folders.clear();
		entry.gitWatch?.close();
		entry.gitWatch = null;
		if (entries.get(entry.key) === entry) entries.delete(entry.key);
	}

	function release(owner: string): void {
		const held = owners.get(owner);
		if (held === undefined) return;
		owners.delete(owner);
		const entry = entries.get(held);
		if (!entry) return;
		entry.owners.delete(owner);
		if (entry.owners.size === 0) closeEntry(entry);
	}

	async function runGit(entry: Entry, args: string[], input?: string, limitBytes?: number) {
		return readGit(["-c", "core.fsmonitor=false", ...args], {
			git, cwd: entry.place.worktree, timeoutMs: GIT_MILLISECONDS, signal: entry.abort.signal, stderrBytes: 2000, ...(input === undefined ? {} : { input }), ...(limitBytes === undefined ? {} : { limitBytes }),
		});
	}

	/** The folders Git says hold files, or null when Git could not say. */
	async function listFolders(entry: Entry): Promise<string[] | null> {
		const run = await runGit(entry, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], undefined, LIST_BYTES);
		if (!run.started || run.timedOut || run.exitCode !== 0) return null;
		const { folders, capped } = foldersOfListing(run.stdout, maxFolders);
		if (capped && !entry.warned) {
			entry.warned = true;
			warn(`Timber watches only ${maxFolders} folders of ${entry.place.worktree}, so edits in the rest show at the next check.`);
		}
		return folders;
	}

	function note(entry: Entry, folder: string, name: string | null): void {
		if (entry.closed) return;
		// The worktree's own `.git`, a file in a linked worktree and a folder in the main one, is never an edit.
		if (folder === "" && name === ".git") return;
		if (name === null) {
			entry.burst.forced = true;
			entry.burst.rescan = true;
		} else {
			const path = folder === "" ? name : `${folder}/${name}`;
			entry.burst.paths.add(path);
			if (entry.folders.has(path)) {
				entry.burst.replaced.add(path);
				entry.burst.rescan = true;
			}
			if (name === ".gitignore") entry.burst.rescan = true;
		}
		bump(entry);
	}

	function bump(entry: Entry): void {
		entry.cancelQuiet?.();
		entry.cancelQuiet = schedule(() => due(entry), quietMilliseconds);
		entry.cancelMost ??= schedule(() => due(entry), mostMilliseconds);
	}

	function due(entry: Entry): void {
		entry.cancelQuiet?.();
		entry.cancelMost?.();
		entry.cancelQuiet = null;
		entry.cancelMost = null;
		if (entry.closed) return;
		if (entry.checking) {
			entry.due = true;
			return;
		}
		void flush(entry);
	}

	/** Start watching one folder of the worktree. Answers whether it runs. */
	function watchFolder(entry: Entry, folder: string): boolean {
		const real = join(entry.place.worktree, folder);
		try {
			const watch = watchDirectory(real, false, name => note(entry, folder, name), error => {
				warn(`Stopped watching ${real}: ${messageOf(error)}`);
				if (entry.folders.get(folder) === watch) {
					watch.close();
					entry.folders.delete(folder);
				}
				// Something happened there, and the folders may have changed.
				note(entry, folder, null);
			});
			entry.folders.set(folder, watch);
			return true;
		} catch (error) {
			// A folder that is gone by now is a rescan's business; any other reason is told once.
			if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !entry.warned) {
				entry.warned = true;
				warn(`Could not watch ${real}: ${messageOf(error)}`);
			}
			return false;
		}
	}

	/** List the folders again: watch what is new, close what is gone. Answers how many were added. */
	async function rescan(entry: Entry, closed: ReadonlySet<string> = new Set()): Promise<number> {
		const listing = await listFolders(entry);
		if (entry.closed) return 0;
		// Git could not say: keep what is watched, and watch again what was just closed, if it is there.
		const wanted = new Set(listing ?? [...entry.folders.keys(), ...closed]);
		if (listing !== null) {
			for (const [folder, watch] of [...entry.folders]) {
				if (wanted.has(folder)) continue;
				watch.close();
				entry.folders.delete(folder);
			}
		}
		let added = 0;
		for (const folder of wanted) {
			if (!entry.folders.has(folder) && watchFolder(entry, folder)) added++;
		}
		return added;
	}

	/** Watch the worktree's own Git directory, alone, for the files that say what the worktree holds. */
	async function watchGitDirectory(entry: Entry): Promise<void> {
		const run = await runGit(entry, ["rev-parse", "--absolute-git-dir"]);
		if (entry.closed || !run.started || run.timedOut || run.exitCode !== 0) return;
		const directory = run.stdout.trim();
		if (directory === "") return;
		try {
			entry.gitWatch = watchDirectory(directory, false, name => {
				if (entry.closed || (name !== null && !GIT_NAMES.includes(name))) return;
				entry.burst.forced = true;
				bump(entry);
			}, error => {
				warn(`Stopped watching ${directory}: ${messageOf(error)}`);
				entry.gitWatch?.close();
				entry.gitWatch = null;
			});
		} catch (error) {
			warn(`Could not watch ${directory}: ${messageOf(error)}`);
		}
	}

	/** The paths of `burst` that are not ignored. A Git that fails ignores nothing. */
	async function notIgnored(entry: Entry, paths: readonly string[]): Promise<string[]> {
		if (paths.length === 0) return [];
		const run = await runGit(entry, ["check-ignore", "--stdin", "-z"], paths.map(path => `${path}\0`).join(""));
		// 0: some are ignored. 1: none is. Anything else is a Git that could not say.
		if (!run.started || run.timedOut || (run.exitCode !== 0 && run.exitCode !== 1)) return [...paths];
		const ignored = new Set(run.stdout.split("\0").filter(path => path !== ""));
		return paths.filter(path => !ignored.has(path));
	}

	/** Whether one path of a burst is a folder nobody watches yet. */
	async function isNewFolder(entry: Entry, path: string): Promise<boolean> {
		if (entry.folders.has(path)) return false;
		try {
			return (await lstat(join(entry.place.worktree, path))).isDirectory();
		} catch {
			return false;
		}
	}

	/** Whether any path of a burst is a folder nobody watches yet. */
	async function hasNewFolder(entry: Entry, paths: readonly string[]): Promise<boolean> {
		for (const path of paths) {
			if (await isNewFolder(entry, path)) return true;
		}
		return false;
	}

	/** Close the watches of the folders an event of their parent named, and those below them. Answers which were closed. */
	function closeReplaced(entry: Entry, replaced: ReadonlySet<string>): Set<string> {
		const closed = new Set<string>();
		for (const path of replaced) {
			for (const [folder, watch] of [...entry.folders]) {
				if (folder !== path && !folder.startsWith(`${path}/`)) continue;
				watch.close();
				entry.folders.delete(folder);
				closed.add(folder);
			}
		}
		return closed;
	}

	/** Look at the burst so far: keep the watches in step with the folders, and answer whether it is an edit to report. */
	async function burstReports(entry: Entry): Promise<boolean> {
		const burst = entry.burst;
		entry.burst = emptyBurst();
		const paths = [...burst.paths];
		const rescanNeeded = burst.rescan || await hasNewFolder(entry, paths);
		if (entry.closed) return false;
		// A watched folder that an event of its parent names was removed or made again: its watch, and those below, are stale.
		const closed = closeReplaced(entry, burst.replaced);
		const added = rescanNeeded ? await rescan(entry, closed) : 0;
		if (entry.closed) return false;
		return burst.forced || added > 0 || (await notIgnored(entry, paths)).length > 0;
	}

	async function flush(entry: Entry): Promise<void> {
		entry.checking = true;
		try {
			if (await burstReports(entry) && !entry.closed) onEdited({ ...entry.place });
		} catch (error) {
			warn(`Could not look at the edits of ${entry.place.worktree}: ${messageOf(error)}`);
		} finally {
			entry.checking = false;
			if (entry.due && !entry.closed) {
				entry.due = false;
				void flush(entry);
			}
		}
	}

	/** Find the worktree, then start every watch. Whatever it opens is closed again when nobody wants the worktree any more. */
	async function start(entry: Entry): Promise<void> {
		const listed = await findListedWorktree(find, entry.place.repository, entry.place.worktree, NOT_WATCHED);
		if (!listed.ok) {
			closeEntry(entry);
			return;
		}
		if (entry.closed) return;
		const folders = await listFolders(entry);
		if (entry.closed) return;
		for (const folder of folders ?? [""]) watchFolder(entry, folder);
		await watchGitDirectory(entry);
		if (entry.closed) closeEntry(entry);
	}

	return {
		async want(owner, place) {
			const key = place === null ? null : keyOf(place);
			// The same worktree again: nothing to close or open.
			if (key !== null && owners.get(owner) === key && entries.get(key)?.owners.has(owner)) {
				await entries.get(key)!.ready;
				return;
			}
			release(owner);
			if (place === null || key === null) return;
			owners.set(owner, key);
			let entry = entries.get(key);
			if (!entry) {
				entry = {
					key, place: { repository: place.repository, worktree: place.worktree }, owners: new Set(), closed: false, abort: new AbortController(), ready: Promise.resolve(),
					folders: new Map(), gitWatch: null, burst: emptyBurst(), cancelQuiet: null, cancelMost: null, checking: false, due: false, warned: false,
				};
				entries.set(key, entry);
				const made = entry;
				made.ready = start(made).catch(error => {
					warn(`Could not watch ${made.place.worktree}: ${messageOf(error)}`);
					closeEntry(made);
				});
			}
			entry.owners.add(owner);
			await entry.ready;
		},
		stop() {
			owners.clear();
			for (const entry of [...entries.values()]) closeEntry(entry);
		},
		keepRepositories(repositories) {
			const kept = new Set(repositories);
			for (const entry of [...entries.values()]) {
				if (kept.has(entry.place.repository)) continue;
				for (const [owner, key] of [...owners]) if (key === entry.key) owners.delete(owner);
				closeEntry(entry);
			}
		},
	};
}

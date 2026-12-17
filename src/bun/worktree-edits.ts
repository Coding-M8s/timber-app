import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Attention } from "../shared/attention";
import { messageOf } from "../shared/error-message";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { type FolderContents, walkFolders } from "./folder-walk";
import { hearsEveryChange } from "./local-file-system";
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
	/**
	 * Called when the answer for a place changes: whether its watches hear every change a Git status would see
	 * (they "cover" it). True once they run and nothing is known to be missed; false when a watch breaks or closes.
	 */
	onCoverage?: (place: WatchedPlace, covered: boolean) => void;
	/** Whether a watch of a path hears every local change. Tests may pass another (see ./local-file-system.ts). */
	hearsEveryChange?: (path: string) => Promise<boolean>;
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
	/** The folders may have changed: an event with no name, a changed .gitignore, or a changed index. */
	rescan: boolean;
	/** Watched folders an event of their parent named: each came, went, or was replaced, so its watch and those below it are dead or stale. */
	replaced: Set<string>;
}

/** What decides whether the watches of an entry cover its worktree, besides the watches themselves. */
interface CoverageFacts {
	/** The last listing of the folders succeeded and was not capped. */
	listed: boolean;
	/** The index records a submodule: `git status` looks inside one that is checked out, and the watch does not. */
	submodule: boolean;
	/** The folders wanted at the last listing. */
	wanted: string[];
	/** Wanted folders that were gone when watched: their parent hears them return. */
	gone: Set<string>;
	/** The worktree and its Git directory are on a file system that reports every local change. */
	fileSystem: boolean;
}

const emptyFacts = (): CoverageFacts => ({ listed: false, submodule: false, wanted: [], gone: new Set(), fileSystem: false });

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
	/** What the last listing and start found, for coverage. */
	coverage: CoverageFacts;
	/** Whether `onCoverage` last said true. */
	covered: boolean;
	burst: Burst;
	cancelQuiet: (() => void) | null;
	cancelMost: (() => void) | null;
	/** One check at a time, and none until the start is done: events meanwhile make the next burst. */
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
	return cappedFolders(foldersIn(listing), maxFolders);
}

/** The folders of a listing's entries, with their parents. A name with a slash at its end is a folder, as a nested repository is. */
function foldersIn(listing: string): Set<string> {
	const found = new Set<string>([""]);
	for (const entry of listing.split("\0")) {
		if (entry === "") continue;
		const folder = entry.endsWith("/") ? entry.slice(0, -1) : entry.slice(0, Math.max(entry.lastIndexOf("/"), 0));
		const parts = folder === "" ? [] : folder.split("/");
		for (let length = 1; length <= parts.length; length++) found.add(parts.slice(0, length).join("/"));
	}
	return found;
}

/** The folders of `listing` that end in a slash: Git's collapsed folders, which hold no listed file or only part of one. */
function collapsedFolders(listing: string): string[] {
	return listing.split("\0").filter(entry => entry.endsWith("/")).map(entry => entry.slice(0, -1));
}

/** The shallowest `maxFolders` of `found`, and whether some were left out. */
function cappedFolders(found: ReadonlySet<string>, maxFolders: number): { folders: string[]; capped: boolean } {
	const sorted = [...found].sort((one, other) => depthOf(one) - depthOf(other) || (one < other ? -1 : one > other ? 1 : 0));
	return sorted.length > maxFolders ? { folders: sorted.slice(0, maxFolders), capped: true } : { folders: sorted, capped: false };
}

/**
 * Hears edits in the files of the worktrees some owner shows.
 *
 * - Only a worktree Timber lists in a repository of the app's list is watched.
 * - Each folder is watched alone, never what is below it: the folders that
 *   hold a file Git lists as tracked or as untracked and not ignored, and the
 *   folders Git collapses (empty ones, or with only ignored files) with their
 *   subfolders that it does not ignore, so `node_modules` and build output are
 *   never watched. At most `maxFolders` of them, shallowest first. The worktree's own Git directory is watched
 *   too, for its index and HEAD, so staging and committing are heard.
 * - A burst of events becomes one report. Before it, Git is asked which of
 *   the burst's paths it ignores, and only a path that is not ignored reports.
 *   Git that fails counts as not ignored.
 * - A folder that appeared, an event with no name, a changed .gitignore, or
 *   a changed index lists the folders again. When folders were added, it reports once more,
 *   since files may have been written in them before the watch ran.
 * - Coverage: while every wanted folder and the Git directory are watched, no
 *   submodule is recorded, the listings were whole, and the file systems
 *   report every local change, `onCoverage` says true, and the periodic
 *   check of the worktree can slow down (see ./refresh-policy.ts). A broken
 *   watch ends it at once. It is judged when a start or a check ends, not
 *   in the middle of a rescan.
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
		onCoverage = () => {}, hearsEveryChange: hears = hearsEveryChange, warn = message => console.warn(message),
	} = dependencies;
	const entries = new Map<string, Entry>();
	/** The key of each owner's worktree. A newer `want` of an owner replaces its older one, so it wins whenever the older one finishes starting. */
	const owners = new Map<string, string>();

	/** Say that the entry's coverage is `covered`, when that is news. */
	function setCovered(entry: Entry, covered: boolean): void {
		if (entry.covered === covered) return;
		entry.covered = covered;
		onCoverage({ ...entry.place }, covered);
	}

	/** Whether the watches of the entry cover its worktree now. */
	function covers(entry: Entry): boolean {
		const { listed, submodule, wanted, gone, fileSystem } = entry.coverage;
		if (!listed || submodule || !fileSystem || entry.gitWatch === null) return false;
		return wanted.every(folder => entry.folders.has(folder) || gone.has(folder));
	}

	function closeEntry(entry: Entry): void {
		setCovered(entry, false);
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

	/** The folders Git does not ignore among `folders`, or null when Git could not say. */
	async function unignored(entry: Entry, folders: string[]): Promise<string[] | null> {
		if (folders.length === 0) return [];
		const run = await runGit(entry, ["check-ignore", "--stdin", "-z"], folders.map(folder => `${folder}/\0`).join(""));
		if (!run.started || run.timedOut || (run.exitCode !== 0 && run.exitCode !== 1)) return null;
		const ignored = new Set(run.stdout.split("\0").filter(path => path !== ""));
		return folders.filter(folder => !ignored.has(`${folder}/`));
	}

	/** A folder's subfolders, not through symlinks, and whether it is a repository of its own. Null when it cannot be read. */
	async function readFolder(entry: Entry, folder: string): Promise<FolderContents | null> {
		try {
			const names = await readdir(join(entry.place.worktree, folder), { withFileTypes: true });
			const nested = names.some(each => each.name === ".git");
			return { nested, subfolders: names.filter(each => each.isDirectory() && each.name !== ".git").map(each => each.name) };
		} catch {
			return null;
		}
	}

	/** The folders to watch, whether they were capped, and whether the index records a submodule; null when Git could not say. */
	async function listFolders(entry: Entry): Promise<{ folders: string[]; capped: boolean; submodule: boolean } | null> {
		const [staged, others] = await Promise.all([
			// The tracked files, with their modes: a submodule is an entry of mode 160000.
			runGit(entry, ["ls-files", "--stage", "-z"], undefined, LIST_BYTES),
			// The untracked ones. A folder with nothing tracked in it, also an empty one or one with only ignored files, is named alone, so what is below it is walked.
			runGit(entry, ["ls-files", "-z", "--others", "--exclude-standard", "--directory"], undefined, LIST_BYTES),
		]);
		if (!staged.started || !others.started) return null;
		for (const run of [staged, others]) {
			if (run.timedOut || run.truncated || run.exitCode !== 0) return null;
		}
		const tracked = staged.stdout.split("\0").filter(each => each !== "");
		const found = foldersIn(tracked.map(each => each.slice(each.indexOf("\t") + 1)).join("\0") + "\0" + others.stdout);
		const walked = await walkFolders(collapsedFolders(others.stdout), found, maxFolders, {
			read: folder => readFolder(entry, folder), notIgnored: folders => unignored(entry, folders),
		});
		if (!walked) return null;
		const { folders, capped } = cappedFolders(found, maxFolders);
		if (capped && !entry.warned) {
			entry.warned = true;
			warn(`Timber watches only ${maxFolders} folders of ${entry.place.worktree}, so edits in the rest show at the next check.`);
		}
		return { folders, capped, submodule: tracked.some(each => each.startsWith("160000 ")) };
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

	/** Start watching one folder of the worktree. Answers whether it runs, or is gone, or could not be watched. */
	function watchFolder(entry: Entry, folder: string): "watching" | "gone" | "failed" {
		const real = join(entry.place.worktree, folder);
		try {
			const watch = watchDirectory(real, false, name => note(entry, folder, name), error => {
				warn(`Stopped watching ${real}: ${messageOf(error)}`);
				setCovered(entry, false);
				if (entry.folders.get(folder) === watch) {
					watch.close();
					entry.folders.delete(folder);
				}
				// Something happened there, and the folders may have changed.
				note(entry, folder, null);
			});
			entry.folders.set(folder, watch);
			return "watching";
		} catch (error) {
			// A folder that is gone by now is a rescan's business, and its parent hears it return; any other reason is told once.
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return "gone";
			if (!entry.warned) {
				entry.warned = true;
				warn(`Could not watch ${real}: ${messageOf(error)}`);
			}
			return "failed";
		}
	}

	/** Watch each of `wanted` that is not watched yet. Answers how many were added, and keeps for coverage which are gone. */
	function watchWanted(entry: Entry, wanted: Iterable<string>): number {
		let added = 0;
		const gone = new Set<string>();
		for (const folder of wanted) {
			if (entry.folders.has(folder)) continue;
			const result = watchFolder(entry, folder);
			if (result === "watching") added++;
			else if (result === "gone") gone.add(folder);
		}
		entry.coverage.gone = gone;
		return added;
	}

	/** Keep what a listing says for coverage. A listing that failed, or was capped, ends coverage at once. */
	function keepListing(entry: Entry, listing: { capped: boolean; submodule: boolean } | null, wanted: ReadonlySet<string>): void {
		const facts = entry.coverage;
		facts.listed = listing !== null && !listing.capped;
		facts.submodule = listing?.submodule ?? facts.submodule;
		facts.wanted = [...wanted];
		if (!facts.listed) setCovered(entry, false);
	}

	/** List the folders again: watch what is new, close what is gone. Answers how many were added. */
	async function rescan(entry: Entry, closed: ReadonlySet<string> = new Set()): Promise<number> {
		const listing = await listFolders(entry);
		if (entry.closed) return 0;
		// Git could not say: keep what is watched, and watch again what was just closed, if it is there.
		const wanted = new Set(listing?.folders ?? [...entry.folders.keys(), ...closed]);
		keepListing(entry, listing, wanted);
		if (listing !== null) {
			for (const [folder, watch] of [...entry.folders]) {
				if (wanted.has(folder)) continue;
				watch.close();
				entry.folders.delete(folder);
			}
		}
		return watchWanted(entry, wanted);
	}

	/**
	 * Folders were added: one made in them between the listing and their watch was heard by nobody, so the folders are
	 * listed once more, until a listing adds none. Coverage waits for that.
	 */
	function listAgain(entry: Entry): void {
		entry.burst.rescan = true;
		bump(entry);
	}

	/** Watch the worktree's own Git directory, alone, for the files that say what the worktree holds. */
	async function watchGitDirectory(entry: Entry): Promise<string | null> {
		const run = await runGit(entry, ["rev-parse", "--absolute-git-dir"]);
		if (entry.closed || !run.started || run.timedOut || run.exitCode !== 0) return null;
		const directory = run.stdout.trim();
		if (directory === "") return null;
		try {
			entry.gitWatch = watchDirectory(directory, false, name => {
				if (entry.closed || (name !== null && !GIT_NAMES.includes(name))) return;
				entry.burst.forced = true;
				// A file may be tracked now in an ignored folder, which was not watched until then.
				if (name === null || name === "index") entry.burst.rescan = true;
				bump(entry);
			}, error => {
				warn(`Stopped watching ${directory}: ${messageOf(error)}`);
				entry.gitWatch?.close();
				entry.gitWatch = null;
				setCovered(entry, false);
			});
			return directory;
		} catch (error) {
			warn(`Could not watch ${directory}: ${messageOf(error)}`);
			return null;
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

	/**
	 * Whether a burst names a folder to watch that nobody watches yet. Among its paths that are not ignored, so a build
	 * that makes its output folder again lists nothing, and among the wanted folders that were gone, which may hold a
	 * tracked file inside an ignored folder.
	 */
	async function hasNewFolder(entry: Entry, paths: readonly string[], kept: readonly string[]): Promise<boolean> {
		for (const path of new Set([...kept, ...paths.filter(each => entry.coverage.gone.has(each))])) {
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
		const kept = await notIgnored(entry, paths);
		const rescanNeeded = burst.rescan || await hasNewFolder(entry, paths, kept);
		if (entry.closed) return false;
		// A watched folder that an event of its parent names was removed or made again: its watch, and those below, are stale.
		const closed = closeReplaced(entry, burst.replaced);
		const added = rescanNeeded ? await rescan(entry, closed) : 0;
		if (entry.closed) return false;
		if (added > 0) listAgain(entry);
		return burst.forced || added > 0 || kept.length > 0;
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
			} else if (!entry.closed && entry.cancelQuiet === null) {
				// Nothing more is due: the watches are as they will stay until the next burst.
				setCovered(entry, covers(entry));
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
		const listing = await listFolders(entry);
		if (entry.closed) return;
		const wanted = listing?.folders ?? [""];
		keepListing(entry, listing, new Set(wanted));
		watchWanted(entry, wanted);
		const directory = await watchGitDirectory(entry);
		if (entry.closed) {
			closeEntry(entry);
			return;
		}
		entry.coverage.fileSystem = directory !== null && await hears(entry.place.worktree) && await hears(directory);
		if (entry.closed) return;
		// As `listAgain`, at once: only a listing that adds nothing says every folder is watched. It is a check like any other, so it reports what it finds.
		const verify = entry.coverage.fileSystem && entry.coverage.listed;
		if (verify) entry.burst.rescan = true;
		entry.checking = false;
		if (!verify && !entry.due) return;
		entry.due = false;
		await flush(entry);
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
					folders: new Map(), gitWatch: null, coverage: emptyFacts(), covered: false, burst: emptyBurst(), cancelQuiet: null, cancelMost: null, checking: true, due: false, warned: false,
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

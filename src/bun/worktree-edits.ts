import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Attention } from "../shared/attention";
import { messageOf } from "../shared/error-message";
import type { Schedule } from "../shared/schedule";
import { type CoveredWatch, type CoveredWatchContext, type CoveredWatchFlushResult, WATCH_MOST_MILLISECONDS, WATCH_QUIET_MILLISECONDS, coveredWatch } from "./covered-watch";
import { type FolderContents, walkFolders } from "./folder-walk";
import { type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { readGit } from "./read-git";
import type { DirectoryWatch, WatchDirectory } from "./repository-watcher";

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
/** How often an uncovered watched worktree's stamp is checked. */
const UNCOVERED_CHECK_MILLISECONDS = 4000;
/** How often a covered watched worktree's stamp is checked. */
const COVERED_CHECK_MILLISECONDS = 30_000;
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
	/** Called once for a burst of edits in a watched worktree, or when its timed stamp check finds a change. */
	onEdited: (place: WatchedPlace) => void;
	/** Read a stamp of the worktree for the timed check inside `coveredWatch`. Defaults to returning null (no stamp polling). */
	readStamp?: (place: WatchedPlace) => Promise<string | null>;
	/** The Git executable. Tests may pass another. */
	git?: string;
	watchDirectory?: WatchDirectory;
	schedule?: Schedule;
	quietMilliseconds?: number;
	mostMilliseconds?: number;
	maxFolders?: number;
	/** Called when watching starts or stops for a place (so the refresh policy avoids running a second poll). */
	onWatching?: (place: WatchedPlace, active: boolean) => void;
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

/** What decides whether the watches of an entry cover its worktree, besides the watches themselves and the file system check. */
interface ListingFacts {
	/** The last listing of the folders succeeded and was not capped. */
	listed: boolean;
	/** The index records a submodule: `git status` looks inside one that is checked out, and the watch does not. */
	submodule: boolean;
	/** The folders wanted at the last listing. */
	wanted: string[];
	/** Wanted folders that were gone when watched: their parent hears them return. */
	gone: Set<string>;
}

const emptyFacts = (): ListingFacts => ({ listed: false, submodule: false, wanted: [], gone: new Set() });

const emptyBurst = (): Burst => ({ paths: new Set(), forced: false, rescan: false, replaced: new Set() });

interface Entry {
	key: string;
	place: WatchedPlace;
	owners: Set<string>;
	closed: boolean;
	watch: CoveredWatch | null;
	context: CoveredWatchContext | null;
	folders: Map<string, DirectoryWatch>;
	gitWatch: DirectoryWatch | null;
	facts: ListingFacts;
	covered: boolean;
	burst: Burst;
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
 * Hears edits in the files of the worktrees some owner shows, through
 * `coveredWatch` (see ./covered-watch.ts) with waits of 4 s (uncovered) and
 * 30 s (covered).
 *
 * - Only a worktree Timber lists in a repository of the app's list is watched.
 * - Each folder is watched alone, never what is below it: the folders that
 *   hold a file Git lists as tracked or as untracked and not ignored, and the
 *   folders Git collapses (empty ones, or with only ignored files) with their
 *   subfolders that it does not ignore, so `node_modules` and build output are
 *   never watched. At most `maxFolders` of them, shallowest first. The worktree's
 *   own Git directory is watched too, for its index and HEAD.
 * - A burst of events becomes one report. Before it, Git is asked which of
 *   the burst's paths it ignores, and only a path that is not ignored reports.
 *   Git that fails counts as not ignored.
 * - Every Git run is read-only: no optional locks and no file system monitor.
 * - Git is stopped with the watch. Nothing here reads or logs a file's content
 *   or name.
 */
export function createWorktreeEdits(dependencies: WorktreeEditsDependencies): WorktreeEdits {
	const {
		find,
		onEdited,
		readStamp = async () => null,
		git = "git",
		watchDirectory,
		schedule,
		quietMilliseconds = WATCH_QUIET_MILLISECONDS,
		mostMilliseconds = WATCH_MOST_MILLISECONDS,
		maxFolders = MAX_EDIT_FOLDERS,
		onWatching = () => {},
		onCoverage = () => {},
		hearsEveryChange,
		warn = message => console.warn(message),
	} = dependencies;
	const entries = new Map<string, Entry>();
	const owners = new Map<string, string>();

	function setCovered(entry: Entry, covered: boolean): void {
		if (entry.covered === covered) return;
		entry.covered = covered;
		onCoverage({ ...entry.place }, covered);
	}

	function isComplete(entry: Entry): boolean {
		const { listed, submodule, wanted, gone } = entry.facts;
		if (!listed || submodule || entry.gitWatch === null) return false;
		return wanted.every(folder => entry.folders.has(folder) || gone.has(folder));
	}

	function isWatching(entry: Entry): boolean {
		return entry.folders.size > 0 || entry.gitWatch !== null;
	}

	function closeEntry(entry: Entry): void {
		if (entry.closed) return;
		entry.closed = true;
		entry.watch?.close();
		entry.watch = null;
		entry.context = null;
		entry.folders.clear();
		entry.gitWatch = null;
		setCovered(entry, false);
		onWatching({ ...entry.place }, false);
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
			git,
			cwd: entry.place.worktree,
			timeoutMs: GIT_MILLISECONDS,
			...(entry.context === null ? {} : { signal: entry.context.signal }),
			stderrBytes: 2000,
			...(input === undefined ? {} : { input }),
			...(limitBytes === undefined ? {} : { limitBytes }),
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
			runGit(entry, ["ls-files", "--stage", "-z"], undefined, LIST_BYTES),
			runGit(entry, ["ls-files", "-z", "--others", "--exclude-standard", "--directory"], undefined, LIST_BYTES),
		]);
		if (!staged.started || !others.started) return null;
		for (const run of [staged, others]) {
			if (run.timedOut || run.truncated || run.exitCode !== 0) return null;
		}
		const tracked = staged.stdout.split("\0").filter(each => each !== "");
		const found = foldersIn(tracked.map(each => each.slice(each.indexOf("\t") + 1)).join("\0") + "\0" + others.stdout);
		const walked = await walkFolders(collapsedFolders(others.stdout), found, maxFolders, {
			read: folder => readFolder(entry, folder),
			notIgnored: folders => unignored(entry, folders),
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
		if (entry.closed || !entry.context || entry.context.closed) return;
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
		entry.context.bump();
	}

	/** Start watching one folder of the worktree. Answers whether it runs, or is gone, or could not be watched. */
	function watchFolder(entry: Entry, context: CoveredWatchContext, folder: string): "watching" | "gone" | "failed" {
		const real = join(entry.place.worktree, folder);
		try {
			const watch = context.watch(
				real,
				name => note(entry, folder, name),
				() => {
					if (entry.folders.get(folder) === watch) entry.folders.delete(folder);
					note(entry, folder, null);
				},
			);
			entry.folders.set(folder, watch);
			return "watching";
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return "gone";
			if (!entry.warned) {
				entry.warned = true;
				warn(`Could not watch ${real}: ${messageOf(error)}`);
			}
			return "failed";
		}
	}

	/** Watch each of `wanted` that is not watched yet. Answers how many were added, and keeps for coverage which are gone. */
	function watchWanted(entry: Entry, context: CoveredWatchContext, wanted: Iterable<string>): number {
		let added = 0;
		const gone = new Set<string>();
		for (const folder of wanted) {
			if (entry.folders.has(folder)) continue;
			const result = watchFolder(entry, context, folder);
			if (result === "watching") added++;
			else if (result === "gone") gone.add(folder);
		}
		entry.facts.gone = gone;
		return added;
	}

	function keepListing(entry: Entry, context: CoveredWatchContext, listing: { capped: boolean; submodule: boolean } | null, wanted: ReadonlySet<string>): void {
		const facts = entry.facts;
		facts.listed = listing !== null && !listing.capped;
		facts.submodule = listing?.submodule ?? facts.submodule;
		facts.wanted = [...wanted];
		if (!facts.listed) context.degraded();
	}

	/** List the folders again: watch what is new, close what is gone. Answers how many were added. */
	async function rescan(entry: Entry, context: CoveredWatchContext, closed: ReadonlySet<string> = new Set()): Promise<number> {
		const listing = await listFolders(entry);
		if (entry.closed || context.closed) return 0;
		const wanted = new Set(listing?.folders ?? [...entry.folders.keys(), ...closed]);
		keepListing(entry, context, listing, wanted);
		if (listing !== null) {
			for (const [folder, watch] of [...entry.folders]) {
				if (wanted.has(folder)) continue;
				context.unwatch(watch);
				entry.folders.delete(folder);
			}
		}
		return watchWanted(entry, context, wanted);
	}

	/** Watch the worktree's own Git directory, alone, for the files that say what the worktree holds. */
	async function watchGitDirectory(entry: Entry, context: CoveredWatchContext): Promise<string | null> {
		const run = await runGit(entry, ["rev-parse", "--absolute-git-dir"]);
		if (entry.closed || context.closed || !run.started || run.timedOut || run.exitCode !== 0) return null;
		const directory = run.stdout.trim();
		if (directory === "") return null;
		try {
			entry.gitWatch = context.watch(
				directory,
				name => {
					if (entry.closed || context.closed || (name !== null && !GIT_NAMES.includes(name))) return;
					entry.burst.forced = true;
					if (name === null || name === "index") entry.burst.rescan = true;
					context.bump();
				},
				() => {
					entry.gitWatch = null;
					context.degraded();
				},
			);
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
		if (!run.started || run.timedOut || (run.exitCode !== 0 && run.exitCode !== 1)) return [...paths];
		const ignored = new Set(run.stdout.split("\0").filter(path => path !== ""));
		return paths.filter(path => !ignored.has(path));
	}

	async function isNewFolder(entry: Entry, path: string): Promise<boolean> {
		if (entry.folders.has(path)) return false;
		try {
			return (await lstat(join(entry.place.worktree, path))).isDirectory();
		} catch {
			return false;
		}
	}

	async function hasNewFolder(entry: Entry, paths: readonly string[], kept: readonly string[]): Promise<boolean> {
		for (const path of new Set([...kept, ...paths.filter(each => entry.facts.gone.has(each))])) {
			if (await isNewFolder(entry, path)) return true;
		}
		return false;
	}

	function closeReplaced(entry: Entry, context: CoveredWatchContext, replaced: ReadonlySet<string>): Set<string> {
		const closed = new Set<string>();
		for (const path of replaced) {
			for (const [folder, watch] of [...entry.folders]) {
				if (folder !== path && !folder.startsWith(`${path}/`)) continue;
				context.unwatch(watch);
				entry.folders.delete(folder);
				closed.add(folder);
			}
		}
		return closed;
	}

	async function flushBurst(entry: Entry, context: CoveredWatchContext): Promise<CoveredWatchFlushResult> {
		const burst = entry.burst;
		entry.burst = emptyBurst();
		const paths = [...burst.paths];
		const kept = await notIgnored(entry, paths);
		const rescanNeeded = burst.rescan || await hasNewFolder(entry, paths, kept);
		if (entry.closed || context.closed) return { changed: false, watching: isWatching(entry), complete: false };
		const closed = closeReplaced(entry, context, burst.replaced);
		const added = rescanNeeded ? await rescan(entry, context, closed) : 0;
		if (entry.closed || context.closed) return { changed: false, watching: isWatching(entry), complete: false };
		if (added > 0) {
			entry.burst.rescan = true;
			context.bump();
		}
		return {
			changed: burst.forced || added > 0 || kept.length > 0,
			watching: isWatching(entry),
			complete: isComplete(entry),
		};
	}

	const emptyStart = { watching: false, hearsPaths: [] as string[], complete: false };

	async function startEntry(entry: Entry, context: CoveredWatchContext) {
		entry.context = context;
		entry.folders.clear();
		entry.gitWatch = null;
		entry.burst = emptyBurst();
		const listing = await listFolders(entry);
		if (entry.closed || context.closed) return emptyStart;
		const wanted = listing?.folders ?? [""];
		keepListing(entry, context, listing, new Set(wanted));
		watchWanted(entry, context, wanted);
		const directory = await watchGitDirectory(entry, context);
		if (entry.closed || context.closed) return emptyStart;
		const complete = isComplete(entry);
		const verify = complete && entry.facts.listed;
		if (verify) entry.burst.rescan = true;
		return {
			watching: isWatching(entry),
			hearsPaths: directory !== null ? [entry.place.worktree, directory] : [],
			complete,
			verify,
			flush: () => flushBurst(entry, context),
		};
	}

	function makeEntry(key: string, place: WatchedPlace): Entry {
		const entry: Entry = {
			key,
			place: { repository: place.repository, worktree: place.worktree },
			owners: new Set(),
			closed: false,
			watch: null,
			context: null,
			folders: new Map(),
			gitWatch: null,
			facts: emptyFacts(),
			covered: false,
			burst: emptyBurst(),
			warned: false,
		};
		entry.watch = coveredWatch({
			target: { start: context => startEntry(entry, context) },
			readStamp: () => readStamp({ ...entry.place }),
			onChanged: () => {
				if (!entry.closed) onEdited({ ...entry.place });
			},
			onCoverage: coverage => setCovered(entry, coverage === "covered"),
			waits: {
				quietMilliseconds,
				mostMilliseconds,
				uncoveredMilliseconds: UNCOVERED_CHECK_MILLISECONDS,
				coveredMilliseconds: COVERED_CHECK_MILLISECONDS,
			},
			...(watchDirectory === undefined ? {} : { watchDirectory }),
			...(hearsEveryChange === undefined ? {} : { hearsEveryChange }),
			...(schedule === undefined ? {} : { schedule }),
			warn,
		});
		return entry;
	}

	async function ensureEntry(owner: string, key: string, place: WatchedPlace): Promise<Entry | null> {
		const existing = entries.get(key);
		if (existing) return existing;
		// Verify the worktree is listed before creating coveredWatch or notifying onWatching.
		const listed = await findListedWorktree(find, place.repository, place.worktree, NOT_WATCHED);
		if (owners.get(owner) !== key) return null;
		if (!listed.ok) {
			owners.delete(owner);
			return null;
		}
		const raced = entries.get(key);
		if (raced) return raced;
		const created = makeEntry(key, place);
		entries.set(key, created);
		onWatching({ ...created.place }, true);
		return created;
	}

	return {
		async want(owner, place) {
			const key = place === null ? null : keyOf(place);
			if (key !== null && owners.get(owner) === key && entries.get(key)?.owners.has(owner)) {
				await entries.get(key)!.watch?.ready;
				return;
			}
			release(owner);
			if (place === null || key === null) return;
			owners.set(owner, key);
			const entry = await ensureEntry(owner, key, place);
			if (!entry) return;
			entry.owners.add(owner);
			await entry.watch?.ready;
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

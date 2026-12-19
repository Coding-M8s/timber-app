import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { type AddHostRepositoryResult, MAX_HOST_FOLDERS, type HostFolderEntry, type HostFoldersResult } from "../shared/host-folders";
import type { RepositoryList, WhyNot } from "./repository-list";

/**
 * The folders a phone may browse to add a repository (issue 914). Only the
 * home folder and what is below it, and never a hidden folder. A path outside,
 * or through a hidden folder, is refused by its words before the disk is
 * touched, so it answers the same whether or not it exists. Then the real path
 * is the only one used: a link inside the home folder that leads out, into a
 * hidden folder, or nowhere is refused too, with all that is named behind it.
 * Reads folder names and one `lstat` of each `.git`; never a file's contents.
 * Nothing is ever changed.
 */

/** What `locate` answers: the real path of a folder that may be browsed, or why not. */
export type LocatedFolder =
	| { outcome: "located"; path: string; home: boolean }
	| { outcome: "outside" | "missing" | "failed"; message: string };

export interface HostFolders {
	/** The real path of `path`, when it is a folder inside the root and not hidden. Use only that path afterwards. */
	locate(path: string): Promise<LocatedFolder>;
	/** The folders of `path`, or of the root for null. */
	list(request: { path: string | null }): Promise<HostFoldersResult>;
}

export interface HostFoldersOptions {
	/** The folder nothing above is shown. The home folder by default. */
	root?: string;
}

const OUTSIDE = "That folder is not in your home folder, or it is hidden.";
const MISSING = "There is no such folder.";
/** How many folders are looked at at once. */
const AT_ONCE = 16;

const refuse = (outcome: "outside" | "missing" | "failed", message: string): { outcome: "outside" | "missing" | "failed"; message: string } => ({ outcome, message });

/** Whether `path` is `root` or below it, by its words alone. */
function within(root: string, path: string): boolean {
	const from = relative(root, path);
	return from === "" || (from !== ".." && !from.startsWith("../") && !from.startsWith("..\\") && !isAbsolute(from));
}

/** Whether a path is refused by its words alone, before the disk is touched: not absolute, a NUL or a line break, or a `..` segment. */
function badWords(path: string): boolean {
	if (!isAbsolute(path) || path.includes("\0") || path.includes("\n") || path.includes("\r")) return true;
	return path.split(/[\\/]/).includes("..");
}

/** Control characters, the ones that turn the direction of text around, and the ones that draw nothing, so a name never shows as another. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/;
/** Whether a folder of this name is kept from a phone: a hidden one, or one whose name does not show as it is. */
const hidden = (name: string): boolean => name.startsWith(".") || CONTROL.test(name);

/** Whether a path inside `root` goes through a hidden folder, or is one. */
const throughHidden = (root: string, path: string): boolean => relative(root, path).split(/[\\/]/).some(hidden);

/** Whether `real`, a real path, may be browsed under the real root. */
const allowed = (realRoot: string, real: string): boolean => within(realRoot, real) && !throughHidden(realRoot, real);

/**
 * Whether a path that could not be resolved leaves what may be browsed on its way, so it is refused like one that
 * exists there: the nearest part of it that resolves leads out, or a part is a link that leads nowhere. `path` is
 * inside the root by its words, so the walk up ends at the root at the latest.
 */
async function leavesOnTheWay(realRoot: string, path: string): Promise<boolean> {
	for (let at = path; ; at = dirname(at)) {
		const real = await realpath(at).catch(() => null);
		if (real !== null) return !allowed(realRoot, real);
		if (await lstat(at).then(entry => entry.isSymbolicLink(), () => false)) return true;
		if (at === dirname(at)) return true;
	}
}

/** Run `task` over `items`, `AT_ONCE` at a time, answering in the order of `items`. */
async function inBatches<Item, Result>(items: readonly Item[], task: (item: Item) => Promise<Result>): Promise<Result[]> {
	const answers: Result[] = [];
	for (let at = 0; at < items.length; at += AT_ONCE) answers.push(...await Promise.all(items.slice(at, at + AT_ONCE).map(task)));
	return answers;
}

const byName = (one: { name: string }, other: { name: string }): number => {
	const a = one.name.toLowerCase();
	const b = other.name.toLowerCase();
	if (a !== b) return a < b ? -1 : 1;
	return one.name < other.name ? -1 : one.name > other.name ? 1 : 0;
};

export function createHostFolders(options: HostFoldersOptions = {}): HostFolders {
	const root = resolve(options.root ?? homedir());

	async function locate(path: string): Promise<LocatedFolder> {
		let real: string;
		let realRoot: string;
		try {
			realRoot = await realpath(root);
		} catch {
			return refuse("failed", "Timber could not read your home folder.");
		}
		if (badWords(path)) return refuse("outside", OUTSIDE);
		const written = resolve(path);
		const base = [root, realRoot].find(each => within(each, written));
		if (base === undefined || throughHidden(base, written)) return refuse("outside", OUTSIDE);
		try {
			real = await realpath(written);
		} catch (error) {
			if (await leavesOnTheWay(realRoot, written)) return refuse("outside", OUTSIDE);
			const code = (error as NodeJS.ErrnoException).code;
			if (code === "ENOENT" || code === "ENOTDIR") return refuse("missing", MISSING);
			return refuse("failed", "Timber could not read that folder.");
		}
		if (!allowed(realRoot, real)) return refuse("outside", OUTSIDE);
		try {
			if (!(await stat(real)).isDirectory()) return refuse("missing", MISSING);
		} catch {
			return refuse("missing", MISSING);
		}
		return { outcome: "located", path: real, home: real === realRoot };
	}

	async function list({ path }: { path: string | null }): Promise<HostFoldersResult> {
		const located = await locate(path ?? root);
		if (located.outcome !== "located") return located;
		const here = located.path;
		let names;
		try {
			names = await readdir(here, { withFileTypes: true });
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			return refuse("failed", code === "EACCES" || code === "EPERM" ? "Timber is not allowed to read that folder." : "Timber could not read that folder.");
		}
		const candidates = names
			.filter(entry => (entry.isDirectory() || entry.isSymbolicLink()) && !hidden(entry.name))
			.map(entry => ({ name: entry.name, link: entry.isSymbolicLink() }))
			.sort(byName);
		// A link is listed only when the folder it leads to may be browsed too.
		const accepted = await inBatches(candidates, async ({ name, link }) => {
			if (!link) return { name, real: join(here, name) };
			const found = await locate(join(here, name));
			return found.outcome === "located" ? { name, real: found.path } : null;
		});
		const shown = accepted.filter(entry => entry !== null);
		const kept = shown.slice(0, MAX_HOST_FOLDERS);
		const folders = await inBatches(kept, async ({ name, real }): Promise<HostFolderEntry> => {
			try {
				return { name, repository: (await lstat(join(real, ".git"))).isDirectory() };
			} catch {
				return { name, repository: false };
			}
		});
		let realRoot: string;
		try {
			realRoot = await realpath(root);
		} catch {
			return refuse("failed", "Timber could not read your home folder.");
		}
		return { outcome: "listed", path: here, parent: here === realRoot ? null : dirname(here), folders, more: shown.length - kept.length };
	}

	return { locate, list };
}

/**
 * Add the repository at `folder` for the window or a phone alike (issue 914): the folder must be one `folders` lets
 * through, and only its real path is used from then on. Only a primary checkout is added (see
 * `RepositoryList.addPrimary`). `whyNot` is asked right before the save; a phone's add says there why it may not go on,
 * and the window, which needs no permission, leaves it out. The home folder itself is never added, even when it is a repository, as with
 * dotfiles: its hidden folders would then be read as a worktree's files.
 */
export async function addConfinedFolder(folders: Pick<HostFolders, "locate">, list: Pick<RepositoryList, "addPrimary">, folder: string, whyNot: WhyNot = () => null): Promise<AddHostRepositoryResult> {
	const located = await folders.locate(folder);
	if (located.outcome !== "located") return located;
	if (located.home) return { outcome: "not-a-repository", folder };
	return list.addPrimary(located.path, whyNot);
}

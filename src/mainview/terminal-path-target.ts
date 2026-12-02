import type { Worktree } from "../shared/model";
import type { ListedFile, WorktreeFilesResult } from "../shared/worktree-file-list";
import { isCompletePath, worktreeRelativePath } from "../shared/worktree-files";
import { pathInWorktree } from "./file-view-format";

/**
 * Which file a path clicked in a terminal opens (issue 535). Programs print
 * paths relative to where they run, and test runners often print a file's
 * name alone, such as `RegisterTest.php:25`, so a relative path that is not
 * at the top of the worktree is looked for in the shell's current folder,
 * then by its name. Pure but for the lookups it is given, so it is tested
 * without a window.
 */

/** What a terminal path opens: one file, as `openFile` takes it, or a choice between files that end in it. */
export type TerminalPathTarget =
	| { kind: "open"; path: string }
	| { kind: "choose"; files: ListedFile[] };

/** What the resolver asks of the worktree. */
export interface TerminalPathLookups {
	/** Whether something is at this path relative to the worktree. Anything but a sure "nothing is there" counts as there, so the path opens as before. */
	exists(relative: string): Promise<boolean>;
	/** Every file of the worktree, and the ignored ones when asked, which may take Git much longer. */
	listFiles(ignored: boolean): Promise<WorktreeFilesResult>;
}

/**
 * The folder a shell reports through OSC 7 (`file://host/path`, the path
 * percent-encoded), or null when the report is not one. The host is not
 * checked: a folder outside the worktree, as on another machine, is not used.
 */
export function shellFolderOfOsc7(data: string): string | null {
	const match = /^file:\/\/[^/]*(\/.*)$/.exec(data);
	if (!match) return null;
	let path: string;
	try {
		path = decodeURIComponent(match[1]!);
	} catch {
		return null;
	}
	if (path.includes("\0")) return null;
	// Windows: `/C:/code` is the folder `C:/code`.
	return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path;
}

/**
 * The shell's folder relative to the worktree: "" at its top, null when the
 * folder is unknown or outside the worktree.
 */
export function shellFolderInWorktree(worktree: Pick<Worktree, "path" | "canonicalPath">, folder: string | null): string | null {
	if (folder === null || !isCompletePath(folder)) return null;
	const trimmed = (path: string) => path.replace(/[\\/]+$/, "");
	if ([worktree.path, worktree.canonicalPath].some(top => top !== null && trimmed(top) === trimmed(folder))) return "";
	return pathInWorktree(worktree, folder);
}

/**
 * The files whose path is `relative` or ends in `/relative`, so a name
 * alone, or the last folders and the name, find the file. The ones Git
 * does not ignore, when there are any, else the ignored ones, so a copy in
 * `node_modules` or a build folder does not compete with the source.
 */
export function filesEndingIn(files: readonly ListedFile[], relative: string): ListedFile[] {
	const ending = `/${relative}`;
	const found = files.filter(file => file.path === relative || file.path.endsWith(ending));
	const kept = found.filter(file => !file.ignored);
	return kept.length > 0 ? kept : found;
}

/**
 * The files that end in `relative`: among those Git does not ignore, then,
 * when none does, among the ignored ones too, so the slower listing is
 * asked for only then. None when the files could not be listed.
 */
async function filesFound(relative: string, lookups: TerminalPathLookups): Promise<ListedFile[]> {
	for (const ignored of [false, true]) {
		const list = await lookups.listFiles(ignored);
		if (list.outcome !== "listed") return [];
		const found = filesEndingIn(list.files, relative);
		if (found.length > 0) return found;
	}
	return [];
}

/**
 * What a path clicked in a terminal opens. A complete path opens as it
 * always did, by `openFile`'s rules. A relative one opens at the top of the
 * worktree when something is there; else in the shell's current folder
 * (`shellFolder`, from OSC 7, relative to the worktree) when that stays in
 * the worktree and something is there; else the one file of the worktree
 * that ends in it, or a choice when several do. One that steps out of the
 * worktree is never looked for by name. When nothing is found, or the
 * files could not be listed, it opens as written, by `openFile`'s rules, so
 * the File tab says it is missing or outside.
 */
export async function terminalPathTarget(worktree: Pick<Worktree, "path" | "canonicalPath">, path: string, shellFolder: string | null, lookups: TerminalPathLookups): Promise<TerminalPathTarget> {
	const asWritten: TerminalPathTarget = { kind: "open", path };
	if (isCompletePath(path)) return asWritten;
	const relative = pathInWorktree(worktree, path);
	if (relative !== null && await lookups.exists(relative)) return asWritten;
	if (shellFolder !== null && shellFolder !== "") {
		// From the shell's folder, `../README.md` may well stay in the worktree.
		const inFolder = worktreeRelativePath(worktree.path, `${shellFolder}/${path}`);
		if (inFolder !== null && await lookups.exists(inFolder)) return { kind: "open", path: inFolder };
	}
	if (relative === null) return asWritten;
	const found = await filesFound(relative, lookups);
	if (found.length === 0) return asWritten;
	if (found.length === 1) return { kind: "open", path: found[0]!.path };
	return { kind: "choose", files: found };
}

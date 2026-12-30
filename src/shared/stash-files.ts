/**
 * Stashing some files of the Changes view's Uncommitted list (issue 1607):
 * which files go, and the commands. The window, the main process
 * (../bun/stash-files.ts), and the mock engine all decide with these
 * functions, so the dialog shows exactly what runs. Pure, so it is tested
 * without Git.
 *
 * Not `git stash push -- <paths>`: that records everything staged, other
 * files too, and fails on a staged deletion or rename. The main process
 * builds the stash commit itself, saves it with `git stash store`, and only
 * then puts the files back.
 */

import { requestedFilesProblem } from "./change-writes";
import { discardCommand, discardPaths } from "./discard-files";
import { type FileChange, type FileChangeTarget, sameFileChange } from "./file-changes";
import type { GitCommand } from "./index-writes";
import { isNestedRepository } from "./nested-repository";

export interface StashRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** The files picked, as the list showed them. A path goes whole, so more may be stashed (`filesToStash`). */
	files: FileChangeTarget[];
	/** The message as typed, or empty for Git's own "WIP on" line. */
	message: string;
	/** The arguments of each command the window showed (`planStash`). When they would be others now, nothing runs. */
	shown: string[][];
}

export type StashResult =
	/** The files are in a new stash and are put back. */
	| { outcome: "written"; command: string }
	/** Nothing ran. */
	| { outcome: "refused"; message: string }
	/** Git failed before the stash was saved, so nothing changed. */
	| { outcome: "failed"; command: string; message: string }
	/** The changes are in a stash, or may be, and some files may not be put back. Asking again could stash them twice. */
	| { outcome: "saved-not-cleared"; command: string; message: string };

/** What ends a refused stash. */
export const NOT_STASHED = "Nothing was stashed.";

/** Said for a request that cannot be read at all. */
export function stashRequestReadable(request: unknown): request is StashRequest {
	const { repository, worktree, files, message, shown } = (request ?? {}) as Partial<StashRequest>;
	const words = (command: unknown) => Array.isArray(command) && command.every(word => typeof word === "string");
	return typeof repository === "string" && typeof worktree === "string" && Array.isArray(files) && typeof message === "string" && Array.isArray(shown) && shown.every(words);
}

/** Stands for the hash of the stash commit, which there is none of until it runs. */
export const NEW_STASH = "<new stash>";

/** The branch as Git's stash lines name it. */
export const stashBranch = (worktree: { branch: string | null }) => worktree.branch ?? "(no branch)";

/** The typed message on one line. */
export const typedStashMessage = (message: string) => message.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** The stash's line: the typed message, or `commit` (its short hash and subject) as Git writes it without one. */
export function stashLine(message: string, branch: string, commit: string): string {
	const typed = typedStashMessage(message);
	return typed === "" ? `WIP on ${branch}: ${commit}` : `On ${branch}: ${typed}`;
}

/** What stands for the last commit in the line shown, when no message is typed: only the main process reads its subject. */
export const LAST_COMMIT = "<last commit>";

/** Why nothing of this worktree can be stashed now, or null. */
export function whyNoStash(listed: readonly Pick<FileChange, "area">[], hasCommit: boolean): string | null {
	if (listed.some(file => file.area === "conflicted")) return "Git cannot stash while a file is in conflict. Resolve the conflicts first.";
	return hasCommit ? null : "Git cannot stash before the first commit.";
}

/** The paths a listed change is about: a rename's old path too. A copy's source did not change, so it is not one. */
const pathsOf = (file: FileChange) => (file.previousPath === null || file.kind === "copied" ? [file.path] : [file.previousPath, file.path]);

/** Whether `path` is one of `folders`, or in one. */
const isWithin = (path: string, folders: ReadonlySet<string>) => path.split("/").some((_, at, parts) => folders.has(parts.slice(0, at + 1).join("/")));

/**
 * The listed changes that go into a stash of `picked`: every one that shares
 * a path with a picked one, in any group, and so on, since a stash takes a
 * path whole. A tracked path goes with what is listed beneath it, where a
 * file took a folder's place: `git restore` of the file would undo those
 * changes too. Never a nested repository.
 */
export function filesToStash(picked: readonly FileChangeTarget[], listed: readonly FileChange[]): FileChange[] {
	const stashable = listed.filter(file => !isNestedRepository(file));
	const paths = new Set(stashable.filter(file => picked.some(one => sameFileChange(file, one))).flatMap(pathsOf));
	for (;;) {
		const tracked = new Set(stashable.filter(file => file.area !== "untracked" && pathsOf(file).some(path => paths.has(path))).flatMap(pathsOf));
		const files = stashable.filter(file => pathsOf(file).some(path => paths.has(path) || isWithin(path, tracked)));
		const before = paths.size;
		for (const path of files.flatMap(pathsOf)) paths.add(path);
		if (paths.size === before) return files;
	}
}

/** The paths with both staged and unstaged changes: both go. */
export function stagedAndUnstaged(files: readonly Pick<FileChange, "area" | "path">[]): string[] {
	const unstaged = new Set(files.filter(file => file.area === "unstaged").map(file => file.path));
	return files.filter(file => file.area === "staged" && unstaged.has(file.path)).map(file => file.path);
}

export interface StashPlan {
	/** The changes that go. */
	files: FileChange[];
	/** The paths Git tracks, in HEAD or the index: the stash's own trees record them. */
	tracked: string[];
	/** The paths only on disk: the stash's third parent records them. */
	untracked: string[];
	/** The commands that change the repository, in order: save the stash, then put the files back. `NEW_STASH` stands for its hash. */
	commands: GitCommand[];
}

export type StashDecision = { ok: true; plan: StashPlan } | { ok: false; message: string };

/** The commands that put the files back, or why they do not fit one command. */
function clearing(tracked: readonly FileChangeTarget[], untracked: readonly string[]): { ok: true; commands: GitCommand[] } | { ok: false; message: string } {
	const commands: GitCommand[] = [];
	const groups = [tracked, untracked.map(path => ({ area: "untracked" as const, path, previousPath: null }))];
	for (const group of groups.filter(files => files.length > 0)) {
		const planned = discardCommand(group, true);
		if (!planned.ok) return { ok: false, message: "These untracked files are too many for one command. Select fewer and stash those." };
		commands.push(planned.command);
	}
	return { ok: true, commands };
}

/** The stash of `files`, as `filesToStash` gives them, with `line` as its message. */
export function planStash(files: FileChange[], line: string): StashDecision {
	if (files.length === 0) return { ok: false, message: "No file was named." };
	const tracked = files.filter(file => file.area !== "untracked").map(file => ({ area: "staged" as const, path: file.path, previousPath: file.kind === "copied" ? null : file.previousPath }));
	const trackedPaths = discardPaths(tracked);
	const untracked = files.filter(file => file.area === "untracked" && !trackedPaths.includes(file.path)).map(file => file.path);
	// Status read a name as other bytes than it has: Git would not find it.
	const unreadable = [...trackedPaths, ...untracked].find(path => path.includes("\uFFFD"));
	if (unreadable !== undefined) return { ok: false, message: `${unreadable} has a name that is not UTF-8. Stash it in a terminal.` };
	const cleared = clearing(tracked, untracked);
	if (!cleared.ok) return cleared;
	const store = { args: ["stash", "store", "-m", line, NEW_STASH], input: null };
	return { ok: true, plan: { files, tracked: trackedPaths, untracked, commands: [store, ...cleared.commands] } };
}

/** The Uncommitted list a stash is decided against, as Git reports it now. */
export interface StashListing {
	files: readonly FileChange[];
	truncated: boolean;
	hasCommit: boolean;
}

/** Why the picked files cannot be stashed from this listing, or null. */
function pickProblem(picked: readonly FileChangeTarget[], listing: StashListing): string | null {
	const problem = requestedFilesProblem(picked);
	if (problem !== null) return problem;
	if (listing.truncated) return "The status of this worktree is too long to read whole.";
	const blocked = whyNoStash(listing.files, listing.hasCommit);
	if (blocked !== null) return blocked;
	const gone = picked.find(one => isNestedRepository(one) || !listing.files.some(file => sameFileChange(file, one)));
	return gone === undefined ? null : `${gone.path} is no longer a change that can be stashed in this worktree.`;
}

/**
 * What the main process and the mock decide for a request, from the list as
 * it is now: the plan with the line shown, or why nothing may run. The
 * commands shown must be the request's, word for word.
 */
export function decideStash(request: Pick<StashRequest, "files" | "message" | "shown">, listing: StashListing, branch: string): StashDecision {
	const refuse = (message: string): StashDecision => ({ ok: false, message: `${message} ${NOT_STASHED}` });
	const problem = request.message.includes("\0") ? "The message holds a character Git cannot take." : pickProblem(request.files, listing);
	if (problem !== null) return refuse(problem);
	const decided = planStash(filesToStash(request.files, listing.files), stashLine(request.message, branch, LAST_COMMIT));
	if (!decided.ok) return refuse(decided.message);
	const same = JSON.stringify(decided.plan.commands.map(command => command.args)) === JSON.stringify(request.shown);
	return same ? decided : refuse("The commands are now others than the ones shown. Look at the list again.");
}

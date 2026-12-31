/**
 * Pop, Apply, and Drop of a row of the Changes view's Stashes section (issue
 * 1608): the commands, what refuses them, and what is said of how they ended.
 * The window, the main process (../bun/stash-actions.ts), and the mock engine
 * use these, so the dialog shows what runs. Pure, so it is tested without Git.
 *
 * Every worktree of a repository shares its stashes, and `stash@{0}` moves
 * whenever any of them stashes, so a stash is named by its place and its
 * commit hash, and nothing runs unless the two still agree.
 *
 * Pop is not `git stash pop`: the stash is applied by its hash, which cannot
 * apply another one, and dropped only once everything came back.
 */

import { type GitCommand, describeGitCommand } from "./index-writes";

export const STASH_ACTIONS = ["pop", "apply", "drop"] as const;
export type StashAction = typeof STASH_ACTIONS[number];

/** One stash of the list: its place, as in `stash@{0}`, and its commit. */
export interface StashRef {
	index: number;
	hash: string;
}

export interface StashActionRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. Apply and Pop change its files. */
	worktree: string;
	action: StashAction;
	stash: StashRef;
	/** The arguments of every command the window showed (`planStashAction`). When they would be others now, nothing runs. */
	shown: string[][];
}

export type StashActionResult =
	/** It ran. `note` says what did not happen as asked, such as a stash Pop kept, or is null. */
	| { outcome: "done"; command: string; note: string | null }
	/** Applying stopped on conflicts. The stash is kept. */
	| { outcome: "conflicts"; command: string; message: string }
	/** Nothing ran. */
	| { outcome: "refused"; message: string }
	/** Git did not do it. The message says whether anything changed. `unsure` says it may have done all or part of it. */
	| { outcome: "failed"; command: string; message: string; unsure?: true };

/** What ends a refusal. */
export const NOTHING_CHANGED = "Nothing was changed.";

/** A stash's commit hash, whole. */
const HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** Whether a request can be read at all: it comes over the bridge. */
export function stashActionReadable(request: unknown): request is StashActionRequest {
	const { repository, worktree, action, stash, shown } = (request ?? {}) as Partial<StashActionRequest>;
	const words = (command: unknown) => Array.isArray(command) && command.every(word => typeof word === "string");
	return typeof repository === "string" && typeof worktree === "string" && (STASH_ACTIONS as readonly unknown[]).includes(action)
		&& typeof stash === "object" && stash !== null && Number.isInteger(stash.index) && stash.index >= 0 && typeof stash.hash === "string" && HASH.test(stash.hash)
		&& Array.isArray(shown) && shown.every(words);
}

export const stashName = (index: number) => `stash@{${index}}`;

/** Apply one stash by its hash, with what was staged staged again (`index`), or all of it as changes of the files. */
export const applyCommand = (hash: string, index: boolean): GitCommand => ({ args: ["stash", "apply", ...(index ? ["--index"] : []), hash], input: null });

export const dropCommand = (index: number): GitCommand => ({ args: ["stash", "drop", stashName(index)], input: null });

/**
 * The commands an action shows: what it runs, in order, and the plain apply
 * that takes the place of the `--index` one when what was staged cannot come
 * back staged.
 */
export function planStashAction(action: StashAction, { index, hash }: StashRef): { commands: GitCommand[]; instead: GitCommand | null } {
	if (action === "drop") return { commands: [dropCommand(index)], instead: null };
	const apply = applyCommand(hash, true);
	return { commands: action === "apply" ? [apply] : [apply, dropCommand(index)], instead: applyCommand(hash, false) };
}

/** What a request carries as `shown`: every command that may run. */
export function shownStashCommands(action: StashAction, stash: StashRef): string[][] {
	const { commands, instead } = planStashAction(action, stash);
	return [...commands, ...(instead === null ? [] : [instead])].map(command => command.args);
}

export const describeStashCommands = (commands: readonly GitCommand[]) => commands.map(describeGitCommand).join("\n");

/** What the repository and the worktree are like just before an action. */
export interface StashActionListing {
	/** The stashes' hashes, `stash@{0}` first. */
	hashes: readonly string[];
	/** Whether a file of the worktree is in conflict. */
	conflicted: boolean;
}

/** Why the action may not run now, or null. */
export function stashActionProblem(request: StashActionRequest, { hashes, conflicted }: StashActionListing): string | null {
	const refuse = (message: string) => `${message} ${NOTHING_CHANGED}`;
	const { action, stash } = request;
	if (hashes[stash.index] !== stash.hash) return refuse(`The stash list has moved: ${stashName(stash.index)} is not the stash you chose.`);
	if (action !== "drop" && conflicted) return refuse("Git cannot apply a stash while a file is in conflict. Resolve the conflicts first.");
	const same = JSON.stringify(shownStashCommands(action, stash)) === JSON.stringify(request.shown);
	return same ? null : refuse("The commands are now others than the ones shown. Look at the list again.");
}

export const STAGED_NOT_BACK = "Not all staged changes came back staged.";
export const KEPT = "The stash is kept. Drop it once you are satisfied with what came back.";
export const LIST_MOVED_AFTER = "The changes were applied. The stash list moved meanwhile, so nothing was dropped: the stash is kept.";

/** Said when applying stopped on conflicts. `staged` says the stash had staged changes that did not all come back. */
export function conflictsMessage(paths: readonly string[], staged: boolean): string {
	const files = paths.length === 1 ? paths[0]! : `${paths.length} files`;
	return [
		`Applying the stash stopped on conflicts in ${files}. The stash is kept.`,
		"Resolve them under Merge conflicts in Uncommitted.",
		...(staged ? [STAGED_NOT_BACK] : []),
	].join(" ");
}

/** A stash's line as its branch and its message. A line Git did not word has no branch. */
export function stashParts(line: string): { branch: string | null; message: string } {
	// A branch name has no colon.
	const found = /^(WIP on|On) ([^:]+): ([\s\S]*)$/.exec(line);
	if (!found) return { branch: null, message: line };
	const [, kind, branch = "", rest = ""] = found;
	return { branch, message: kind === "On" ? rest : `WIP: ${rest}` };
}

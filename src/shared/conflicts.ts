/**
 * Resolving merge conflicts by taking one side, and finishing or aborting the
 * merge or rebase that stopped on them (issue 817): the commands, what each
 * side is, and whether either may run. Pure, so what is shown is exactly what
 * the main process runs, and the mock engine decides as it does.
 *
 * The commands are Git's own, as Timber tells people to finish a rebase it
 * left paused. Timber has no command for either.
 */

import { INCOMPLETE_REQUEST, requestedFilesProblem, writeRequestReadable } from "./change-writes";
import type { GitOperation } from "./commit-staged";
import type { FileChange } from "./file-changes";
import { type GitCommand, type GitWriteResult, describeGitCommand, sameArguments, shownChangedMessage } from "./index-writes";

export const CONFLICT_SIDES = ["ours", "theirs"] as const;
/** Git's own words: "ours" is what HEAD has, which during a rebase is the base and not the branch. */
export type ConflictSide = (typeof CONFLICT_SIDES)[number];

/** Which sides of a conflict have the file, and whether it is a submodule on either. */
export interface ConflictSides {
	ours: boolean;
	theirs: boolean;
	submodule: boolean;
}

/** Ends every refused choice of a side. */
export const NOT_RESOLVED = "Nothing was resolved.";

/** Ask to resolve one conflicted file of a worktree with one side of it. */
export interface ResolveConflictRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	path: string;
	side: ConflictSide;
	/** The listed file's `version`. When the conflict or the file on disk is another now, nothing runs. */
	version: string;
	/** The arguments of each command, as shown, in order. When the commands would be others now, nothing runs. */
	shown: string[][];
}

export type ResolveConflictResult = GitWriteResult;

export type ResolvePlan = { ok: true; commands: GitCommand[] } | { ok: false; message: string };

/**
 * The commands that resolve a conflicted file with one side of it: `git
 * checkout --ours -- <path>` (or `--theirs`) puts that side on disk and `git
 * add -- <path>` marks it resolved. A side that deleted the file has none to
 * put there, so it is `git rm -- <path>`. A submodule is refused, since
 * `checkout` does not move it and `add` would stage whatever it is at.
 */
export function resolveCommands(file: Pick<FileChange, "path" | "conflict">, side: ConflictSide): ResolvePlan {
	const { conflict, path } = file;
	if (conflict === undefined) return { ok: false, message: `${path} has no merge conflict.` };
	if (conflict.submodule) return { ok: false, message: `${path} is a submodule. Resolve it in a terminal.` };
	if (!conflict[side]) return { ok: true, commands: [{ args: ["rm", "--", path], input: null }] };
	return { ok: true, commands: [{ args: ["checkout", `--${side}`, "--", path], input: null }, { args: ["add", "--", path], input: null }] };
}

/** Whether a request to resolve can be read at all: only text becomes an argument, since it comes over a bridge. */
export function resolveRequestReadable(request: ResolveConflictRequest): boolean {
	const { shown, path, side, version } = (request ?? {}) as Partial<Record<keyof ResolveConflictRequest, unknown>>;
	return Array.isArray(shown) && shown.length > 0 && shown.every(words => writeRequestReadable({ ...request, shown: words }))
		&& typeof path === "string" && typeof version === "string" && (CONFLICT_SIDES as readonly unknown[]).includes(side);
}

/**
 * The commands to run for a request, from `file`, the conflict as Git lists
 * it now with its version, or undefined when it lists none at that path.
 */
export function planResolve(request: ResolveConflictRequest, file: FileChange | undefined): ResolvePlan {
	const refuse = (message: string): ResolvePlan => ({ ok: false, message: `${message} ${NOT_RESOLVED}` });
	if (!resolveRequestReadable(request)) return refuse(INCOMPLETE_REQUEST);
	const problem = requestedFilesProblem([{ area: "conflicted", path: request.path, previousPath: null }]);
	if (problem !== null) return refuse(problem);
	if (file === undefined || file.area !== "conflicted") return refuse(`${request.path} is no longer in conflict in this worktree.`);
	if (file.version !== request.version) return refuse(`${file.path} changed since it was shown. Look at it again.`);
	const planned = resolveCommands(file, request.side);
	if (!planned.ok) return refuse(planned.message);
	const { commands } = planned;
	if (commands.length !== request.shown.length || !commands.every((command, index) => sameArguments(command.args, request.shown[index]!))) {
		return { ok: false, message: shownChangedMessage(commands.map(describeGitCommand).join(", then "), NOT_RESOLVED) };
	}
	return planned;
}

/** What each side is while an operation is in progress, or with none, as after a stash that did not apply cleanly. */
const SIDE_WORDS: Record<GitOperation | "none", Record<ConflictSide, string>> = {
	// A rebase replays the branch's commits on the base, so Git's "ours" is the base.
	"rebase": { ours: "the base this branch is rebased onto", theirs: "this branch's own commit" },
	"merge": { ours: "this branch", theirs: "the branch being merged in" },
	"cherry-pick": { ours: "this branch", theirs: "the commit being picked" },
	"revert": { ours: "this branch", theirs: "the file from before the reverted commit" },
	"none": { ours: "this branch", theirs: "the changes being applied, such as a stash" },
};

/** What a side is, in words, such as "this branch's own commit". */
export const sideWords = (operation: GitOperation | null, side: ConflictSide): string => SIDE_WORDS[operation ?? "none"][side];

/** The line over the conflicts that says what Ours and Theirs are. */
export const describeSides = (operation: GitOperation | null): string => `Ours is ${sideWords(operation, "ours")}. Theirs is ${sideWords(operation, "theirs")}.`;

export const FINISH_ACTIONS = ["continue", "abort"] as const;
export type FinishAction = (typeof FINISH_ACTIONS)[number];

/** Ends every refused Continue or Abort. */
export const NOT_FINISHED: Record<FinishAction, string> = { continue: "Nothing was continued.", abort: "Nothing was aborted." };

/** Ask to continue or abort the operation in progress in a worktree. */
export interface FinishOperationRequest {
	repository: string;
	worktree: string;
	/** The operation that was shown. When another is in progress, nothing runs. */
	operation: GitOperation;
	action: FinishAction;
	/** The arguments that were shown (`finishArguments`). */
	shown: string[];
}

export type FinishOperationResult =
	/** The operation is over: continued to its end, or aborted. */
	| { outcome: "finished"; command: string }
	/** Git went on and stopped again, as a rebase does at a later commit. `conflicts` is how many files conflict now. */
	| { outcome: "stopped"; command: string; conflicts: number; message: string }
	/** Nothing ran. */
	| { outcome: "refused"; message: string }
	/** Git failed. The operation is where it was, such as when a hook failed, or `message` says that none is in progress now. `message` is what Git and the hooks printed. */
	| { outcome: "failed"; command: string; message: string };

const OPERATIONS: readonly GitOperation[] = ["merge", "rebase", "cherry-pick", "revert"];
export const isGitOperation = (value: unknown): value is GitOperation => (OPERATIONS as readonly unknown[]).includes(value);

/** `git rebase --continue`, `git merge --abort`, and so on. Git runs with an editor that does nothing, so each commit keeps its message, except lines that start with `#`, which Git takes as comments. */
export const finishArguments = (operation: GitOperation, action: FinishAction): string[] => [operation, `--${action}`];

/** Makes Git take a commit's message as it is and open no editor: ":" is Git's own name for an editor that does nothing. */
export const NO_EDITOR = { GIT_EDITOR: ":" };

/** Where the operation stands now, as Git says. */
export interface OperationState {
	operation: GitOperation | null;
	/** How many files are in conflict. */
	conflicts: number;
	/** Whether the status was too long to read whole: then Continue does not run. */
	truncated: boolean;
}

/** The command to continue or abort, or why nothing may run. Continue waits until no file is in conflict. */
export function planFinish(request: FinishOperationRequest, state: OperationState): { ok: true; command: GitCommand } | { ok: false; message: string } {
	const { operation, action } = (request ?? {}) as Partial<FinishOperationRequest>;
	if (!isGitOperation(operation) || !(FINISH_ACTIONS as readonly unknown[]).includes(action)) return { ok: false, message: `${INCOMPLETE_REQUEST} Nothing was run.` };
	const refuse = (message: string) => ({ ok: false as const, message: `${message} ${NOT_FINISHED[action!]}` });
	if (state.operation !== operation) return refuse(`No ${operation} is in progress in this worktree.`);
	if (action === "continue" && state.truncated) return refuse("The status of this worktree is too long to read whole.");
	if (action === "continue" && state.conflicts > 0) return refuse(`${state.conflicts === 1 ? "1 file is" : `${state.conflicts} files are`} still in conflict.`);
	return { ok: true, command: { args: finishArguments(operation, action!), input: null } };
}

/** How Continue or Abort ended, from how Git ended and where the operation stands after it. An Abort that failed never went on, so it is a failure whatever is still in conflict. */
export function settleFinish(action: FinishAction, ran: Exclude<GitWriteResult, { outcome: "refused" }>, after: OperationState): FinishOperationResult {
	const { command } = ran;
	// Git can fail and still leave no operation, as a cherry-pick of several commits does when it cannot start the next one.
	if (after.operation === null) return ran.outcome === "failed" ? { ...ran, message: `${ran.message}\nGit stopped with this error, and nothing is in progress now. Look at the branch on the desktop.` } : { outcome: "finished", command };
	if (action === "abort" && ran.outcome === "failed") return ran;
	if (ran.outcome === "written" || after.conflicts > 0) return { outcome: "stopped", command, conflicts: after.conflicts, message: ran.outcome === "failed" ? ran.message : "" };
	return ran;
}

import {
	type ConflictSide, type FinishAction, type FinishOperationRequest, type FinishOperationResult, type ResolveConflictRequest,
	finishArguments, planFinish, resolveCommands, sideWords,
} from "./conflicts";
import type { GitOperation } from "./commit-staged";
import type { FileChange } from "./file-changes";
import { describeGitCommand } from "./index-writes";

/**
 * What the window and the phone say about merge conflicts (issues 817 and
 * 1416), as pure functions: what each action's question says, shows, and
 * sends, where the merge or rebase stands, and what to say once it worked.
 * Every command comes from ./conflicts.ts, and the main process decides
 * whether it runs.
 */

/** The worktree an action is for: the repository's primary checkout and the worktree's registered path. */
export interface ConflictPlace {
	repository: string;
	worktree: string;
}

/** A question for one action: what it says, the commands it shows, and the request it sends. */
export interface ConflictSheet {
	name: string;
	title: string;
	notes: string[];
	commands: string[];
	/** Why it cannot run, or null. */
	blocker: string | null;
	/** The button's word. */
	label: string;
	/** Whether it throws work away as a whole, so its button is in the error color. */
	danger: boolean;
	action: { kind: "resolve"; request: ResolveConflictRequest } | { kind: "finish"; request: FinishOperationRequest };
}

const SIDE_LABELS: Record<ConflictSide, string> = { ours: "Ours", theirs: "Theirs" };
export const sideLabel = (side: ConflictSide) => SIDE_LABELS[side];

/** The question before one side of a conflicted file is kept. */
export function resolveSheet(place: ConflictPlace, operation: GitOperation | null, file: FileChange, side: ConflictSide): ConflictSheet {
	const planned = resolveCommands(file, side);
	const commands = planned.ok ? planned.commands : [];
	const kept = file.conflict?.[side] === false
		? `${SIDE_LABELS[side]} is ${sideWords(operation, side)}. It has no file here, so the file is deleted.`
		: `${SIDE_LABELS[side]} is ${sideWords(operation, side)}. The whole file becomes that version.`;
	return {
		name: "resolve-conflict",
		title: `Keep ${side}: ${file.path}`,
		notes: planned.ok ? [kept, "Anything already edited in this file to resolve it by hand is lost."] : [],
		commands: commands.map(describeGitCommand),
		blocker: planned.ok ? null : planned.message,
		label: `Keep ${side}`,
		danger: false,
		action: { kind: "resolve", request: { ...place, path: file.path, side, version: file.version, shown: commands.map(command => [...command.args]) } },
	};
}

/** What Abort throws away. A merge, cherry-pick, or revert that is aborted keeps unstaged edits to other files, never staged ones. */
function describeAbortLoss(operation: GitOperation): string {
	const others = operation === "rebase"
		? " So is every other uncommitted change to a file Git tracks."
		: " So is every other staged change, and a file that was added with it is deleted.";
	return `The branch goes back to where it was before the ${operation}. Every conflict you resolved is lost.${others}`;
}

/** The question before the operation in progress is continued or aborted. */
export function finishSheet(place: ConflictPlace, operation: GitOperation, action: FinishAction): ConflictSheet {
	const shown = finishArguments(operation, action);
	const going = operation === "merge"
		? "The merge is committed with what is staged."
		: `The ${operation} goes on with what is staged. It can stop again at a later commit.`;
	return {
		name: `${action}-operation`,
		title: `${action === "continue" ? "Continue" : "Abort"} the ${operation}`,
		notes: action === "continue"
			? [going, "No editor opens: commits keep their message, except lines that start with #, which Git takes as comments. Hooks run."]
			: [describeAbortLoss(operation)],
		commands: [describeGitCommand({ args: shown, input: null })],
		blocker: null,
		label: action === "continue" ? "Continue" : `Abort ${operation}`,
		danger: action === "abort",
		action: { kind: "finish", request: { ...place, operation, action, shown } },
	};
}

/** Where the operation in progress stands, for the bar over the list. */
export interface FinishState {
	operation: GitOperation;
	text: string;
	/** Whether Continue and Abort are offered: no file is in conflict. */
	ready: boolean;
}

/** As much of the list of changes as says where an operation stands. `files` is every listed file, never a filtered part. */
export interface ConflictList {
	operation: GitOperation | null;
	files: readonly Pick<FileChange, "area">[];
	/** Whether the list was cut off. */
	more: boolean;
}

const filesInConflict = (count: number) => `${count} ${count === 1 ? "file" : "files"} in conflict`;

/** Null while no merge or rebase is in progress. A cut-off list cannot show that no conflict is left; `elsewhere` says where to finish then. */
export function finishState({ operation, files, more }: ConflictList, elsewhere: string): FinishState | null {
	if (operation === null) return null;
	const conflicts = files.filter(file => file.area === "conflicted").length;
	const started = `A ${operation} is in progress`;
	// The main process's own decision, which it takes again when Continue is pressed.
	const ready = planFinish({ repository: "", worktree: "", operation, action: "continue", shown: finishArguments(operation, "continue") }, { operation, conflicts, truncated: more }).ok;
	if (ready) return { operation, ready, text: `${started}, and no file is in conflict.` };
	if (conflicts > 0) return { operation, ready, text: `${started}, with ${filesInConflict(conflicts)}. Resolve each, then continue or abort.` };
	return { operation, ready, text: `${started}, and too many files changed to show whether a conflict is left. Finish it ${elsewhere}.` };
}

/** What to say once a side was kept. */
export const describeResolved = ({ path, side }: ResolveConflictRequest) => `Kept ${side} in ${path}.`;

const PAST: Record<FinishAction, string> = { continue: "finished", abort: "aborted" };

/** What to say once Continue or Abort ran: the operation is over, or went on and stopped again. */
export function describeFinished({ operation, action }: FinishOperationRequest, result: Extract<FinishOperationResult, { outcome: "finished" | "stopped" }>): string {
	if (result.outcome === "finished") return `The ${operation} is ${PAST[action]}.`;
	return result.conflicts > 0 ? `The ${operation} went on and stopped again, with ${filesInConflict(result.conflicts)}.` : `The ${operation} went on and stopped again.`;
}

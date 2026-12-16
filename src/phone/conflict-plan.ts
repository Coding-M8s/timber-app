import {
	type ConflictSide, type FinishAction, type FinishOperationRequest, type FinishOperationResult, type ResolveConflictRequest, type ResolveConflictResult,
	finishArguments, planFinish, resolveCommands, sideWords,
} from "../shared/conflicts";
import type { GitOperation } from "../shared/commit-staged";
import { messageOf } from "../shared/error-message";
import type { FileChange } from "../shared/file-changes";
import { describeGitCommand } from "../shared/index-writes";
import type { PhoneEngine } from "../shared/phone/methods";
import type { ActionOutcome } from "./action-plan";
import type { CommitPlace, ReadChanges } from "./commit-plan";

/**
 * Merge conflicts on the phone's Changes tab (issue 817), as pure functions:
 * what each sheet says, shows, and sends, and where the merge or rebase
 * stands. Every command comes from the desktop's own builders in
 * ../shared/conflicts.ts, and the desktop decides whether it runs.
 */

/** A sheet for one action: what it says, the commands it shows, and the request it sends. */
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

/** The sheet that keeps one side of a conflicted file. */
export function resolveSheet(place: CommitPlace, operation: GitOperation | null, file: FileChange, side: ConflictSide): ConflictSheet {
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

/** The sheet that continues or aborts the operation in progress. */
export function finishSheet(place: CommitPlace, operation: GitOperation, action: FinishAction): ConflictSheet {
	const shown = finishArguments(operation, action);
	const going = operation === "rebase" || operation === "cherry-pick" || operation === "revert"
		? `The ${operation} goes on with what is staged. It can stop again at a later commit.`
		: "The merge is committed with what is staged.";
	return {
		name: `${action}-operation`,
		title: `${action === "continue" ? "Continue" : "Abort"} the ${operation}`,
		notes: action === "continue"
			? [going, "No editor opens: commits keep their message, except lines that start with #, which Git takes as comments. Hooks run as on the desktop."]
			: [`The branch goes back to where it was before the ${operation}. Every conflict you resolved is lost.${operation === "rebase" ? " So is every other uncommitted change to a file Git tracks." : ""}`],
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

const filesInConflict = (count: number) => `${count} ${count === 1 ? "file" : "files"} in conflict`;

/** Null while no merge or rebase is in progress. A cut-off list cannot show that no conflict is left. */
export function finishState(read: ReadChanges): FinishState | null {
	const { operation } = read;
	if (operation === null) return null;
	const conflicts = read.files.filter(file => file.area === "conflicted").length;
	const started = `A ${operation} is in progress`;
	// The desktop's own decision, which it takes again when Continue is pressed.
	const ready = planFinish({ repository: "", worktree: "", operation, action: "continue", shown: finishArguments(operation, "continue") }, { operation, conflicts, truncated: read.more }).ok;
	if (ready) return { operation, ready, text: `${started}, and no file is in conflict.` };
	if (conflicts > 0) return { operation, ready, text: `${started}, with ${filesInConflict(conflicts)}. Choose a side for each, then continue or abort.` };
	return { operation, ready, text: `${started}, and too many files changed to show whether a conflict is left. Finish it on the desktop.` };
}

/** How a sheet's action ended: closed with a line over the list, or kept open with why it did not work. */
export type ConflictRun = { done: true; note: string } | { done: false; outcome: ActionOutcome };

const stopped = (tone: "refused" | "failed", text: string): ConflictRun => ({ done: false, outcome: { tone, title: null, text, files: [], link: null, shell: false } });

const PAST: Record<FinishAction, string> = { continue: "finished", abort: "aborted" };

function finishRun({ operation, action }: FinishOperationRequest, result: FinishOperationResult): ConflictRun {
	if (result.outcome === "refused" || result.outcome === "failed") return stopped(result.outcome, result.message);
	if (result.outcome === "finished") return { done: true, note: `The ${operation} is ${PAST[action]}.` };
	return { done: true, note: result.conflicts > 0 ? `The ${operation} went on and stopped again, with ${filesInConflict(result.conflicts)}.` : `The ${operation} went on and stopped again.` };
}

function resolveRun({ path, side }: ResolveConflictRequest, result: ResolveConflictResult): ConflictRun {
	return result.outcome === "written" ? { done: true, note: `Kept ${side} in ${path}.` } : stopped(result.outcome, result.message);
}

/** Runs a sheet's action on the desktop and says how it ended. An error, such as no answer, is a failure in its own words. */
export async function runConflict(engine: Pick<PhoneEngine, "resolveConflict" | "finishOperation">, { action }: ConflictSheet): Promise<ConflictRun> {
	try {
		return action.kind === "resolve"
			? resolveRun(action.request, await engine.resolveConflict(action.request))
			: finishRun(action.request, await engine.finishOperation(action.request));
	} catch (error) {
		return stopped("failed", messageOf(error));
	}
}

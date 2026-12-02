import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitRequest, type CommitState, commitBlocker } from "../shared/commit-staged";
import type { FileChange, FileChangeTarget, FileChangesResult } from "../shared/file-changes";
import { type GitCommand, type IndexWriteRequest, describeGitCommand, indexActionOf, indexCommand } from "../shared/index-writes";
import { messageOf } from "../shared/error-message";
import type { Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { MAX_MESSAGE_BYTES } from "../shared/phone/protocol";
import { confirmsPull, type PullConfirmSetting } from "../shared/pull-confirm-setting";
import { type SyncActionKind, type SyncActionRequest, type SyncActionResult, SYNC_ACTION_KINDS, actionTargetOf, describeSyncStep, isPublishable, syncActionApplies, syncActionSteps } from "../shared/sync-actions";
import { AREA_TITLES, fileKey, groupFileChanges } from "../mainview/changes-format";
import { worktreeLabel } from "../mainview/format";
import { describeSyncRefusalNote, presentPublishResult, presentSyncResult } from "../mainview/sync-action-format";

/**
 * The phone's Commit screen and its Pull and Push sheets (issue 454), as pure
 * functions. Every command and request comes from the desktop's own builders
 * (`indexCommand`, `COMMIT_ARGUMENTS`, `syncActionSteps`), so the phone shows
 * and sends exactly what the window would for the same files and branch. No
 * command text is written here.
 */

/** The Uncommitted list as it was read: what the Commit screen needs of it. */
export type ReadChanges = Extract<FileChangesResult, { outcome: "read" }>;

/** One row of the Commit screen: one entry of the Changes list, so a file staged in part has a row in each group. */
export interface CommitRow {
	key: string;
	file: FileChange;
	/** Whether the file is staged now, which is how its box starts. */
	staged: boolean;
	/** The group it is in, as the Changes tab titles it. */
	group: string;
}

/** The rows, in the Changes tab's order. Base's "Changed" entries take no box, so they are left out. */
export function commitRows(files: readonly FileChange[]): CommitRow[] {
	return groupFileChanges(files).flatMap(group => group.files
		.filter(file => indexActionOf(file.area) !== null)
		.map(file => ({ key: fileKey(file), file, staged: file.area === "staged", group: AREA_TITLES[file.area] })));
}

/** Whether a row's box is on: as the index is, unless it was ticked since. */
export const isTicked = (row: CommitRow, toggled: ReadonlySet<string>) => row.staged !== toggled.has(row.key);

/** The same set with `key` ticked the other way. */
export function toggle(toggled: ReadonlySet<string>, key: string): Set<string> {
	const next = new Set(toggled);
	if (!next.delete(key)) next.add(key);
	return next;
}

const targetOf = (file: FileChange): FileChangeTarget => ({ area: file.area, path: file.path, previousPath: file.previousPath });

/** One index write as it is shown and sent. */
export interface IndexStep {
	command: GitCommand;
	request: IndexWriteRequest;
}

/** Everything the Commit button would do, in order, and whether it may. */
export interface CommitPlan {
	/** Boxes turned on: `git add`. Null when none. */
	stage: IndexStep | null;
	/** Boxes turned off: `git restore --staged`, or `git rm --cached` before the first commit. Null when none. */
	unstage: IndexStep | null;
	commit: CommitRequest;
	/** Each command as the desktop shows it, in the order they run. */
	commands: string[];
	/** Why Commit may not run, from the desktop's own `commitBlocker`, or null. */
	blocker: string | null;
}

/** Where the commands run: the repository's primary checkout and the worktree's registered path. */
export interface CommitPlace {
	repository: string;
	worktree: string;
}

function indexStep(place: CommitPlace, action: "stage" | "unstage", files: readonly FileChange[], hasCommit: boolean): IndexStep | null {
	if (files.length === 0) return null;
	const targets = files.map(targetOf);
	const command = indexCommand(action, targets, hasCommit);
	return { command, request: { ...place, files: targets, shown: [...command.args] } };
}

/**
 * The plan for the boxes as they are now. Commit's state counts what will be
 * staged once the writes ran; when more files changed than are listed and
 * none listed will be staged, one may be among the rest, so Commit is
 * offered and the desktop says if nothing is (as `commitStateOf` does).
 */
export function commitPlan(place: CommitPlace, read: ReadChanges, toggled: ReadonlySet<string>, message: string): CommitPlan {
	const rows = commitRows(read.files);
	const staging = rows.filter(row => !row.staged && isTicked(row, toggled));
	// `git add` stages the whole file, so a file staged in part whose Unstaged
	// row is ticked ends staged whatever its Staged row says: unstaging it
	// after would undo the add.
	const added = new Set(staging.map(row => row.file.path));
	const unstaging = rows.filter(row => row.staged && !isTicked(row, toggled) && !added.has(row.file.path));
	const stage = indexStep(place, "stage", staging.map(row => row.file), read.hasCommit);
	const unstage = indexStep(place, "unstage", unstaging.map(row => row.file), read.hasCommit);
	const willStage = new Set(rows.filter(row => isTicked(row, toggled) || added.has(row.file.path)).map(row => row.file.path)).size;
	const state: CommitState = { staged: willStage === 0 && read.more ? 1 : willStage, operation: read.operation, detached: read.detached, message };
	const commands = [stage, unstage].filter((step): step is IndexStep => step !== null).map(step => describeGitCommand(step.command));
	const commit = { ...place, message, shown: [...COMMIT_ARGUMENTS] };
	const tooLarge = [stage?.request, unstage?.request, commit].some(request => request !== undefined && !fitsOneMessage(request));
	return {
		stage,
		unstage,
		commit,
		commands: [...commands, COMMIT_COMMAND_LINE],
		blocker: tooLarge ? TOO_LARGE : commitBlocker(state),
	};
}

/** Why Commit is off when one of its requests would not fit in one message to the desktop. */
export const TOO_LARGE = "Too many boxes were changed, or the message is too long, to send in one request. Change fewer boxes, or commit on the desktop.";

/**
 * Whether a request fits in one message the bridge takes (`MAX_MESSAGE_BYTES`).
 * The sealed frame carries the JSON as base64, so it grows by a third; the
 * rest is room for the request's id and method, the box's tag, and the frame.
 */
export function fitsOneMessage(params: unknown): boolean {
	const bytes = new TextEncoder().encode(JSON.stringify(params)).length;
	return bytes <= Math.floor(MAX_MESSAGE_BYTES * 3 / 4) - 1024;
}

/** How the Commit button ended: a commit, with the line Changes shows, or what stopped it. */
export type CommitRun = { outcome: "committed"; note: string } | { outcome: "stopped"; problem: string };

/**
 * Runs the plan on the desktop: stage, then unstage, then commit, stopping at
 * the first step that does not work. An error, such as a write the desktop
 * never answered, stops it too, in its own words.
 */
export async function runCommit(engine: Pick<PhoneEngine, "stageFiles" | "unstageFiles" | "commitStaged">, plan: CommitPlan, message: string): Promise<CommitRun> {
	try {
		const writes = [
			{ step: plan.stage, write: (request: IndexWriteRequest) => engine.stageFiles(request) },
			{ step: plan.unstage, write: (request: IndexWriteRequest) => engine.unstageFiles(request) },
		];
		for (const { step, write } of writes) {
			if (step === null) continue;
			const result = await write(step.request);
			if (result.outcome !== "written") return { outcome: "stopped", problem: result.message };
		}
		const result = await engine.commitStaged(plan.commit);
		return result.outcome === "committed" ? { outcome: "committed", note: committedNote(message) } : { outcome: "stopped", problem: result.message };
	} catch (error) {
		return { outcome: "stopped", problem: messageOf(error) };
	}
}

/** Runs a Pull or Push on the desktop and tells how it ended; an error, such as no answer, is a failure in its own words. */
export async function runSync(engine: Pick<PhoneEngine, "runSyncAction">, worktree: Worktree, request: SyncActionRequest): Promise<SyncOutcome> {
	try {
		return syncOutcome(worktree, await engine.runSyncAction(request));
	} catch (error) {
		return { tone: "failed", text: messageOf(error) };
	}
}

/** What Changes says after a commit: the message's first line only. */
export function committedNote(message: string): string {
	const subject = message.trim().split(/\r?\n/)[0]!.trim();
	return `Committed “${subject}”.`;
}

/** A Pull or Push button under Commit. Push reads Publish on a branch never published, since it runs `timber publish` then. */
export interface SyncButton {
	action: SyncActionKind;
	label: string;
}

/** The buttons the branch's sync state offers, Pull then Push, each only when `syncActionApplies`. */
export function syncButtons(worktree: Worktree): SyncButton[] {
	return SYNC_ACTION_KINDS
		.filter(action => syncActionApplies(action, worktree.sync))
		.map(action => ({ action, label: action === "pull" ? "Pull" : isPublishable(worktree.sync) ? "Publish" : "Push" }));
}

/** A sheet: its title, the commands in order as the desktop shows them, and the request Run sends. */
export interface SyncSheet {
	title: string;
	commands: string[];
	request: SyncActionRequest;
}

/** The sheet for an action, or null when the branch names nothing to sync with. */
export function syncSheet(action: SyncActionKind, repository: string, worktree: Worktree, label: string): SyncSheet | null {
	const target = actionTargetOf(action, worktree.sync);
	if (target === null) return null;
	return {
		title: `${label} ${worktreeLabel(worktree)}`,
		commands: syncActionSteps(action, target, worktree.path).map(describeSyncStep),
		request: { action, repository, worktree: worktree.path, target },
	};
}

/** Whether a Pull opens its sheet first, by the desktop's Pull setting. Push always does: it runs a Timber command. */
export const asksFirst = (action: SyncActionKind, setting: PullConfirmSetting, repository: string) => action === "push" || confirmsPull(setting, repository);

/** How an action ended, in words: `done` in `untracked`, `refused` with its own note, `failed` with Git's or Timber's text in `error`. */
export interface SyncOutcome {
	tone: "done" | "refused" | "failed";
	text: string;
}

/** The result in words, as the desktop tells it: its toast when it worked, else what Git or Timber said. */
export function syncOutcome(worktree: Worktree, result: SyncActionResult): SyncOutcome {
	const label = worktreeLabel(worktree);
	if (result.outcome === "done") {
		const sync = worktree.sync;
		const upstream = sync?.kind === "tracking" ? sync.upstream : null;
		const told = result.action === "push" && upstream === null
			? presentPublishResult(label, null, result)
			: presentSyncResult(result.action, label, upstream ?? "its upstream", result);
		return { tone: "done", text: told.ok ? told.toast : "" };
	}
	const said = [result.failure.diagnostic, result.failure.output?.text].filter((part): part is string => part !== undefined && part !== null && part !== "").join("\n");
	if (result.outcome === "refused") return { tone: "refused", text: [describeSyncRefusalNote(result), said].filter(part => part !== null && part !== "").join("\n") };
	return { tone: "failed", text: said };
}

/** How an outcome is drawn: done in `untracked`, a refusal in its own words, a failure in `error`. */
export const toneClass = (tone: SyncOutcome["tone"]) => tone === "done" ? "commit-note" : tone === "refused" ? "commit-refused" : "commit-problem";

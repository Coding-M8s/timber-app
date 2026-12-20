import {
	type BaseFetchRequest, type BaseFetchResult, type BaseRead, type BaseStep, type SyncBaseRequest, type SyncBaseResult, type UndoSyncBaseRequest, type UndoSyncBaseResult, backupBranchName, canSyncBase, describeBaseStep,
	remoteFetchStep, syncBaseSteps, undoSyncBaseSteps, whyNoSync,
} from "../shared/base-ref";
import { shortCommit } from "../shared/file-changes";
import type { NewWorktreeRequest, WorktreeCommandResult } from "../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { newWorktreeArguments } from "../shared/worktree-commands";

/**
 * The words and commands of the "Start from" field of a new worktree (issue
 * 847), and of Sync base. Pure. What a typed base names comes from the engine
 * (`readBase`); nothing here guesses it.
 */

/** A read of the field's text: `read` is what `text`, trimmed, names, or null when Git could not say. */
export interface TypedBase {
	text: string;
	read: BaseRead | null;
}

/** The read for the field's text as it is now, or null when the last read was of other text or said nothing. */
export function currentRead(typed: string, known: TypedBase | null): BaseRead | null {
	if (known === null || known.text !== typed.trim()) return null;
	return known.read?.kind === "unread" ? null : known.read;
}

/** Whether what was typed may not be created from yet: it names nothing, or it is still being read. One Git could not read goes to Timber as typed. */
export function blocksCreate(read: BaseRead | null, pending = false): boolean {
	return pending || read?.kind === "unknown";
}

/** Whether the field's text is not read yet: not empty, and the last read, if any, was of other text. */
export function isPending(typed: string, known: TypedBase | null): boolean {
	const text = typed.trim();
	return text !== "" && known?.text !== text;
}

/** The request with its base as the exact name the read found: a branch's full ref, or a commit's full hash. */
export function withBaseArgument(request: NewWorktreeRequest, read: BaseRead | null): NewWorktreeRequest {
	if (request.base === null || read === null || read.kind === "unknown" || read.kind === "unread") return request;
	return { ...request, base: read.argument };
}

/** The fetch that runs before `timber new` for a remote base, or null. */
export function baseFetchOf(repository: string, read: BaseRead | null): BaseStep | null {
	return read?.kind === "remote" ? remoteFetchStep(repository, read.remote, read.branch) : null;
}

/** The footer's command for a new worktree from this base: the fetch of a remote base first, then `timber new`. */
export function newWorktreeCommand(request: NewWorktreeRequest, read: BaseRead | null): string {
	const timber = describeTimberCommand(newWorktreeArguments(withBaseArgument(request, read), RESULT_FILE_PLACEHOLDER));
	const fetch = baseFetchOf(request.repository, read);
	return fetch === null ? timber : `${describeBaseStep(fetch, request.repository)}\n${timber}`;
}

/**
 * Run `timber new` from this base: a remote base is fetched first. When the
 * remote has no such branch, or the fetch fails for one never fetched here,
 * nothing else runs and the answer says why, as a failure of the fetch's
 * command. A branch fetched before is used as of that fetch when the fetch
 * fails otherwise, as offline.
 */
export async function newWorktreeFrom(
	store: { fetchBaseBranch(request: BaseFetchRequest): Promise<BaseFetchResult> },
	request: NewWorktreeRequest,
	read: BaseRead | null,
	create: (request: NewWorktreeRequest) => Promise<WorktreeCommandResult>,
): Promise<WorktreeCommandResult> {
	const fetch = baseFetchOf(request.repository, read);
	if (fetch !== null && read?.kind === "remote" && request.base !== null) {
		const fetched = await store.fetchBaseBranch({ repository: request.repository, remote: read.remote, branch: read.branch });
		// Offline, a branch fetched before is used as of that fetch, as Timber used it before the app fetched first.
		if (fetched.outcome === "failed" && (fetched.missing === true || read.commit === null)) {
			const failure = { command: describeBaseStep(fetch, request.repository), diagnostic: `${fetched.message} No worktree was made.`, output: null };
			return { outcome: "failed", failure, worktree: null, created: false, setupSkipped: false };
		}
	}
	return create(withBaseArgument(request, read));
}

const commits = (count: number) => `${count} ${count === 1 ? "commit" : "commits"}`;

/** The field's hint for what the text names: plain words, or the inline error when it names nothing. */
export function describeBaseRead(read: BaseRead | null): { text: string; error: boolean } | null {
	if (read === null) return null;
	switch (read.kind) {
		case "local": {
			const where = read.checkout === null ? "" : `, checked out in ${read.checkout.path}`;
			const sync = read.sync?.kind === "tracking" ? `; ${syncWords(read.sync.ahead, read.sync.behind, read.sync.upstream)}` : "";
			return { text: `Local branch ${read.branch}${where}${sync}.`, error: false };
		}
		case "remote":
			return read.commit === null
				? { text: `Branch ${read.branch} of ${read.remote}, not fetched here yet. It is fetched first; when ${read.remote} has no such branch, nothing is created.`, error: false }
				: { text: `Branch ${read.branch} of ${read.remote}. It is fetched first, so the worktree starts from it as the remote has it now.`, error: false };
		case "tag":
			return { text: `Tag ${read.tag}, as this repository has it, at commit ${shortCommit(read.commit)}. Timber saves the commit as the base.`, error: false };
		case "commit":
			return { text: `Commit ${shortCommit(read.commit)}. Timber saves it as the base, which has no upstream to follow.`, error: false };
		case "unknown":
			return { text: read.message, error: true };
		case "unread":
			return { text: `${read.message} Timber checks the base when it runs.`, error: false };
	}
}

function syncWords(ahead: number, behind: number, upstream: string): string {
	if (ahead === 0 && behind === 0) return `level with ${upstream} as of the last fetch`;
	if (ahead === 0) return `${commits(behind)} behind ${upstream} as of the last fetch`;
	if (behind === 0) return `${commits(ahead)} ahead of ${upstream}`;
	return `${commits(ahead)} ahead of and ${commits(behind)} behind ${upstream} as of the last fetch`;
}

/** Sync base as the field offers it: what it does, the commands it runs, the request, and why it cannot run now, if so. */
export interface SyncBaseOffer {
	text: string;
	commands: string[];
	request: SyncBaseRequest;
	blocked: string | null;
}

/**
 * Sync base for a base read, or null when it is not offered: only for a local
 * branch behind its upstream. One with commits of its own keeps them on a
 * backup branch named for `at`, first.
 */
export function syncBaseOffer(repository: string, read: BaseRead | null, at: Date): SyncBaseOffer | null {
	if (!canSyncBase(read)) return null;
	const { sync, branch } = read;
	const diverged = sync.ahead > 0;
	const request: SyncBaseRequest = {
		repository, branch, commit: read.commit, remote: sync.remote!, upstreamRef: sync.upstreamRef!, checkout: read.checkout?.path ?? null,
		backup: diverged ? backupBranchName(branch, at) : null,
	};
	const moves = diverged
		? `Sync base keeps the ${commits(sync.ahead)} only ${branch} has on ${request.backup}, then moves ${branch} to ${sync.upstream}. Undo puts it back.`
		: `Sync base fast-forwards ${branch} to ${sync.upstream}.`;
	return { text: moves, commands: syncBaseSteps(request).map(step => describeBaseStep(step, repository)), request, blocked: whyNoSync(read) };
}

/** What the toast says, and what Undo would need, once Sync base ended. */
export function describeSynced(result: SyncBaseResult, request: SyncBaseRequest): { text: string; problem: boolean; undo: UndoSyncBaseRequest | null } {
	switch (result.outcome) {
		case "synced": {
			const upstream = result.upstream.replace(/^refs\/remotes\//, "");
			const fetched = result.fetchFailure === null ? "" : ` The fetch did not work, so it is ${upstream} as of the last fetch.`;
			if (result.backup === null) return { text: `Synced ${result.branch} to ${upstream}.${fetched}`, problem: false, undo: null };
			const undo: UndoSyncBaseRequest = { repository: request.repository, branch: result.branch, commit: result.commit, backup: result.backup.branch, backupCommit: result.backup.commit, checkout: request.checkout };
			return { text: `Synced ${result.branch} to ${upstream}. Its own commits are on ${result.backup.branch}.${fetched}`, problem: false, undo };
		}
		case "refused":
			return { text: `Sync base did not run: ${result.message}`, problem: true, undo: null };
		case "failed":
			return { text: `Sync base failed${result.command === null ? "" : ` at ${result.command}`}: ${result.message}`, problem: true, undo: null };
	}
}

/** Undo's commands, as shown before they run. */
export function undoCommands(request: UndoSyncBaseRequest): string[] {
	return undoSyncBaseSteps(request).map(step => describeBaseStep(step, request.repository));
}

/** What the toast says once Undo ended. */
export function describeUndone(result: UndoSyncBaseResult, request: UndoSyncBaseRequest): { text: string; problem: boolean } {
	switch (result.outcome) {
		case "undone":
			return { text: `Put ${result.branch} back at ${shortCommit(request.backupCommit)} and deleted ${request.backup}.`, problem: false };
		case "refused":
			return { text: `Undo did not run: ${result.message}`, problem: true };
		case "failed":
			return { text: `Undo failed${result.command === null ? "" : ` at ${result.command}`}: ${result.message}`, problem: true };
	}
}

import { isBackupBranchOf } from "../../shared/backup-branch";
import { type BaseFetchResult, type BaseRead, type SyncBaseRequest, type SyncBaseResult, type UndoSyncBaseRequest, type UndoSyncBaseResult, isShortHash } from "../../shared/base-ref";
import { isCommitHash } from "../../shared/file-changes";
import type { BranchSuggestion, Repository } from "../../shared/model";
import { withSampleTarget } from "./mock-sync";

/**
 * The "Start from" base and Sync base, acted out for the mock engine over the
 * pretend repository (see ../../shared/base-ref.ts). The pretend repository
 * keeps no history, so commits are made up from names, and it has one tag,
 * `MOCK_TAG`.
 */

/** The one tag of every pretend repository, and its commit. */
export const MOCK_TAG = { name: "v1.0.0", commit: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d" } as const;

/** A made-up full hash for a name, the same every time. */
export function mockCommit(name: string): string {
	let hash = 0;
	for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
	return hash.toString(16).padStart(8, "0").repeat(5);
}

/** A local branch of a pretend repository, with the worktree that has it checked out, if any. */
function mockLocal(repository: Repository, name: string): BaseRead {
	const worktree = repository.worktrees.find(candidate => candidate.branch === name);
	const checkout = worktree === undefined ? null : { path: worktree.path, changed: worktree.changes.kind !== "known" || worktree.changes.modified.length > 0 };
	return { kind: "local", branch: name, argument: `refs/heads/${name}`, commit: mockCommit(name), sync: withSampleTarget(worktree?.sync ?? null), checkout };
}

function mockRemote(remote: string, branch: string, fetched: boolean): BaseRead {
	return { kind: "remote", remote, branch, argument: `refs/remotes/${remote}/${branch}`, commit: fetched ? mockCommit(`${remote}/${branch}`) : null };
}

/** The tag or commit text names, or that it names nothing. */
function mockTagOrCommit(text: string): BaseRead {
	if (text === MOCK_TAG.name || text === `refs/tags/${MOCK_TAG.name}`) return { kind: "tag", tag: MOCK_TAG.name, argument: MOCK_TAG.commit, commit: MOCK_TAG.commit };
	if (isShortHash(text) && MOCK_TAG.commit.startsWith(text.toLowerCase())) return { kind: "commit", argument: MOCK_TAG.commit, commit: MOCK_TAG.commit };
	return { kind: "unknown", message: `This repository has no branch, tag, or commit named ${text}.` };
}

/** What typed text names in a pretend repository, in the order the main process reads it. */
export function readMockBase(repository: Repository, typed: string, branches: readonly BranchSuggestion[]): BaseRead {
	const text = typed.trim();
	if (isCommitHash(text.toLowerCase())) return { kind: "commit", argument: text.toLowerCase(), commit: text.toLowerCase() };
	const remotes = repository.remotes ?? [];
	const fetched = (name: string) => branches.some(branch => branch.kind === "remote" && branch.selector === name);
	const ownRemote = remotes.find(remote => text.startsWith(`${remote}/`) && text.length > remote.length + 1);
	if (ownRemote !== undefined) {
		const branch = text.slice(ownRemote.length + 1);
		return fetched(text) || !/\s|\.\.|[~^:?*[\\]/.test(branch) ? mockRemote(ownRemote, branch, fetched(text)) : { kind: "unknown", message: `${branch} is not a branch name.` };
	}
	const name = text.startsWith("refs/heads/") ? text.slice("refs/heads/".length) : text;
	if (branches.some(branch => branch.kind === "local" && branch.selector === name)) return mockLocal(repository, name);
	const onRemotes = remotes.filter(remote => fetched(`${remote}/${text}`));
	return onRemotes.length === 1 ? mockRemote(onRemotes[0]!, text, true) : mockTagOrCommit(text);
}

/** The fetch of a remote base: it works for a remote the pretend repository has. */
export function fetchMockBase(repository: Repository, remote: string, branch: string): BaseFetchResult {
	if (!(repository.remotes ?? []).includes(remote)) return { outcome: "failed", message: `This repository has no remote ${remote}. Nothing was run.` };
	if (branch.startsWith("-") || /\s|\.\.|[~^:?*[\\]/.test(branch)) return { outcome: "failed", message: `${branch} is not a branch name. Nothing was run.` };
	return { outcome: "fetched", commit: mockCommit(`${remote}/${branch}`) };
}

const refused = (message: string) => ({ outcome: "refused" as const, message: `${message} Nothing was changed.` });

/**
 * Sync base over a pretend repository: refused as the main process refuses,
 * and otherwise level with its upstream after. The answer says what the
 * branch's worktree, if any, now has as its sync.
 */
export function actOutSyncBase(repository: Repository, request: SyncBaseRequest): { result: SyncBaseResult; level: boolean } {
	const worktree = repository.worktrees.find(candidate => candidate.branch === request.branch);
	if (request.branch.startsWith("-")) return { result: refused(`${request.branch} is not a branch Sync base can move.`), level: false };
	if (request.backup !== null && !isBackupBranchOf(request.backup, request.branch)) return { result: refused(`${request.backup} is not a backup branch name for ${request.branch}.`), level: false };
	if ((worktree?.path ?? null) !== request.checkout) return { result: refused(`Where ${request.branch} is checked out changed since the commands were shown. Look at them again.`), level: false };
	if (worktree !== undefined && (worktree.changes.kind !== "known" || worktree.changes.modified.length > 0)) {
		return { result: refused(`${worktree.path}, which has ${request.branch} checked out, has uncommitted changes. Commit or stash them, then sync again.`), level: false };
	}
	const commit = mockCommit(request.upstreamRef);
	return {
		result: { outcome: "synced", branch: request.branch, upstream: request.upstreamRef, previous: request.commit, commit, backup: request.backup === null ? null : { branch: request.backup, commit: request.commit }, fetchFailure: null },
		level: true,
	};
}

/** Undo over a pretend repository: refused only for a name that is not a backup of the branch. */
export function actOutUndoSyncBase(request: UndoSyncBaseRequest): UndoSyncBaseResult {
	if (!isBackupBranchOf(request.backup, request.branch)) return refused(`${request.backup} is not a backup branch of ${request.branch}.`);
	return { outcome: "undone", branch: request.branch };
}

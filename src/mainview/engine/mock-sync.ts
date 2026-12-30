import { ALIGN_BLOCKED, type AlignRead, MOST_OWN_COMMITS, type OwnCommits } from "../../shared/align";
import type { ForcePushRead } from "../../shared/force-push";
import { LEASE_UNSUPPORTED_MESSAGE } from "../../shared/timber-publish";
import { isBackupBranchOf } from "../../shared/backup-branch";
import { mayBeRemoteDefault } from "../../shared/fallback-base";
import type { SyncState, Worktree } from "../../shared/model";
import {
	type ActionTarget, SYNC_ACTION_KINDS, type SyncActionKind, type SyncActionRequest, type SyncActionResult, type SyncTarget, describeSyncStep, isAlignTarget, isForcePushTarget, isNoUpstream, isPublishable, syncActionSteps, syncNotRun, syncTargetOf,
} from "../../shared/sync-actions";

/**
 * How the mock engine acts out a sync action, for the browser build and for
 * tests. Chosen with `timberMock.endSyncActions(...)`. An ending of Pull's
 * decides how pulls end from then on, one of Push's how pushes end, one of
 * Align's how aligns end, one of Force push's how force pushes end, and one
 * that several have decides each of them.
 */
export const pullEndings = {
	"pulled": "The fetch works and the branch fast-forwards",
	"fetch-failed": "The fetch cannot reach the remote, and the branch fast-forwards to the last fetched commits",
	"diverged": "Git refuses: the branch has commits its upstream does not",
	"local-changes": "Git refuses: local changes would be overwritten",
	"failed": "Git does not finish",
} as const;

export const pushEndings = {
	"pushed": "Timber pushes the branch",
	"push-up-to-date": "Timber finds the remote branch already has every commit",
	"remote-moved": "Timber refuses: the remote branch has moved on",
	"offline": "Timber cannot reach the remote",
	"sign-in": "Timber stops: the remote needs a sign-in",
	"no-remote": "Timber refuses to publish a branch with no upstream: the remote is missing or ambiguous",
	"failed": "Timber leaves no result, so what it did is unknown",
} as const;

export const alignEndings = {
	"aligned": "The fetch works and the branch moves to its upstream",
	"fetch-failed": "The fetch cannot reach the remote, and nothing moves",
	"local-changes": "Git refuses: a file that is not committed would be overwritten",
	"failed": "Git does not finish",
} as const;

export const forcePushEndings = {
	"force-pushed": "Timber replaces the remote branch",
	"lease-moved": "Timber refuses: the remote branch is no longer at the commit that was shown",
	"old-timber": "Timber has no --force-with-lease",
	"offline": "Timber cannot reach the remote",
} as const;

export const syncEndings = { ...pullEndings, ...pushEndings, ...alignEndings, ...forcePushEndings } as const;

export type SyncEnding = keyof typeof syncEndings;

export const isSyncEnding = (value: unknown): value is SyncEnding => typeof value === "string" && Object.hasOwn(syncEndings, value);

/** The actions an ending decides. */
export function actionsOfEnding(ending: SyncEnding): SyncActionKind[] {
	const endings: Readonly<Record<SyncActionKind, object>> = { pull: pullEndings, push: pushEndings, align: alignEndings, "force-push": forcePushEndings };
	return SYNC_ACTION_KINDS.filter(action => Object.hasOwn(endings[action], ending));
}

/** The mock's sample data names upstreams on `origin` only, so their remote and full ref follow from the short name. */
export function withSampleTarget(sync: SyncState | null): SyncState | null {
	if (sync?.kind !== "tracking" || sync.remote !== undefined || !sync.upstream.startsWith("origin/")) return sync;
	return { ...sync, remote: "origin", upstreamRef: `refs/remotes/${sync.upstream}` };
}

type Acted = { result: SyncActionResult; sync: SyncState | null };

/** The worktree's target and tracking state when they match what the request showed, or the result that ran nothing. */
function checkedTarget(worktree: Worktree, request: SyncActionRequest): { target: SyncTarget; sync: Extract<SyncState, { kind: "tracking" }> } | Acted {
	const target = syncTargetOf(worktree.sync);
	if (isNoUpstream(request.target)) {
		const now = target === null ? "has an upstream now" : `now has the upstream ${target.upstreamRef}`;
		return { result: syncNotRun(request.action, `The branch ${worktree.branch ?? worktree.path} ${now}, and had none when the command was shown. Look at the command again.`), sync: null };
	}
	if (worktree.branch === null || target === null || worktree.sync?.kind !== "tracking") {
		return { result: syncNotRun(request.action, `The branch of ${worktree.path} has no upstream on a remote.`), sync: null };
	}
	if (target.remote !== request.target.remote || target.upstreamRef !== request.target.upstreamRef) {
		return { result: syncNotRun(request.action, `The upstream is now ${target.upstreamRef}, not the ${request.target.upstreamRef} that was shown. Look at the commands again.`), sync: null };
	}
	return { target, sync: worktree.sync };
}

/**
 * What a pull comes to for this worktree: the result, and the branch's sync
 * state afterwards, or null when it did not change. A branch that is ahead is
 * refused as diverged whatever the ending, as Git would.
 */
export function actOutPull(worktree: Worktree, request: SyncActionRequest, ending: SyncEnding, at: number): Acted {
	const checked = checkedTarget(worktree, request);
	if ("result" in checked) return checked;
	const { target, sync } = checked;
	const [, mergeStep] = syncActionSteps("pull", target, worktree.path);
	const command = describeSyncStep(mergeStep!);
	const caughtUp: SyncState = { ...sync, behind: 0 };
	const diverged = ending === "diverged" || sync.ahead > 0;
	if (diverged) {
		const text = "hint: Diverging branches can't be fast-forwarded, you need to either:\nhint:\nhint: \tgit merge --no-ff\nhint:\nhint: or:\nhint:\nhint: \tgit rebase\nfatal: Not possible to fast-forward, aborting.";
		return { result: { outcome: "refused", action: "pull", reason: "diverged", fetchFailure: null, failure: { command, diagnostic: "fatal: Not possible to fast-forward, aborting.", output: { text, truncated: false } } }, sync: null };
	}
	switch (ending) {
		case "pulled":
			return { result: { outcome: "done", action: "pull", moved: sync.behind > 0, fetchFailure: null }, sync: caughtUp };
		case "fetch-failed":
			return {
				result: { outcome: "done", action: "pull", moved: sync.behind > 0, fetchFailure: { kind: "offline", message: "fatal: unable to access 'https://example.com/timber.git/': Could not resolve host: example.com", at } },
				sync: caughtUp,
			};
		case "local-changes": {
			const text = "Updating 1111111..2222222\nerror: Your local changes to the following files would be overwritten by merge:\n\tsrc/app.ts\nPlease commit your changes or stash them before you merge.\nAborting";
			return { result: { outcome: "refused", action: "pull", reason: "local-changes", fetchFailure: null, failure: { command, diagnostic: "error: Your local changes to the following files would be overwritten by merge:", output: { text, truncated: false } } }, sync: null };
		}
		case "failed":
			return { result: { outcome: "failed", action: "pull", ran: true, failure: { command, diagnostic: "Git did not finish the fast-forward. Check the worktree before trying again.", output: null } }, sync: null };
		default:
			// An ending of Push's never decides a pull.
			return actOutPull(worktree, request, "pulled", at);
	}
}

/**
 * What a push comes to for this worktree, as `timber publish` would end. A
 * branch that is behind is refused as moved on whatever the ending, as
 * Timber would.
 */
export function actOutPush(worktree: Worktree, request: SyncActionRequest, ending: SyncEnding, at: number): Acted {
	if (isNoUpstream(request.target) && worktree.branch !== null && worktree.sync?.kind === "unpublished") return actOutPublish(worktree, worktree.branch, ending, at);
	const checked = checkedTarget(worktree, request);
	if ("result" in checked) return checked;
	const { target, sync } = checked;
	const [step] = syncActionSteps("push", target, worktree.path);
	const command = describeSyncStep(step!);
	const branch = worktree.branch ?? "";
	const printed = (lines: string) => ({ text: `Worktree: ${worktree.path}\nBranch: ${branch}\nRemote: ${target.remote}\nUpstream: ${sync.upstream}\n${lines}`, truncated: false });
	if (ending === "remote-moved" || sync.behind > 0) {
		const diagnostic = `The remote branch ${sync.upstream} has moved on: it has commits this branch does not contain, or this branch was rewritten after it was published. Nothing was pushed and no local ref changed. Timber never force-pushes; integrate the remote commits with Git, then publish again.`;
		return { result: { outcome: "refused", action: "push", reason: "timber-refused", fetchFailure: null, failure: { command, diagnostic, output: printed(" ! [rejected] (fetch first)") } }, sync: null };
	}
	switch (ending) {
		case "push-up-to-date":
			return { result: { outcome: "done", action: "push", moved: false, fetchFailure: null }, sync: { ...sync, ahead: 0 } };
		case "offline": {
			const diagnostic = `Git push to ${sync.upstream} failed (network, remote, hook or another Git error). Nothing was forced; read Git's output above, then publish again.`;
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic, output: printed("fatal: unable to access 'https://example.com/timber.git/': Could not resolve host: example.com") } }, sync: null };
		}
		case "sign-in": {
			const diagnostic = `The remote ${target.remote} needs a sign-in, and Timber never prompts for credentials. Sign in outside Timber (for example with a Git credential helper, an SSH agent or gh auth login), then publish again. Nothing was pushed.`;
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic, output: printed("fatal: could not read Username for 'https://example.com': terminal prompts disabled") } }, sync: null };
		}
		case "failed":
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic: "timber publish exited with code 1 and left no result, so what it did is unknown. The details below show what it printed.", output: null } }, sync: null };
		default:
			return { result: { outcome: "done", action: "push", moved: true, fetchFailure: null }, sync: { ...sync, ahead: 0 } };
	}
}

/**
 * What a push of a branch with no upstream comes to, as `timber publish`
 * would end: the sample remote is `origin`, so the branch is published to
 * `origin/<branch>`, level with it. A branch with no commits a remote does
 * not have is refused before anything runs, as the main process does.
 */
function actOutPublish(worktree: Worktree, branch: string, ending: SyncEnding, _at: number): Acted {
	if (!isPublishable(worktree.sync)) return { result: syncNotRun("push", `The branch ${branch} has no commits that a remote does not have.`), sync: null };
	const [step] = syncActionSteps("push", { kind: "no-upstream" }, worktree.path);
	const command = describeSyncStep(step!);
	const printed = (lines: string) => ({ text: `Worktree: ${worktree.path}\nBranch: ${branch}\n${lines}`, truncated: false });
	const published: SyncState = { kind: "tracking", upstream: `origin/${branch}`, ahead: 0, behind: 0, remote: "origin", upstreamRef: `refs/remotes/origin/${branch}` };
	switch (ending) {
		case "no-remote": {
			const diagnostic = "Remote is missing or ambiguous; set remote in Timber configuration, or set the branch upstream with Git.";
			return { result: { outcome: "refused", action: "push", reason: "timber-refused", fetchFailure: null, failure: { command, diagnostic, output: printed(`error: ${diagnostic}`) } }, sync: null };
		}
		case "offline": {
			const diagnostic = "Git push to origin failed (network, remote, hook or another Git error). Nothing was forced; read Git's output above, then publish again.";
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic, output: printed("fatal: unable to access 'https://example.com/timber.git/': Could not resolve host: example.com") } }, sync: null };
		}
		case "sign-in": {
			const diagnostic = "The remote origin needs a sign-in, and Timber never prompts for credentials. Sign in outside Timber (for example with a Git credential helper, an SSH agent or gh auth login), then publish again. Nothing was pushed.";
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic, output: printed("fatal: could not read Username for 'https://example.com': terminal prompts disabled") } }, sync: null };
		}
		case "failed":
			return { result: { outcome: "failed", action: "push", ran: true, failure: { command, diagnostic: "timber publish exited with code 1 and left no result, so what it did is unknown. The details below show what it printed.", output: null } }, sync: null };
		case "push-up-to-date":
			return { result: { outcome: "done", action: "push", moved: false, fetchFailure: null }, sync: published };
		default:
			// A new remote branch cannot have moved on, so "remote-moved" publishes too, as do Pull's endings.
			return { result: { outcome: "done", action: "push", moved: true, fetchFailure: null }, sync: published };
	}
}

/** Whether a pretend worktree has uncommitted changes, as Align asks: untracked files do not count. */
const hasChanges = ({ changes }: Worktree) => changes.kind !== "known" || changes.modified.length > 0;

/**
 * What the Align dialog reads. The pretend repository keeps no history: a
 * branch whose upstream someone else rewrote has no commits of its own, and
 * any other has as many as it is ahead.
 */
export function readMockAlign(worktree: Worktree, commitOf: (name: string) => string): AlignRead {
	const { branch, head, sync } = worktree;
	const target = syncTargetOf(sync);
	if (branch === null || head === null || target === null || sync?.kind !== "tracking") return { outcome: "failed", message: `The branch of ${worktree.path} has no upstream on a remote.` };
	const count = sync.rewrittenBy === "them" ? 0 : sync.ahead;
	const listed = Array.from({ length: count }, (_, index) => ({ commit: commitOf(`${branch}~${index}`), subject: `Work on ${branch}, part ${count - index}` }));
	return { outcome: "read", branch, commit: head, ...target, own: { count, listed }, changed: hasChanges(worktree) };
}

/** Why the shown align cannot run on the pretend branch, as the main process says it, or null. */
function alignMismatch(worktree: Worktree, target: ActionTarget): string | null {
	const branch = worktree.branch ?? "";
	if (!isAlignTarget(target)) return "The request does not say which commit Align moves the branch from.";
	if (target.branch !== branch || target.commit !== worktree.head) return `${target.branch} moved since the commands were shown. Look at them again.`;
	return target.backup !== null && !isBackupBranchOf(target.backup, branch) ? `${target.backup} is not a backup branch name for ${branch}.` : null;
}

/** What an align comes to for this worktree, refused and failed in the words the main process uses. */
export function actOutAlign(worktree: Worktree, request: SyncActionRequest, ending: SyncEnding, at: number): Acted {
	const checked = checkedTarget(worktree, request);
	if ("result" in checked) return checked;
	const { sync } = checked;
	const target = request.target;
	const branch = worktree.branch ?? "";
	const mismatch = alignMismatch(worktree, target);
	if (mismatch !== null || !isAlignTarget(target)) return { result: syncNotRun("align", mismatch ?? ""), sync: null };
	const refused = (command: string | null, diagnostic: string): Acted => ({ result: { outcome: "refused", action: "align", reason: "local-changes", fetchFailure: null, failure: { command, diagnostic, output: null } }, sync: null });
	if (hasChanges(worktree)) return refused(null, `${ALIGN_BLOCKED} Nothing was run.`);
	const steps = syncActionSteps("align", target, worktree.path).map(describeSyncStep);
	const failed = (command: string, diagnostic: string): Acted => ({ result: { outcome: "failed", action: "align", ran: true, failure: { command, diagnostic, output: null } }, sync: null });
	switch (ending) {
		case "fetch-failed":
			return failed(steps[0]!, `fatal: unable to access 'https://example.com/timber.git/': Could not resolve host: example.com. ${branch} did not move.`);
		case "local-changes":
			return refused(steps.at(-1)!, `error: Untracked working tree file 'notes.md' would be overwritten by merge. ${branch} did not move.`);
		case "failed":
			return failed(steps.at(-1)!, "Git did not finish. Check the worktree before trying again.");
		case "aligned": {
			const { forcePushed: _seen, rewrittenBy: _by, ...rest } = sync;
			const backup = target.backup === null ? null : { branch: target.backup, commit: target.commit };
			return { result: { outcome: "done", action: "align", moved: true, fetchFailure: null, aligned: { branch, commit: target.commit, backup } }, sync: { ...rest, ahead: 0, behind: 0 } };
		}
		default:
			// An ending of another action's never decides an align.
			return actOutAlign(worktree, request, "aligned", at);
	}
}

/** Whether an align kept a backup branch, so its Undo puts the branch back as it was. */
export const keptBackup = (result: SyncActionResult): boolean => result.outcome === "done" && (result.aligned?.backup ?? null) !== null;

/**
 * A diverged pretend branch that Force push may update, marked as the main
 * process marks it. `head` is the default branch of `origin` as far as it is
 * known, and undefined when it is not.
 */
export function withForcePushable(worktree: Worktree, head: string | undefined): Worktree {
	const { sync, branch } = worktree;
	if (branch === null || mayBeRemoteDefault(branch, "origin", head) || sync?.kind !== "tracking" || sync.ahead === 0 || sync.behind === 0 || sync.upstream !== `origin/${branch}`) return worktree;
	return { ...worktree, sync: { ...sync, forcePushable: true } };
}

/** The pretend upstream's commit, which Force push's lease names. */
const mockLease = (branch: string, commitOf: (name: string) => string) => commitOf(`origin/${branch}`);

/**
 * What the Force push dialog reads. The pretend upstream has as many commits
 * to replace as the branch is behind, all of them once the branch's own when it
 * was rewritten here, and otherwise never in it.
 */
export function readMockForcePush(worktree: Worktree, commitOf: (name: string) => string): ForcePushRead {
	const { branch, head, sync } = worktree;
	const target = syncTargetOf(sync);
	if (branch === null || head === null || target === null || sync?.kind !== "tracking") return { outcome: "failed", message: `The branch of ${worktree.path} has no upstream on a remote.` };
	const commits = (count: number): OwnCommits => ({
		count,
		listed: Array.from({ length: Math.min(count, MOST_OWN_COMMITS) }, (_, index) => ({ commit: commitOf(`origin/${branch}~${index}`), subject: `Work on ${branch}, as published, part ${count - index}` })),
	});
	return { outcome: "read", branch, commit: head, ...target, lease: mockLease(branch, commitOf), replaced: commits(sync.behind), unseen: commits(sync.rewrittenBy === "you" ? 0 : sync.behind) };
}

/** What a force push comes to for this worktree, as `timber publish --force-with-lease` would end. */
export function actOutForcePush(worktree: Worktree, request: SyncActionRequest, ending: SyncEnding, _at: number, commitOf: (name: string) => string, remoteDefault: string): Acted {
	const checked = checkedTarget(worktree, request);
	if ("result" in checked) return checked;
	const { sync } = checked;
	const { target } = request;
	const branch = worktree.branch ?? "";
	if (!isForcePushTarget(target)) return { result: syncNotRun("force-push", "The request does not say which commit Force push replaces."), sync: null };
	if (target.branch !== branch || target.commit !== worktree.head) return { result: syncNotRun("force-push", `${target.branch} moved since the dialog opened. Close the dialog and open Force push again.`), sync: null };
	const command = describeSyncStep(syncActionSteps("force-push", target, worktree.path)[0]!);
	const output = (text: string) => ({ text: `Worktree: ${worktree.path}\nBranch: ${branch}\n${text}`, truncated: false });
	const refused = (diagnostic: string): Acted => ({ result: { outcome: "refused", action: "force-push", reason: "timber-refused", fetchFailure: null, failure: { command, diagnostic, output: output(`error: ${diagnostic}`) } }, sync: null });
	const failed = (diagnostic: string, printed: string): Acted => ({ result: { outcome: "failed", action: "force-push", ran: true, failure: { command, diagnostic, output: output(printed) } }, sync: null });
	// Timber asks the remote live, whatever the app knows.
	if (branch === remoteDefault) return refused(`${branch} is the default branch of origin, and Timber never force-pushes a default branch. Nothing was pushed.`);
	if (ending === "old-timber") return failed(LEASE_UNSUPPORTED_MESSAGE, `error: unknown option '--force-with-lease=${target.lease}'`);
	if (ending === "lease-moved" || target.lease !== mockLease(branch, commitOf)) {
		return refused(`The remote branch ${sync.upstream} is no longer at ${target.lease}: it was updated or deleted. Nothing was pushed and no local ref changed. Fetch and look at the remote commits before publishing again.`);
	}
	if (ending === "offline") return failed(`Git push to ${sync.upstream} failed (network, remote, hook or another Git error). Check the remote branch and read Git's output above, then publish again.`, "fatal: unable to access 'https://example.com/timber.git/': Could not resolve host: example.com");
	const { forcePushed: _seen, rewrittenBy: _by, forcePushable: _may, ...rest } = sync;
	return { result: { outcome: "done", action: "force-push", moved: true, fetchFailure: null, replaced: true }, sync: { ...rest, ahead: 0, behind: 0 } };
}

/** What the mock acts out for each sync action. `commitOf` names its pretend commits. */
export const actOutSyncAction: Readonly<Record<SyncActionKind, (worktree: Worktree, request: SyncActionRequest, ending: SyncEnding, at: number, commitOf: (name: string) => string, remoteDefault: string) => Acted>> = { pull: actOutPull, push: actOutPush, align: actOutAlign, "force-push": actOutForcePush };

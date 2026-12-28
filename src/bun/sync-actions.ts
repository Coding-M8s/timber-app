import { messageOf } from "../shared/error-message";
import type { TimberStatus, Worktree } from "../shared/model";
import {
	type ActionTarget, type SyncActionKind, type SyncActionRequest, type SyncActionResult, type SyncStepRun, NO_UPSTREAM, isAlignTarget, isForcePushTarget, isNoUpstream, isPublishable,
	isSyncActionKind, readPullRuns, syncActionSteps, syncNotRun, syncTargetOf,
} from "../shared/sync-actions";
import { isCommitHash } from "../shared/file-changes";
import { publishResultArguments, readPublishResult } from "../shared/timber-publish";
import { createAlign } from "./align";
import { FETCH_MILLISECONDS, type GitRun, type RunGit } from "./fetch-git";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import type { RepositoryTurns } from "./repository-turns";
import { describeTimberStatus } from "./timber";
import { runTimberWithResultFile } from "./timber-run";

export interface SyncActionsOptions {
	/** The repository in the app's list read again, for the worktrees Timber lists and how their branches stand right now. */
	findRepository: FindRepository;
	/** The turns shared with every command that changes a repository, so a pull never runs beside a rebase. */
	turns: RepositoryTurns;
	/** Runs Git with nothing that can prompt (see ./fetch-git.ts). */
	runGit: RunGit;
	/**
	 * Runs a step that reaches a remote as one fetch of the repository, in the
	 * fetcher's turn (`Fetcher.fetchWith`). Null when the repository is not in
	 * the fetcher's list, and nothing ran.
	 */
	fetch: (repository: string, args: readonly string[], cwd: string) => Promise<GitRun | null>;
	/**
	 * Runs a task that writes remote-tracking refs, such as Push, in the
	 * fetcher's turn (`Fetcher.whileNotFetching`), so it never runs beside a
	 * fetch. Null when the repository is not in the fetcher's list, and the
	 * task did not run.
	 */
	whileNotFetching: <Result>(repository: string, task: () => Promise<Result>) => Promise<Result | null>;
	/** Where Timber is, as of the last look (see ./timber.ts). Push runs `timber publish`. */
	timber: () => Promise<TimberStatus>;
	environment?: Record<string, string | undefined>;
	/** Where the private folder for Timber's result file is made. The system's temporary folder by default. */
	temporaryRoot?: string;
	now?: () => number;
}

/**
 * Sync actions, Pull, Push, Align, and Force push, for a worktree Timber lists (see
 * ../shared/sync-actions.ts). Git and Timber run as an executable plus
 * arguments with nothing that can prompt, in the same turn as every other
 * command that changes the repository. Pull's Git runs in the worktree's
 * folder; Align's run is in ./align.ts; Push's and Force push's `timber publish` runs in the primary
 * checkout, as every Timber command does. What either printed is private: it goes back in the
 * result and is never logged here.
 */
export interface SyncActions {
	run(request: SyncActionRequest): Promise<SyncActionResult>;
}

/** What one action's runner is given: the worktree as listed now and the target the shown commands named, checked to match. */
interface ActionRun {
	repository: string;
	worktree: Worktree;
	target: ActionTarget;
}

/** Whether a target from the bridge is one of the shapes a request can name, so only text becomes an argument. */
function isActionTarget(target: unknown): target is ActionTarget {
	if (typeof target !== "object" || target === null) return false;
	const fields = target as Record<string, unknown>;
	if (fields.kind === "no-upstream") return Object.keys(fields).length === 1;
	if (fields.kind !== undefined || typeof fields.remote !== "string" || typeof fields.upstreamRef !== "string") return false;
	if (fields.lease !== undefined) return fields.backup === undefined && namesLease(fields);
	return fields.backup === undefined || namesBackup(fields);
}

/** Whether what Force push adds to a target is complete: the branch, its commit, and the commit it may replace. */
function namesLease({ branch, commit, lease }: Record<string, unknown>): boolean {
	return typeof branch === "string" && typeof commit === "string" && typeof lease === "string";
}

/** Whether what Align adds to a target is complete: the branch, its commit, and the backup branch or null. */
function namesBackup({ branch, commit, backup }: Record<string, unknown>): boolean {
	return typeof branch === "string" && typeof commit === "string" && (backup === null || typeof backup === "string");
}

/**
 * Why a branch that had no upstream when the command was shown cannot be
 * pushed to a new one now, or null when it can: it must still be
 * unpublished, with commits no remote has.
 */
export function noUpstreamMismatch(listed: Worktree & { branch: string }): string | null {
	const { sync } = listed;
	if (sync === null) return `Git could not say how the branch ${listed.branch} stands against a remote now.`;
	if (sync.kind === "unpublished") {
		if (isPublishable(sync)) return null;
		return sync.unpushed === undefined
			? `Git could not count the commits of ${listed.branch} that no remote has.`
			: `The branch ${listed.branch} has no commits that a remote does not have.`;
	}
	const current = syncTargetOf(sync);
	const now = current === null ? `now has the upstream ${sync.upstream}` : `now has the upstream ${current.upstreamRef}`;
	return `The branch ${listed.branch} ${now}, and had none when the command was shown. Look at the command again.`;
}

/**
 * Why the branch as listed now does not match the target the shown commands
 * named, or null when it does. A Push with no upstream yet needs a branch that
 * is still unpublished: one that gained an upstream since would be pushed
 * there, which the person did not see.
 */
export function targetMismatch(listed: Worktree & { branch: string }, target: ActionTarget): string | null {
	if (isNoUpstream(target)) return noUpstreamMismatch(listed);
	const current = syncTargetOf(listed.sync);
	if (current === null) return `The branch ${listed.branch} has no upstream on a remote.`;
	if (current.remote !== target.remote || current.upstreamRef !== target.upstreamRef) {
		return `The upstream of ${listed.branch} is now ${current.upstreamRef}, not the ${target.upstreamRef} that was shown. ${isForcePushTarget(target) ? REOPEN_FORCE_PUSH : "Look at the commands again."}`;
	}
	return null;
}

/** The way on when what the Force push dialog showed no longer holds: it reads the branch only as it opens. */
const REOPEN_FORCE_PUSH = "Close the dialog and open Force push again.";

const asStepRun = (answer: GitRun): SyncStepRun => ({ exitCode: answer.timedOut ? null : answer.exitCode, stdout: answer.stdout, stderr: answer.stderr });

const LEASE_MISSING = "The request does not say which commit Force push replaces.";

/** What Align and Force push add to a target, field by field, as it came over the bridge. */
function addedTo(target: ActionTarget): object {
	if (isAlignTarget(target)) return { branch: target.branch, commit: target.commit, backup: target.backup };
	return isForcePushTarget(target) ? { branch: target.branch, commit: target.commit, lease: target.lease } : {};
}

export function createSyncActions(options: SyncActionsOptions): SyncActions {
	const { findRepository, turns, runGit, fetch, whileNotFetching, timber, environment, temporaryRoot, now = Date.now } = options;

	async function head(folder: string): Promise<string | null> {
		const answer = await runGit(["rev-parse", "--verify", "--quiet", "HEAD"], { network: false, cwd: folder });
		return answer.exitCode === 0 ? answer.stdout.trim() : null;
	}

	/** Fetch, then fast-forward, even when the fetch failed (see `pullSteps`). */
	async function pull({ repository, worktree, target }: ActionRun): Promise<SyncActionResult> {
		if (isNoUpstream(target)) return syncNotRun("pull", "Pull needs an upstream to pull from.");
		const [fetchStep, mergeStep] = syncActionSteps("pull", target, worktree.path);
		if (!fetchStep || !mergeStep) return syncNotRun("pull", "Pull has no commands.");
		// The fetch runs in the primary checkout, not the worktree: Git finds a remote given as a relative path, such as
		// `../origin.git`, from the folder it runs in, and the person set it up from there. The fast-forward runs in the worktree.
		const fetched = await fetch(repository, fetchStep.args, repository);
		if (fetched === null) return syncNotRun("pull", `${repository} is not a repository in this app's list.`);
		const before = await head(worktree.path);
		// A fast-forward updates files and runs hooks: it gets as long as a fetch, not a quick read's limit.
		const merged = await runGit(mergeStep.args, { network: false, cwd: worktree.path, limitMilliseconds: FETCH_MILLISECONDS });
		const after = await head(worktree.path);
		return readPullRuns(target, { fetch: asStepRun(fetched), merge: asStepRun(merged), moved: before !== after }, now());
	}

	/**
	 * `timber publish` for the worktree, while no fetch of the repository runs,
	 * since the push moves the upstream's remote-tracking ref too. Timber
	 * decides what may be pushed: nothing here checks the branch or the remote.
	 * `lease` is Force push's. `stop` is asked once the fetch before it has
	 * ended, right before Timber starts: what it answers is the result, and
	 * nothing runs.
	 */
	async function publish(action: "push" | "force-push", { repository, worktree }: ActionRun, lease?: string, stop?: () => Promise<SyncActionResult | null>): Promise<SyncActionResult> {
		const status = await timber();
		if (status.state !== "ready") return syncNotRun(action, `${describeTimberStatus(status)}.`);
		const result = await whileNotFetching(repository, async () => await stop?.() ?? readPublishResult(await runTimberWithResultFile({
			executable: status.path,
			command: "publish",
			arguments: resultFile => publishResultArguments(worktree.path, resultFile, lease),
			folder: repository,
			...(environment ? { environment } : {}),
			...(temporaryRoot === undefined ? {} : { temporaryRoot }),
		}), worktree.path, action));
		return result ?? syncNotRun(action, `${repository} is not a repository in this app's list.`);
	}
	const push = (run: ActionRun) => publish("push", run);

	/**
	 * Push with the lease the dialog showed, which only Timber judges: that the
	 * remote is still there, and that the branch is not a default one. Nothing
	 * runs when the branch is not the one, at the commit, the dialog showed.
	 */
	async function forcePush(run: ActionRun): Promise<SyncActionResult> {
		const { worktree, target } = run;
		if (!isForcePushTarget(target) || !isCommitHash(target.lease)) return syncNotRun("force-push", LEASE_MISSING);
		if (target.branch !== worktree.branch) return syncNotRun("force-push", `${worktree.path} is not on ${target.branch} now. ${REOPEN_FORCE_PUSH}`);
		// The lease guards only the remote's side: a commit made while a fetch was waited for is not pushed unseen.
		return publish("force-push", run, target.lease, async () => await head(worktree.path) === target.commit ? null : syncNotRun("force-push", `${target.branch} moved since the dialog opened. ${REOPEN_FORCE_PUSH}`));
	}

	const runAlign = createAlign({ runGit, fetch, now });
	async function align({ repository, worktree, target }: ActionRun): Promise<SyncActionResult> {
		return isAlignTarget(target) ? runAlign({ repository, worktree, target }) : syncNotRun("align", "The request does not say which commit Align moves the branch from.");
	}

	/** Each action's runner. */
	const runners: Record<SyncActionKind, (run: ActionRun) => Promise<SyncActionResult>> = { pull, push, align, "force-push": forcePush };

	async function run(request: SyncActionRequest): Promise<SyncActionResult> {
		const { action, repository, worktree, target } = (request ?? {}) as Partial<SyncActionRequest>;
		// Only text becomes an argument: the request comes over the bridge.
		if (!isSyncActionKind(action)) return syncNotRun("pull", "The request names no sync action this app knows.");
		if (typeof repository !== "string" || typeof worktree !== "string" || !isActionTarget(target)) {
			return syncNotRun(action, "The request for a sync action is not complete.");
		}
		if (action === "pull" && isNoUpstream(target)) return syncNotRun(action, "Pull needs an upstream to pull from.");
		if (action === "force-push" && !isForcePushTarget(target)) return syncNotRun(action, LEASE_MISSING);
		return turns.inTurn(repository, async (): Promise<SyncActionResult> => {
			try {
				const found = await findListedWorktree(findRepository, repository, worktree, "Nothing was run.");
				if (!found.ok) return { outcome: "failed", action, ran: false, failure: { command: null, diagnostic: found.message, output: null } };
				const listed = found.worktree;
				if (listed.branch === null) return syncNotRun(action, `${worktree} is not on a branch.`);
				// The commands shown are the commands that run. When the upstream changed since, the person has not seen these.
				const mismatch = targetMismatch({ ...listed, branch: listed.branch }, target);
				if (mismatch !== null) return syncNotRun(action, mismatch);
				// The target as Git reads it now, which matched, not the request's object as it came over the bridge.
				const now = isNoUpstream(target) ? NO_UPSTREAM : syncTargetOf(listed.sync)!;
				const named = isNoUpstream(now) ? now : { ...now, ...addedTo(target) };
				return await runners[action]({ repository, worktree: listed, target: named });
			} catch (error) {
				return { outcome: "failed", action, ran: true, failure: { command: null, diagnostic: `The sync action stopped: ${messageOf(error)}. Check the worktree before trying again.`, output: null } };
			}
		});
	}

	return { run };
}

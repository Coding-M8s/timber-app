import { readFetchFailure, type FetchFailure, withoutCredentials } from "./git-fetch";
import { makeBackupArguments, moveCheckoutArguments } from "./backup-branch";
import { describeCommandLine } from "./command-line";
import type { SyncState, TimberFailure } from "./model";
import { publishResultArguments } from "./timber-publish";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "./timber-result";

/**
 * Sync actions: commands that bring a worktree's branch and its upstream
 * together, started from the worktree's row. Pull fast-forwards a branch that
 * is behind; Push publishes a branch that is ahead, or one that was never
 * published and has commits no remote has; Align moves a branch to an
 * upstream that was rewritten; Force push replaces an upstream with a branch
 * that was rewritten here. Each is one entry in
 * `SYNC_ACTIONS`. Pure: the interface words the commands from the same
 * functions the main process runs them from (see src/bun/sync-actions.ts), so
 * the commands shown are the commands that run.
 *
 * Pull and Align run Git directly: Timber has no command for them, and they
 * never create, rebase, or remove a worktree. Push and Force push run `timber
 * publish`, which owns every rule about what may be pushed. None ever asks
 * for credentials or creates a merge commit, and Push never force-pushes.
 * Align takes commits off a local branch: those that were never on the
 * upstream are kept on a backup branch first. Force push alone takes commits
 * off a remote branch, and only while it is at the commit the dialog showed.
 */

export const SYNC_ACTION_KINDS = ["pull", "push", "align", "force-push"] as const;
export type SyncActionKind = typeof SYNC_ACTION_KINDS[number];

/** The sync actions a phone offers and may ask for. Align and Force push are the desktop's alone. */
export const PHONE_SYNC_ACTIONS = ["pull", "push"] as const satisfies readonly SyncActionKind[];
export type PhoneSyncAction = typeof PHONE_SYNC_ACTIONS[number];

export const isPhoneSyncAction = (value: unknown): value is PhoneSyncAction => (PHONE_SYNC_ACTIONS as readonly unknown[]).includes(value);

export const isSyncActionKind = (value: unknown): value is SyncActionKind => typeof value === "string" && (SYNC_ACTION_KINDS as readonly string[]).includes(value);

/** What a sync action's commands name: the branch's remote and the upstream's full ref, as the list read them. */
export interface SyncTarget {
	/** Such as `origin`. */
	remote: string;
	/** Such as `refs/remotes/origin/feat/login`. */
	upstreamRef: string;
}

/**
 * What Push names for a branch with no upstream yet: `timber publish` picks
 * the remote, pushes the branch under its own name, and sets its upstream.
 */
export interface NoUpstreamTarget {
	kind: "no-upstream";
}

export const NO_UPSTREAM: NoUpstreamTarget = { kind: "no-upstream" };

/**
 * What Align names beside the upstream: the branch, its commit when the
 * commands were shown, and the backup branch (`backupBranchName` in
 * ./backup-branch.ts) for the commits that were never on the upstream, or null
 * when it has none. Nothing runs when the branch moved since.
 */
export interface AlignTarget extends SyncTarget {
	branch: string;
	commit: string;
	backup: string | null;
}

/**
 * What Force push names beside the upstream: the branch, its commit when the
 * dialog opened, and the upstream's commit then, which is all the push may
 * replace (`--force-with-lease`). Nothing runs when the branch moved since.
 */
export interface ForcePushTarget extends SyncTarget {
	branch: string;
	commit: string;
	lease: string;
}

/** What a request names: an upstream on a remote, that and what Align or Force push needs, or no upstream yet. */
export type ActionTarget = SyncTarget | AlignTarget | ForcePushTarget | NoUpstreamTarget;

export const isAlignTarget = (target: ActionTarget): target is AlignTarget => "backup" in target;

export const isForcePushTarget = (target: ActionTarget): target is ForcePushTarget => "lease" in target;

export const isNoUpstream = (target: ActionTarget): target is NoUpstreamTarget => "kind" in target && target.kind === "no-upstream";

/** Run one sync action in one worktree. */
export interface SyncActionRequest {
	action: SyncActionKind;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. Git runs there. */
	worktree: string;
	/**
	 * The remote and upstream the shown commands named, or no upstream yet for
	 * a Push that publishes the branch. The main process reads them from Git
	 * again and runs nothing when they no longer match, such as a branch that
	 * gained an upstream since.
	 */
	target: ActionTarget;
}

/**
 * One command of an action: the program it runs, everything after the
 * program's name, and whether it reaches a remote. A Timber step shows
 * `RESULT_FILE_PLACEHOLDER` where the real run puts a fresh result file.
 */
export interface SyncStep {
	program: "git" | "timber";
	args: string[];
	network: boolean;
}

/**
 * Whether a remote name can be one argument of `git fetch` as it is: Git
 * would read one that starts with a dash as an option. The command stays
 * exactly `git fetch <remote>`, as shown, so such a remote is refused instead.
 */
export function isUsableRemote(remote: string): boolean {
	return remote !== "" && !remote.startsWith("-") && !/[\0\n]/.test(remote);
}

/** Whether a full ref names a remote-tracking branch of `remote`. */
export function isUpstreamRefOf(remote: string, upstreamRef: string): boolean {
	const prefix = `refs/remotes/${remote}/`;
	return upstreamRef.startsWith(prefix) && upstreamRef.length > prefix.length && !/[\0\n]/.test(upstreamRef);
}

/** The target of a sync state, or null when it does not name a remote-tracking upstream the commands can use. */
export function syncTargetOf(sync: SyncState | null): SyncTarget | null {
	if (sync?.kind !== "tracking" || sync.remote === undefined || sync.upstreamRef === undefined) return null;
	if (!isUsableRemote(sync.remote) || !isUpstreamRefOf(sync.remote, sync.upstreamRef)) return null;
	return { remote: sync.remote, upstreamRef: sync.upstreamRef };
}

/** Whether a branch was never published and has commits no remote has, so Push publishes it. */
export function isPublishable(sync: SyncState | null): sync is { kind: "unpublished"; unpushed: number } {
	return sync?.kind === "unpublished" && sync.unpushed !== undefined && sync.unpushed > 0;
}

/**
 * What an action's commands name for a branch in this sync state: no upstream
 * yet for a Push that publishes the branch, and otherwise its upstream on a
 * remote. Null when there is nothing to name.
 */
export function actionTargetOf(action: SyncActionKind, sync: SyncState | null): ActionTarget | null {
	if (action === "push" && isPublishable(sync)) return NO_UPSTREAM;
	return syncTargetOf(sync);
}

/**
 * Pull: fetch the remote, then fast-forward the branch to its upstream. Online
 * this is what `git pull --ff-only` does. The merge runs even when the fetch
 * failed, on the commits of the last fetch that worked, which are the ones the
 * behind count was made from. `--no-autostash` keeps Git from putting local
 * changes away and back: when they are in the way, Git refuses and leaves them.
 */
function pullSteps(target: ActionTarget): SyncStep[] {
	// Pull needs an upstream to fetch and fast-forward to. It is never offered without one.
	if (isNoUpstream(target)) return [];
	return [
		{ program: "git", args: ["fetch", target.remote], network: true },
		{ program: "git", args: ["merge", "--ff-only", "--no-autostash", target.upstreamRef], network: false },
	];
}

/**
 * Align: fetch the remote; keep the commits that were never on the upstream
 * on the backup branch, when there are any; then move the branch to its
 * upstream. Unlike Pull, nothing after the fetch runs when it failed. Git
 * refuses the move instead of losing a change that is not committed.
 */
function alignSteps(target: ActionTarget): SyncStep[] {
	if (!isAlignTarget(target)) return [];
	const { remote, upstreamRef, branch, backup } = target;
	return [
		{ program: "git", args: ["fetch", remote], network: true },
		...(backup === null ? [] : [{ program: "git" as const, args: makeBackupArguments(backup, branch), network: false }]),
		{ program: "git", args: moveCheckoutArguments(upstreamRef), network: false },
	];
}

/**
 * Align can be chosen for a branch that diverged from its upstream, whoever
 * rewrote it, and for one whose upstream only dropped commits it still has.
 */
function alignApplies(sync: SyncState | null): boolean {
	if (sync?.kind !== "tracking" || syncTargetOf(sync) === null) return false;
	return (sync.ahead > 0 && sync.behind > 0) || sync.rewrittenBy === "them";
}

/** Whether the row suggests Align: only when Git's reflogs say someone else rewrote the upstream. */
export function suggestsAlign(sync: SyncState | null): boolean {
	return alignApplies(sync) && sync?.kind === "tracking" && sync.rewrittenBy === "them";
}

/**
 * The row offers Pull only to a branch that is behind and not ahead, whose
 * upstream was not rewritten. The Pull that takes Rebase's place on a
 * primary checkout whose base is its upstream does not ask this (see
 * `pullInsteadOfRebase` in ../mainview/sync-action-format.ts).
 */
function pullApplies(sync: SyncState | null): boolean {
	return sync?.kind === "tracking" && sync.behind > 0 && sync.ahead === 0 && sync.forcePushed === undefined && syncTargetOf(sync) !== null;
}

/**
 * Push: `timber publish` for the worktree's registered path, the same command
 * for either target. Timber pushes the branch under its own name to its
 * upstream, or, with none yet, to the configured or only remote and sets the
 * upstream. It never forces, never prompts, and refuses a remote branch that
 * has moved on, and a remote it cannot pick.
 */
function pushSteps(_target: ActionTarget, worktree: string): SyncStep[] {
	return [{ program: "timber", args: publishResultArguments(worktree, RESULT_FILE_PLACEHOLDER), network: true }];
}

/**
 * Force push: `timber publish` with the lease the dialog showed. Without one
 * there is no step, so it never turns into a plain push.
 */
function forcePushSteps(target: ActionTarget, worktree: string): SyncStep[] {
	if (!isForcePushTarget(target)) return [];
	return [{ program: "timber", args: publishResultArguments(worktree, RESULT_FILE_PLACEHOLDER, target.lease), network: true }];
}

/**
 * Force push can be chosen for a diverged branch that Timber may replace
 * (`forcePushable`), whoever rewrote it.
 */
function forcePushApplies(sync: SyncState | null): boolean {
	if (sync?.kind !== "tracking" || syncTargetOf(sync) === null) return false;
	return sync.forcePushable === true && sync.ahead > 0 && sync.behind > 0;
}

/** Whether the row suggests Force push: only when Git's reflogs say the branch was rewritten here. */
export function suggestsForcePush(sync: SyncState | null): boolean {
	return forcePushApplies(sync) && sync?.kind === "tracking" && sync.rewrittenBy === "you";
}

/**
 * Push is offered to a branch that is ahead and not behind, whose upstream
 * was not rewritten: one that is behind or diverged would be refused, and one
 * whose upstream was force-pushed needs a look first. One whose upstream
 * dropped commits gets Align: a push would bring them back. It is offered too to a
 * branch that was never published and has commits no remote has
 * (`isPublishable`). One with none of its own keeps "local only".
 */
function pushApplies(sync: SyncState | null): boolean {
	if (isPublishable(sync)) return true;
	return sync?.kind === "tracking" && sync.ahead > 0 && sync.behind === 0 && sync.forcePushed === undefined && sync.rewrittenBy !== "them" && syncTargetOf(sync) !== null;
}

/** What each sync action runs, for a target and the worktree's registered path, and when it is offered. Each has a runner in the main process. */
export interface SyncActionSpec {
	steps(target: ActionTarget, worktree: string): SyncStep[];
	applies(sync: SyncState | null): boolean;
}

export const SYNC_ACTIONS: Readonly<Record<SyncActionKind, SyncActionSpec>> = {
	pull: { steps: pullSteps, applies: pullApplies },
	push: { steps: pushSteps, applies: pushApplies },
	align: { steps: alignSteps, applies: alignApplies },
	"force-push": { steps: forcePushSteps, applies: forcePushApplies },
};

/** The steps of an action for a target, in the worktree at this registered path. */
export function syncActionSteps(action: SyncActionKind, target: ActionTarget, worktree: string): SyncStep[] {
	return SYNC_ACTIONS[action].steps(target, worktree);
}

/** Whether an action is offered for a branch in this sync state. */
export function syncActionApplies(action: SyncActionKind, sync: SyncState | null): boolean {
	return SYNC_ACTIONS[action].applies(sync);
}

/** The actions offered for a branch in this sync state, in the order of `SYNC_ACTION_KINDS`. */
export function applicableSyncActions(sync: SyncState | null): SyncActionKind[] {
	return SYNC_ACTION_KINDS.filter(action => syncActionApplies(action, sync));
}

/** One step as a command line, for showing before it runs. */
export function describeSyncStep(step: SyncStep): string {
	return step.program === "timber" ? describeTimberCommand(step.args) : describeCommandLine(["git", ...step.args]);
}

/**
 * Why an action was refused before it changed anything:
 * - `diverged`: Git refused a fast-forward because the branch has commits its
 *   upstream does not. Rebase is the way on, except where the upstream is
 *   the branch's own base (see ./fallback-base.ts).
 * - `local-changes`: Git refused a move because changed or untracked files
 *   would be overwritten, or Align found uncommitted changes.
 * - `timber-refused`: Timber refused a push, such as one to a remote branch
 *   that moved on. Its diagnostic says why.
 */
export type SyncRefusal = "diverged" | "local-changes" | "timber-refused";

/** Where Align left a branch, and the backup branch with the commits only it had, or null when it had none. */
export interface Aligned {
	branch: string;
	commit: string;
	backup: { branch: string; commit: string } | null;
}

/** How one sync action ended. */
export type SyncActionResult =
	/**
	 * The last command worked. `moved` is false when the branch already had
	 * every commit of its upstream. `fetchFailure` is set when the fetch did
	 * not work and the branch moved to the commits of the last fetch instead.
	 * `aligned` is Align's: where the branch is now, and the backup branch it made.
	 * `replaced` is Force push's: Timber's record says commits on the remote were replaced.
	 */
	| { outcome: "done"; action: SyncActionKind; moved: boolean; fetchFailure: FetchFailure | null; aligned?: Aligned; replaced?: true }
	/** Git or Timber refused for a reason it checks before changing anything, so nothing changed. `failure` holds what it said. */
	| { outcome: "refused"; action: SyncActionKind; reason: SyncRefusal; fetchFailure: FetchFailure | null; failure: TimberFailure }
	/**
	 * It failed. `ran` is false only when the app refused before it ran
	 * anything. One that ran, for a reason Git does not check first, can have
	 * changed files: `failure` says to check the worktree.
	 */
	| { outcome: "failed"; action: SyncActionKind; ran: boolean; failure: TimberFailure };

/** What one Git run ended with, as the main process saw it. `exitCode` is null when Git could not start or was stopped. */
export interface SyncStepRun {
	exitCode: number | null;
	stdout: string;
	stderr: string;
}

/** Read why Git refused a fast-forward from what it printed, or null when it is not one Git checks before changing anything. */
export function readSyncRefusal(stderr: string): SyncRefusal | null {
	if (/not possible to fast-forward/i.test(stderr) || /diverging branches can't be fast-forwarded/i.test(stderr)) return "diverged";
	if (/would be overwritten by (?:merge|checkout)/i.test(stderr) || /untracked working tree files would be/i.test(stderr)) return "local-changes";
	return null;
}

/** A refusal from before anything ran. Nothing was changed. */
export function syncNotRun(action: SyncActionKind, diagnostic: string): SyncActionResult {
	return { outcome: "failed", action, ran: false, failure: { command: null, diagnostic: `${diagnostic} Nothing was run.`, output: null } };
}

export function outputOf(run: SyncStepRun): { text: string; truncated: boolean } | null {
	const text = withoutCredentials([run.stdout, run.stderr].filter(part => part.trim() !== "").join("\n")).trim();
	return text === "" ? null : { text, truncated: false };
}

/**
 * Read a pull from its two runs. `fetch` is the run of the first step and
 * `merge` of the second; `moved` says whether the branch's commit changed. `at`
 * dates a failed fetch.
 */
export function readPullRuns(target: SyncTarget, runs: { fetch: SyncStepRun; merge: SyncStepRun; moved: boolean }, at: number): SyncActionResult {
	const [fetchStep, mergeStep] = pullSteps(target) as [SyncStep, SyncStep];
	const fetchFailure = runs.fetch.exitCode === 0 ? null : readFetchFailure(runs.fetch.stderr, at);
	const { merge } = runs;
	const command = describeSyncStep(mergeStep);
	if (merge.exitCode === 0) return { outcome: "done", action: "pull", moved: runs.moved, fetchFailure };
	const output = outputOf(merge);
	if (merge.exitCode === null) {
		return { outcome: "failed", action: "pull", ran: true, failure: { command, diagnostic: "Git did not finish the fast-forward. Check the worktree before trying again.", output } };
	}
	const reason = readSyncRefusal(merge.stderr);
	const said = output?.text.split("\n").map(line => line.trim()).find(line => /^(?:fatal|error):/i.test(line));
	if (reason !== null) return { outcome: "refused", action: "pull", reason, fetchFailure, failure: { command, diagnostic: said ?? `${command} was refused.`, output } };
	// Git may have stopped partway through updating files: nothing here can promise that nothing changed.
	const stopped = said ?? `${describeSyncStep(fetchStep)} then ${command} stopped with exit code ${merge.exitCode}.`;
	const sentence = /[.!?]$/.test(stopped) ? stopped : `${stopped}.`;
	return { outcome: "failed", action: "pull", ran: true, failure: { command, diagnostic: `${sentence} Check the worktree before trying again.`, output } };
}

// The window's removals of worktrees (issues 690, 1404): the queue of Clean up merged, the waiting, running, and failed
// records, what the main process is told of them, and the toast that says how they ended. Only this module writes
// `removals`. What phones have waiting or removing is mirrored in `phoneRemovals`, and none of it is run or reported from
// here: the phones' queue is src/bun/removals.ts.
import type { Engine } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import type { Repository, TimberFailure, Worktree } from "../../shared/model";
import { BEING_REMOVED_ALREADY, type RemovalRow, removalOf } from "../../shared/removals";
import { type DoneApplyRequest, type DoneApplyResult, type DonePreview, doneRemovedWorktree } from "../../shared/timber-done";
import { describeCleanUpEnded } from "../clean-up-format";
import { type ReviewLeft, describeDone, describeRemovalFailed, describeReviewOutcome, describeReviewsLeft, withReviewOutcome } from "../done-format";
import { worktreeLabel } from "../format";
import { describePickedEnded } from "../sidebar-picks";
import type { CleanUpItem } from "./clean-up-session";
import { type AppState, type Removal, isBeingRemoved, removalAt } from "./state";

export interface RemovalsHost {
	engine: Pick<Engine, "applyDone" | "reportRemovals">;
	state(): Pick<AppState, "repositories" | "removals" | "phoneRemovals" | "dialog">;
	update(change: Partial<Pick<AppState, "removals" | "phoneRemovals" | "dialog">>): void;
	showToast(text: string, problem?: boolean): void;
	/** Read a repository's list again. */
	reload(repository: string): Promise<void>;
	/** Timber removed the worktree at this path: drop its sleeping chips and pane layout, and any session still there. */
	removed(repository: string, path: string): void;
}

/** A removal's failure, led by the review when the remote would not delete it: Timber reports that after the worktree and branch are gone (issue 688). */
function failureWithReview(result: Extract<DoneApplyResult, { outcome: "failed" }>): TimberFailure {
	const { review, failure } = result;
	return review?.kind === "failed" ? { ...failure, diagnostic: `${describeReviewOutcome(review)}. ${failure.diagnostic}` } : failure;
}

/** How a run of removals went so far, by the names of the worktrees in the list. */
interface RemovalTally {
	removed: number;
	failed: string[];
	reviewsLeft: ReviewLeft[];
}

/** Count how one removal of a run ended. A review Timber kept is news only when its preview, `shown`, said it may be deleted. */
function countRemoval(tally: RemovalTally, label: string, result: DoneApplyResult, shown: DonePreview): void {
	if (doneRemovedWorktree(result)) tally.removed++;
	else tally.failed.push(label);
	const { review } = result;
	if (review?.kind === "failed") tally.reviewsLeft.push({ label, outcome: review });
	const kept = review?.kind === "failed" ? review.kept : review;
	if (kept?.kind === "kept" && shown.review !== null) tally.reviewsLeft.push({ label, outcome: kept });
}

/** Every removal but the one of the worktree at this registered path in this repository. */
const removalsBut = (removals: readonly Removal[], repository: string, path: string) =>
	removals.filter(removal => removal.repository !== repository || removal.worktree.path !== path);

const toastOf = (worktree: Worktree, shown: DonePreview) => describeDone(worktreeLabel(worktree), shown);

/**
 * The removals that still mean something after the list changed. A failed
 * one goes when its repository left the list. A failed one whose worktree
 * left the list becomes gone, and a gone one goes when a worktree is listed
 * at that path again, because that is another worktree. A running or
 * waiting one always stays: whatever runs it takes it away.
 */
export function reconcileRemovals(repositories: readonly Repository[], removals: readonly Removal[]): readonly Removal[] {
	let changed = false;
	const kept: Removal[] = [];
	for (const removal of removals) {
		const { status } = removal;
		if (status.kind === "running" || status.kind === "waiting") {
			kept.push(removal);
			continue;
		}
		const repository = repositories.find(candidate => candidate.path === removal.repository);
		const listed = repository?.worktrees.some(worktree => worktree.path === removal.worktree.path) ?? false;
		// A repository whose worktrees could not be read keeps its last list, so this is only about lists that were read.
		if (!repository || (status.gone && listed)) {
			changed = true;
			continue;
		}
		if (!status.gone && !listed) {
			changed = true;
			kept.push({ ...removal, status: { ...status, gone: true } });
			continue;
		}
		kept.push(removal);
	}
	return changed ? kept : removals;
}

export function createRemovals(host: RemovalsHost) {
	const { engine, state, update, showToast } = host;

	/** What was last told the main process of the window's removals, or null before the first time. */
	let reported: string | null = null;

	/** The main process keeps phones off what the window removes or has waiting (issue 1346). */
	function report(): void {
		const rows = state().removals.flatMap(({ repository, worktree, status }): RemovalRow[] => status.kind === "failed" ? [] : [{ repository, path: worktree.path, status: status.kind === "running" ? "removing" : "waiting" }]);
		const said = JSON.stringify(rows);
		if (said === reported) return;
		reported = said;
		try {
			engine.reportRemovals(rows);
		} catch {
			// Told again with the next change.
			reported = null;
		}
	}

	/**
	 * What the phones have waiting or removing now. A worktree that left it is
	 * held until its repository was read again, so a removed one never shows as
	 * one to remove.
	 */
	async function followPhones(rows: readonly RemovalRow[]): Promise<void> {
		const gone = state().phoneRemovals.filter(was => removalOf(rows, was.repository, was.path) === null);
		update({ phoneRemovals: [...rows, ...gone] });
		if (gone.length === 0) return;
		await Promise.all([...new Set(gone.map(row => row.repository))].map(repository => host.reload(repository)));
		update({ phoneRemovals: state().phoneRemovals.filter(row => !gone.includes(row)) });
	}

	/** A failed removal that no longer matches the list goes with the list change that ended it: what that changes, or null. */
	function settled(): { removals: readonly Removal[] } | null {
		const { repositories, removals } = state();
		if (removals.length === 0) return null;
		const kept = reconcileRemovals(repositories, removals);
		return kept === removals ? null : { removals: kept };
	}

	async function apply(request: DoneApplyRequest): Promise<DoneApplyResult> {
		// The main process ended the worktree's sessions before Timber ran (issue 1367). This drops its sleeping chips and
		// pane layout, and any session still there. Read before the list is read again, which no longer has the worktree.
		const ending = () => host.removed(request.repository, request.path);
		try {
			const result = await engine.applyDone(request);
			if (doneRemovedWorktree(result)) ending();
			return result;
		} catch (error) {
			// The command may have run, or may still be running. Only the list can say what is there now.
			const diagnostic = `The removal did not answer, so what it did is unknown: ${messageOf(error)}`;
			return { outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await host.reload(request.repository);
		}
	}

	/** Whether the open dialog is the Done dialog of the worktree at this path, which shows how its removal ends. */
	function doneDialogShows(repository: string, worktree: Worktree): boolean {
		const { dialog, repositories } = state();
		if (dialog?.kind !== "done-worktree" || dialog.repository !== repository) return false;
		if (dialog.worktree === worktree.id) return true;
		const listed = repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === dialog.worktree);
		return listed?.path === worktree.path;
	}

	/** Keep a failure as the worktree's record, unless its repository left the list and has nowhere to show it. */
	function recordFailure(repository: string, worktree: Worktree, toast: string, failure: TimberFailure): boolean {
		const listedRepository = state().repositories.find(candidate => candidate.path === repository);
		const gone = !listedRepository?.worktrees.some(candidate => candidate.path === worktree.path);
		const others = removalsBut(state().removals, repository, worktree.path);
		update({ removals: listedRepository ? [...others, { repository, worktree, toast, status: { kind: "failed", failure, gone } }] : others });
		return listedRepository !== undefined;
	}

	/** `apply`, but none for a worktree a phone has waiting or removing. The main process refuses that one too. */
	async function applyUnlessPhoneHolds(request: DoneApplyRequest): Promise<DoneApplyResult> {
		if (removalOf(state().phoneRemovals, request.repository, request.path) === null) return apply(request);
		return { outcome: "failed", ran: false, failure: { command: null, diagnostic: BEING_REMOVED_ALREADY, output: null } };
	}

	async function remove(request: { repository: string; worktree: Worktree; preview: string; toast: string; announce?: boolean }): Promise<DoneApplyResult | null> {
		const { repository, worktree, preview, toast, announce = true } = request;
		const { path } = worktree;
		if (removalAt(state(), repository, path)?.status.kind === "running") return null;
		// The removal goes on in the background, so its Done dialog gets out of the way at once.
		const closing = doneDialogShows(repository, worktree);
		const record: Removal = { repository, worktree, toast, status: { kind: "running" } };
		// A queued one keeps its place, so the sidebar lists a run in its order.
		const queued = removalAt(state(), repository, path);
		const removals = queued ? state().removals.map(removal => removal === queued ? record : removal) : [...state().removals, record];
		update({ removals, dialog: closing ? null : state().dialog });
		const result = await applyUnlessPhoneHolds({ repository, path, preview });
		// A Done dialog opened for the worktree meanwhile, such as one for a failure before, shows the end itself.
		const watching = doneDialogShows(repository, worktree);
		if (result.outcome === "removed") {
			update({ removals: removalsBut(state().removals, repository, path), dialog: watching ? null : state().dialog });
			// What became of the branch's review is known only now, from the done record (issue 688).
			if (announce) showToast(withReviewOutcome(toast, result.review));
			return result;
		}
		const kept = recordFailure(repository, worktree, toast, failureWithReview(result));
		if (announce && !watching) showToast(describeRemovalFailed(worktreeLabel(worktree), kept), true);
		return result;
	}

	/**
	 * The last run of Clean up merged, in any repository, so the next one waits
	 * for it: this window's runs never run side by side, so their scripts that
	 * run before deletion never compete, even across repositories (issue 690).
	 * The phones' queue (src/bun/removals.ts) does not wait for them.
	 */
	let lastCleanUp: Promise<void> | null = null;

	function cleanUp(request: { repository: string; items: readonly CleanUpItem[]; picked?: boolean }): Promise<void> {
		const { repository } = request;
		const items = request.items.filter(item => !isBeingRemoved(state(), repository, item.worktree.path));
		if (items.length === 0) return Promise.resolve();
		// Queued at once, so their actions are off even while an earlier run, in this repository or another, still works.
		const paths = new Set(items.map(item => item.worktree.path));
		update({
			removals: [
				...state().removals.filter(removal => removal.repository !== repository || !paths.has(removal.worktree.path)),
				...items.map((item): Removal => ({ repository, worktree: item.worktree, toast: toastOf(item.worktree, item.shown), status: { kind: "waiting" } })),
			],
		});
		const before = lastCleanUp;
		// With nothing before it, it starts right away, so its first removal shows as running at once. A run before that failed never holds this one back.
		const picked = request.picked ?? false;
		const run = before ? before.catch(() => {}).then(() => runCleanUp(repository, items, picked)) : runCleanUp(repository, items, picked);
		lastCleanUp = run;
		void run.catch(() => {}).finally(() => {
			if (lastCleanUp === run) lastCleanUp = null;
		});
		return run;
	}

	/** Remove the items one at a time. `picked`: they were picked rows (issue 849), whose toast names each that was not removed. */
	async function runCleanUp(repository: string, items: readonly CleanUpItem[], picked: boolean): Promise<void> {
		const queued = new Set(items.map(item => item.worktree.path));
		const name = state().repositories.find(candidate => candidate.path === repository)?.name ?? repository;
		const tally: RemovalTally = { removed: 0, failed: [], reviewsLeft: [] };
		try {
			for (const item of items) {
				const { path } = item.worktree;
				queued.delete(path);
				// The list as it is now, which each removal before this one read again.
				const listedRepository = state().repositories.find(candidate => candidate.path === repository);
				const worktree = listedRepository?.worktrees.find(candidate => candidate.path === path);
				if (!worktree) {
					update({ removals: removalsBut(state().removals, repository, path) });
					continue;
				}
				const toast = toastOf(worktree, item.shown);
				const result = await remove({ repository, worktree, preview: item.preview, toast, announce: false });
				// Null: a removal of it ran already, which reports for itself.
				if (result) countRemoval(tally, worktreeLabel(worktree), result, item.shown);
			}
		} finally {
			// Whatever is still queued, for example after the repository left the list, is not waiting for anything.
			if (queued.size > 0) update({ removals: state().removals.filter(removal => removal.repository !== repository || !queued.has(removal.worktree.path) || removal.status.kind !== "waiting") });
		}
		announce(name, tally, picked);
	}

	/** The one toast once a run of removals ended, unless it removed nothing and failed nothing. Picked worktrees' names each that failed, and both name each review not deleted. */
	function announce(repository: string, { removed, failed, reviewsLeft }: RemovalTally, picked: boolean): void {
		if (removed + failed.length === 0) return;
		const ended = picked ? describePickedEnded("done", repository, removed, failed) : describeCleanUpEnded(repository, removed, failed.length);
		const reviews = describeReviewsLeft(reviewsLeft);
		showToast(reviews === null ? ended : `${ended} ${reviews}`, failed.length > 0 || reviews !== null);
	}

	/** Put away a failed removal. A running or waiting one stays. */
	function dismiss(repository: string, path: string): void {
		const removal = removalAt(state(), repository, path);
		if (removal?.status.kind === "failed") update({ removals: state().removals.filter(candidate => candidate !== removal) });
	}

	return { apply, remove, cleanUp, dismiss, report, followPhones, settled };
}

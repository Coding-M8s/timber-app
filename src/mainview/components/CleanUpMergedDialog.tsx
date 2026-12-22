import { type ReactNode, useEffect, useId, useState, useSyncExternalStore } from "react";
import type { DialogKind } from "../../shared/dialog-frames";
import type { Repository, Worktree } from "../../shared/model";
import type { AppStore } from "../store/store";
import { DONE_PREVIEW_MINUTES, describeDonePreview } from "../../shared/timber-done";
import { describeCleanUpCommands, describeCleanUpSessionsTotal, describeCleanUpSubmit, describeCleanUpTitle, describeReadyEffect, describeReadySessions, mergedCandidates } from "../clean-up-format";
import { BEING_REMOVED_REASON, CLEAN_UP_DELETES_REVIEWS_NOTE, CLEAN_UP_REVIEWS_NOTE, CLEAN_UP_REVIEW_SWITCH_HINT, CLEAN_UP_REVIEW_SWITCH_LABEL, DONE_REMOTE_NOTE, describeReviewEffect } from "../done-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore } from "../store/react";
import { type CleanUpItem, type CleanUpRow, type CleanUpSessionState, cleanUpOptions, createCleanUpSession, previewedRows, readyRows, tickedRows } from "../store/clean-up-session";
import { type AppState, type DialogRequest, isBeingRemoved, runningSessionCount } from "../store/state";
import { cleanUpReviewOf } from "./done-dialog-parts";
import { OperationDialog } from "./OperationDialog";

export interface CleanUpMergedDialogViewProps {
	/** The repository's name in the list. */
	repository: string;
	session: CleanUpSessionState;
	/** Whether the worktree at this path is being removed or waits for it, so its own Done dialog cannot open. */
	beingRemoved: (path: string) => boolean;
	/** How many sessions run in the worktree now, which removing it ends. */
	runningSessions: (worktree: Worktree) => number;
	/** "Delete my reviews for everyone" was turned on or off. */
	onDeletesReviews: (on: boolean) => void;
	onRefresh: () => void;
	/** Open the single Done dialog for a skipped worktree, in place of this one. */
	onOpenDone: (row: CleanUpRow) => void;
	/** Tick or untick the Ready row of the worktree at this path. */
	onTick: (path: string, ticked: boolean) => void;
	/** Tick every row, or untick every one (`CleanUpSession.tickAll`). */
	onTickAll: (ticked: boolean) => void;
	onRemove: () => void;
	onClose: () => void;
}

function SkippedRow({ row, beingRemoved, onOpenDone }: { row: Extract<CleanUpRow, { kind: "skipped" }>; beingRemoved: boolean; onOpenDone: () => void }) {
	const label = worktreeLabel(row.worktree);
	return (
		<li className="clean-up-row">
			<span className="clean-up-name">{label}</span>
			<span className="path">{row.worktree.path}</span>
			<span className="clean-up-reason">{row.reason}</span>
			{row.failure && <span className="clean-up-reason">Timber says: {row.failure.diagnostic}</span>}
			<button
				type="button"
				className="text-button clean-up-open"
				aria-haspopup="dialog"
				aria-label={`Open Done for ${label}`}
				disabled={beingRemoved}
				title={beingRemoved ? BEING_REMOVED_REASON : `Review ${label} in its own Done dialog`}
				onClick={onOpenDone}
			>
				Open Done
			</button>
		</li>
	);
}

/**
 * The dialog around Clean up merged's rows, for one repository or a group,
 * and around the Done of picked worktrees (issue 849): Remove counts the
 * ticked Ready rows, `ticked` their paths, and is off at none or while a
 * preview is still asked for. `cancelLabel` is Cancel unless given, such as
 * Keep under "Delete anyway?".
 */
export function CleanUpFrame({ kind, title, cancelLabel, ticked, ready, loading, onRemove, onClose, children }: { kind: DialogKind; title: string; cancelLabel?: string; ticked: readonly string[]; ready: number; loading: number; onRemove: () => void; onClose: () => void; children: ReactNode }) {
	return (
		<OperationDialog
			kind={kind}
			title={title}
			command={describeCleanUpCommands(ticked, ready)}
			submission={{ running: false, failure: null }}
			submitLabel={describeCleanUpSubmit(ticked.length)}
			runningLabel="Starting the removals"
			failureTitle="Nothing was removed"
			canSubmit={ticked.length > 0 && loading === 0}
			destructive
			{...(cancelLabel === undefined ? {} : { cancelLabel })}
			onSubmit={onRemove}
			onClose={onClose}
		>
			<div className="done-preview clean-up" aria-live="polite">
				{children}
			</div>
		</OperationDialog>
	);
}

/** How many worktrees are still being previewed, or nothing once none is. */
export function CleanUpLoading({ count }: { count: number }) {
	if (count === 0) return null;
	return (
		<p className="done-line" role="status">
			Asking Timber what removing {count === 1 ? "1 worktree" : `${count} worktrees`} would do. Nothing is removed by asking.
		</p>
	);
}

/** "Delete my reviews for everyone" (issue 1183), or nothing when `on` is null: no row has a review it could delete. */
export function CleanUpReviewSwitch({ on, onChange }: { on: boolean | null; onChange: (on: boolean) => void }) {
	const hint = useId();
	if (on === null) return null;
	return (
		<div className="done-review" role="group" aria-label="Reviews">
			<label className="done-check">
				<input type="checkbox" role="switch" checked={on} aria-describedby={hint} onChange={event => onChange(event.target.checked)} />
				<span>{CLEAN_UP_REVIEW_SWITCH_LABEL}</span>
			</label>
			<p id={hint} className="done-hint">{CLEAN_UP_REVIEW_SWITCH_HINT}</p>
		</div>
	);
}

/** What a Ready row says of its branch's review: a warning when it may be deleted, a plain line when Timber keeps it though asked, or nothing. */
function ReadyReview({ row }: { row: Extract<CleanUpRow, { kind: "ready" }> }) {
	const effect = describeReviewEffect(row.preview, row.review !== "keep");
	return effect && <span className={row.preview.review === null ? "clean-up-reason" : "done-warning"}>{effect}</span>;
}

/** The Ready title with its count, and Select all and Select none while there is a Ready row. `label` names the buttons' group. */
export function CleanUpReadyHead({ count, label, onTickAll }: { count: number; label: string; onTickAll: (ticked: boolean) => void }) {
	return (
		<div className="clean-up-ready-head">
			<p className="done-files-title">Ready ({count})</p>
			{/* Never disabled: a button that disabled itself on a key press would drop the keyboard. */}
			{count > 0 && (
				<div className="clean-up-select" role="group" aria-label={label}>
					<button type="button" className="text-button" onClick={() => onTickAll(true)}>Select all</button>
					<button type="button" className="text-button" onClick={() => onTickAll(false)}>Select none</button>
				</div>
			)}
		</div>
	);
}

/** The Ready rows of one session, each with its box, or why there is none. `label` names the list. */
export function CleanUpReadyList({ session, label, loading, runningSessions, onTick }: { session: CleanUpSessionState; label: string; loading: boolean; runningSessions: (worktree: Worktree) => number; onTick: (path: string, ticked: boolean) => void }) {
	const ready = readyRows(session);
	if (ready.length === 0) return <p className="done-line">{loading ? "None yet." : "None. Every worktree below needs its own look."}</p>;
	return (
		<ul className="clean-up-list" aria-label={label}>
			{ready.map(row => {
				const sessions = describeReadySessions(runningSessions(row.worktree));
				return (
					<li key={row.worktree.path} className="clean-up-row">
						<label className="done-check clean-up-name">
							<input type="checkbox" checked={!session.unticked.has(row.worktree.path)} onChange={event => onTick(row.worktree.path, event.target.checked)} />
							<span>{worktreeLabel(row.worktree)}</span>
						</label>
						<span className="path">{row.worktree.path}</span>
						<span className="clean-up-reason">{describeReadyEffect(row.worktree)}</span>
						<ReadyReview row={row} />
						{row.loss && <span className="done-warning">{row.loss}</span>}
						{row.warning && <span className="done-warning">{row.warning}</span>}
						{sessions && <span className="done-warning">{sessions}</span>}
					</li>
				);
			})}
		</ul>
	);
}

/** The Skipped rows of one session, with their title, or nothing when there is none. `label` names the list. */
export function CleanUpSkippedList({ session, label, beingRemoved, onOpenDone }: { session: CleanUpSessionState; label: string; beingRemoved: (path: string) => boolean; onOpenDone: (row: CleanUpRow) => void }) {
	const skipped = session.rows.filter((row): row is Extract<CleanUpRow, { kind: "skipped" }> => row.kind === "skipped");
	if (skipped.length === 0) return null;
	return (
		<>
			<p className="done-files-title">Skipped ({skipped.length})</p>
			<ul className="clean-up-list" aria-label={label}>
				{skipped.map(row => (
					<SkippedRow key={row.worktree.path} row={row} beingRemoved={beingRemoved(row.worktree.path)} onOpenDone={() => onOpenDone(row)} />
				))}
			</ul>
		</>
	);
}

/** What the dialog says under the rows: what Remove does and ends, for the `ticked` rows, how long the previews hold, and every preview command. */
export function CleanUpFoot({ sessionsTotal, ticked, previewed, loading, onRefresh }: { sessionsTotal: string | null; ticked: ReturnType<typeof tickedRows>; previewed: readonly CleanUpRow[]; loading: boolean; onRefresh: () => void }) {
	return (
		<>
			<p className="done-line">Ignored files in each folder are deleted with it, as Done does by default.</p>
			{ticked.some(row => row.preview.review !== null)
				? <p className="done-line">{CLEAN_UP_DELETES_REVIEWS_NOTE}</p>
				: <><p className="done-line">{DONE_REMOTE_NOTE}</p><p className="done-line">{CLEAN_UP_REVIEWS_NOTE}</p></>}
			<p className="done-line">Remove starts the removals in the background, one at a time, and closes this dialog. Each row in the sidebar shows how its removal ends.</p>
			{sessionsTotal && <p className="done-warning" role="note">{sessionsTotal}</p>}
			<p className="done-hint">Timber accepts each preview for {DONE_PREVIEW_MINUTES} minutes from now. A worktree whose turn comes later than that is not removed, and its row says so.</p>
			<div className="done-preview-foot">
				<pre className="dialog-command" aria-label="Preview commands">{previewed.map(row => describeDonePreview(row.worktree.path, cleanUpOptions(row.review))).join("\n")}</pre>
				{!loading && <button type="button" className="button quiet done-refresh" onClick={onRefresh}>Preview again</button>}
			</div>
		</>
	);
}

/**
 * What the Clean up merged dialog shows for a given state. It holds no state
 * of its own (see `CleanUpMergedDialog` below for that).
 *
 * Every candidate is a row: Ready, Skipped with the reason, or still being
 * previewed. Each Ready row has a box, ticked unless it was unticked, and
 * only the ticked ones are removed. The commands Remove runs are shown in
 * full, one per ticked row, and Remove is the only thing that removes
 * anything.
 */
export function CleanUpMergedDialogView(props: CleanUpMergedDialogViewProps) {
	const { repository, session, beingRemoved, runningSessions, onDeletesReviews, onRefresh, onOpenDone, onTick, onTickAll, onRemove, onClose } = props;
	const ready = readyRows(session);
	const ticked = tickedRows(session);
	// Remove leaves an unticked worktree, so its sessions keep running.
	const sessionsTotal = describeCleanUpSessionsTotal(ticked.reduce((total, row) => total + runningSessions(row.worktree), 0));
	const loading = session.rows.filter(row => row.kind === "loading").length;

	return (
		<CleanUpFrame kind="clean-up-merged" title={describeCleanUpTitle(repository)} ticked={ticked.map(row => row.worktree.path)} ready={ready.length} loading={loading} onRemove={onRemove} onClose={onClose}>
			<CleanUpLoading count={loading} />
			<CleanUpReviewSwitch on={session.deletesReviews} onChange={onDeletesReviews} />
			<CleanUpReadyHead count={ready.length} label="Ready worktrees" onTickAll={onTickAll} />
			<CleanUpReadyList session={session} label="Ready" loading={loading > 0} runningSessions={runningSessions} onTick={onTick} />
			<CleanUpSkippedList session={session} label="Skipped" beingRemoved={beingRemoved} onOpenDone={onOpenDone} />
			<CleanUpFoot sessionsTotal={sessionsTotal} ticked={ticked} previewed={previewedRows(session)} loading={loading > 0} onRefresh={onRefresh} />
		</CleanUpFrame>
	);
}

/**
 * What a removal session of one repository asks of the store: Timber's
 * previews, the worktree at a path as listed now, whether a removal of it
 * runs, what becomes of each review as things stand now
 * (`cleanUpReviewOf`), and starting the removals (`cleanUpMerged`). `picked` is for picked
 * worktrees (issue 849), whose toast names each that was not removed.
 */
export function storeRemovalParts(store: AppStore, repository: string, picked = false) {
	return {
		repository,
		preview: store.previewDone,
		current: (path: string) => store.getState().repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.path === path) ?? null,
		beingRemoved: (path: string) => isBeingRemoved(store.getState(), repository, path),
		reviewOf: cleanUpReviewOf(store.getState(), repository),
		apply: (items: readonly CleanUpItem[]) => void store.cleanUpMerged({ repository, items, picked }),
	};
}

/** How many sessions run in a worktree of the repository now, which removing it ends. */
export function runningSessionsIn(state: AppState, repository: Repository): (worktree: Worktree) => number {
	return worktree => {
		// The worktree as listed now, as its sessions are closed by: its identity can change while its folder cannot be verified.
		const listed = repository.worktrees.find(candidate => candidate.path === worktree.path);
		return listed ? runningSessionCount(state, listed.id) : 0;
	};
}

/**
 * The Clean up merged dialog for one repository. Opening it previews every
 * linked worktree whose pull request merged, which removes nothing. Remove
 * hands the ticked Ready ones to the store (`cleanUpMerged`), which removes
 * them one at a time in the background, and the dialog closes at once.
 */
export function CleanUpMergedDialog({ request }: { request: Extract<DialogRequest, { kind: "clean-up-merged" }> }) {
	const store = useStore();
	const state = useAppState();
	// Timber runs in the repository's folder, so the repository has to be listed and there.
	const repository = state.repositories.find(candidate => candidate.path === request.repository && candidate.available);

	const [session] = useState(() => repository && createCleanUpSession({
		...storeRemovalParts(store, request.repository),
		candidates: mergedCandidates(repository, state.pullRequests[repository.path]),
	}));
	const sessionState = useSyncExternalStore(
		listener => session?.subscribe(listener) ?? (() => {}),
		() => session?.getState() ?? null,
		() => session?.getState() ?? null,
	);

	useEffect(() => {
		if (!session) return store.closeDialog();
		session.start();
		return () => session.stop();
	}, [session, store]);

	// The repository left the list, or its folder went, while the dialog was open: there is nothing left to clean up here.
	const gone = repository === undefined;
	useEffect(() => {
		if (gone) store.closeDialog();
	}, [gone, store]);

	if (!session || !sessionState || !repository) return null;

	return (
		<CleanUpMergedDialogView
			repository={repository.name}
			session={sessionState}
			beingRemoved={path => isBeingRemoved(state, request.repository, path)}
			runningSessions={runningSessionsIn(state, repository)}
			onDeletesReviews={on => session.setDeletesReviews(on)}
			onRefresh={() => session.refresh()}
			onOpenDone={row => store.openDialog({ kind: "done-worktree", repository: request.repository, worktree: row.worktree.id })}
			onTick={(path, ticked) => session.tick(path, ticked)}
			onTickAll={ticked => session.tickAll(ticked)}
			onRemove={() => {
				if (session.remove()) store.closeDialog();
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { CLEAN_UP_LIMIT } from "../../shared/removals";
import { worktreeLabel } from "../format";
import { snoozeEntry } from "../sleep-format";
import { describeNestedChoice, describePickedDoneHeading, describePickedOverLimit, describeSleepConfirmTitle, describeSleepEffect, describeSleepSubmit, pickedDoneReason } from "../sidebar-picks";
import { nestingOf } from "../agent-worktree-rows";
import { useAppState, useStore } from "../store/react";
import { type CleanUpSessionState, createCleanUpSession, previewedRows, readyRows, tickedRows } from "../store/clean-up-session";
import { type AppState, type DialogRequest, chipsOf, isBeingRemoved, isSnoozed, runningSessionCount, sessionsOf } from "../store/state";
import { CleanUpFoot, CleanUpFrame, CleanUpLoading, CleanUpReadyHead, CleanUpReadyList, CleanUpReviewSwitch, CleanUpSessionsNote, CleanUpSkippedList, runningSessionsIn, storeRemovalParts } from "./CleanUpMergedDialog";
import { OperationDialog } from "./OperationDialog";

type PickedRequest = Extract<DialogRequest, { kind: "picked-worktrees" }>;

/** The picked worktrees as listed now, in the order picked, and the agent worktrees nested under them that are not picked themselves (issue 503). */
export function pickedCandidates(state: Pick<AppState, "arenas" | "agentParents">, repository: Repository, paths: readonly string[]): { picked: Worktree[]; nested: Worktree[] } {
	const picked = paths.flatMap(path => repository.worktrees.filter(worktree => worktree.path === path));
	const pickedPaths = new Set(picked.map(worktree => worktree.path));
	const children = nestingOf(state, repository).children;
	const nested = picked.flatMap(worktree => (children.get(worktree.path) ?? []).filter(child => !pickedPaths.has(child.path)));
	return { picked, nested };
}

/** The repository of a request, when it is listed and its folder is there: Timber runs in it. */
const repositoryOf = (state: AppState, request: PickedRequest) => state.repositories.find(candidate => candidate.path === request.repository && candidate.available);

/** The choice that adds the nested agent worktrees, or nothing when there is none. */
function NestedChoice({ count, checked, onChange }: { count: number; checked: boolean; onChange: (checked: boolean) => void }) {
	if (count === 0) return null;
	return (
		<label className="done-check">
			<input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
			<span>{describeNestedChoice(count)}</span>
		</label>
	);
}

export interface PickedDoneViewProps {
	repository: string;
	session: CleanUpSessionState;
	/** The paths of the nested agent worktrees among the rows. */
	nested: readonly string[];
	beingRemoved: (path: string) => boolean;
	runningSessions: (worktree: Worktree) => number;
	onDeletesReviews: (on: boolean) => void;
	onRefresh: () => void;
	onOpenDone: (worktree: Worktree) => void;
	onTick: (path: string, ticked: boolean) => void;
	onTickAll: (ticked: boolean) => void;
	onNested: (included: boolean) => void;
	onRemove: () => void;
	onClose: () => void;
}

/**
 * The one confirm of Done for picked worktrees (issue 849), which the Delete
 * key opens too. Each worktree is previewed, as Clean up merged does, but a
 * worktree whose files or commits would go is Ready with that loss on its
 * row, and the title is then "Delete anyway?". A worktree whose loss cannot
 * be said is skipped, for its own Done dialog. Every command runs only from
 * Remove, and each is shown.
 */
export function PickedDoneView(props: PickedDoneViewProps) {
	const { repository, session, nested, beingRemoved, runningSessions, onRemove, onClose } = props;
	const ready = readyRows(session);
	const ticked = tickedRows(session);
	const loading = session.rows.filter(row => row.kind === "loading").length;
	const heading = describePickedDoneHeading(ticked.length, repository, ticked.some(row => row.loss !== null));
	const included = nested.length > 0 && nested.every(path => !session.unticked.has(path));
	const running = ticked.reduce((total, row) => total + runningSessions(row.worktree), 0);
	const sessionsTotal = running === 0 ? null : `Remove ends ${running === 1 ? "1 running session" : `${running} running sessions`} in the ticked worktrees, and everything running in ${running === 1 ? "it" : "them"}.`;
	return (
		<CleanUpFrame kind="picked-worktrees-done" title={heading.title} cancelLabel={heading.cancelLabel} ticked={ticked.map(row => row.worktree.path)} ready={ready.length} loading={loading} onRemove={onRemove} onClose={onClose}>
			<CleanUpLoading count={loading} />
			<NestedChoice count={nested.length} checked={included} onChange={props.onNested} />
			<CleanUpReviewSwitch on={session.deletesReviews} onChange={props.onDeletesReviews} />
			<CleanUpSessionsNote total={sessionsTotal} />
			<CleanUpReadyHead count={ready.length} label="Worktrees to remove" onTickAll={props.onTickAll} />
			<CleanUpReadyList session={session} label="To remove" loading={loading > 0} runningSessions={runningSessions} onTick={props.onTick} />
			<CleanUpSkippedList session={session} label="Skipped" beingRemoved={beingRemoved} onOpenDone={row => props.onOpenDone(row.worktree)} />
			<p className="done-line">Each is removed with Timber's default options. A worktree's own Done dialog has the others, such as keeping its branch.</p>
			<CleanUpFoot ticked={ticked} previewed={previewedRows(session)} loading={loading > 0} onRefresh={props.onRefresh} />
		</CleanUpFrame>
	);
}

/** Done for picked worktrees, with its session: the picked ones ticked, the nested agent worktrees unticked until included. The primary checkout is never a candidate. */
function PickedDoneDialog({ request, repository }: { request: PickedRequest; repository: Repository }) {
	const store = useStore();
	const state = useAppState();
	const [parts] = useState(() => {
		const { picked, nested } = pickedCandidates(store.getState(), repository, request.paths);
		const removable = (worktree: Worktree) => pickedDoneReason({ worktree, removing: false }) === null;
		const nestedPaths = nested.filter(removable).map(worktree => worktree.path);
		const session = createCleanUpSession({
			...storeRemovalParts(store, request.repository, true),
			candidates: [...picked, ...nested].filter(removable),
			keepsLoss: true,
			unticked: nestedPaths,
			overLimitReason: describePickedOverLimit(CLEAN_UP_LIMIT),
		});
		return { session, nestedPaths };
	});
	const { session, nestedPaths } = parts;
	const sessionState = useSyncExternalStore(listener => session.subscribe(listener), () => session.getState(), () => session.getState());
	useEffect(() => {
		session.start();
		return () => session.stop();
	}, [session]);
	return (
		<PickedDoneView
			repository={repository.name}
			session={sessionState}
			nested={nestedPaths}
			beingRemoved={path => isBeingRemoved(state, request.repository, path)}
			runningSessions={runningSessionsIn(state, repository)}
			onDeletesReviews={on => session.setDeletesReviews(on)}
			onRefresh={() => session.refresh()}
			onOpenDone={worktree => store.openDialog({ kind: "done-worktree", repository: request.repository, worktree: worktree.id })}
			onTick={(path, ticked) => session.tick(path, ticked)}
			// Select all ticks the picked rows; the nested agent worktrees go with them only through their own box.
			onTickAll={ticked => (ticked ? session.tickMany(session.getState().rows.map(row => row.worktree.path).filter(path => !nestedPaths.includes(path)), true) : session.tickAll(false))}
			onNested={included => session.tickMany(nestedPaths, included)}
			onRemove={() => {
				if (session.remove()) store.closeDialog();
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}

/** One worktree of the Snooze or Wake confirm, and what happens to it. */
export interface SleepRow {
	worktree: Worktree;
	effect: string;
}

/** Whether Snooze or Wake can run on a worktree, as its own menu would offer it. */
function sleepsAs(state: AppState, action: "snooze" | "wake", worktree: Worktree): boolean {
	const snoozed = isSnoozed(state, worktree.id);
	if (action === "wake") return snoozed;
	return !snoozed && snoozeEntry(false, chipsOf(state, worktree.id).length, sessionsOf(state, worktree.id), state.sleepRefusals).note === null;
}

/** What Snooze or Wake does to one worktree, in words. */
function sleepRowOf(state: AppState, action: "snooze" | "wake", worktree: Worktree): SleepRow {
	const sessions = action === "snooze" ? runningSessionCount(state, worktree.id) : chipsOf(state, worktree.id).filter(chip => chip.kind === "sleeping").length;
	return { worktree, effect: describeSleepEffect(action, sessions) };
}

export interface PickedSleepViewProps {
	action: "snooze" | "wake";
	repository: string;
	rows: readonly SleepRow[];
	/** How many nested agent worktrees the action could take too, and whether they are included. */
	nested: number;
	included: boolean;
	onNested: (included: boolean) => void;
	onConfirm: () => void;
	onClose: () => void;
}

/**
 * The one confirm of Snooze or Wake for picked worktrees (issue 849): every
 * worktree and what happens to it. Neither runs a Timber command: the app
 * puts the sessions to sleep, or starts them, itself.
 */
export function PickedSleepView({ action, repository, rows, nested, included, onNested, onConfirm, onClose }: PickedSleepViewProps) {
	return (
		<OperationDialog
			kind="picked-worktrees"
			title={describeSleepConfirmTitle(action, rows.length, repository)}
			command={action === "snooze" ? "No Timber command runs: the app puts each session to sleep." : "No Timber command runs: the app starts each sleeping session."}
			commandLabel="What runs"
			submission={{ running: false, failure: null }}
			submitLabel={describeSleepSubmit(action, rows.length)}
			runningLabel={action === "snooze" ? "Snoozing" : "Waking"}
			failureTitle={action === "snooze" ? "Nothing was snoozed" : "Nothing was woken"}
			canSubmit={rows.length > 0}
			onSubmit={onConfirm}
			onClose={onClose}
		>
			<div className="done-preview clean-up">
				<NestedChoice count={nested} checked={included} onChange={onNested} />
				<ul className="clean-up-list" aria-label={action === "snooze" ? "To snooze" : "To wake"}>
					{rows.map(row => (
						<li key={row.worktree.path} className="clean-up-row">
							<span className="clean-up-name">{worktreeLabel(row.worktree)}</span>
							<span className="path">{row.worktree.path}</span>
							<span className="clean-up-reason">{row.effect}</span>
						</li>
					))}
				</ul>
				<p className="done-line">One after another. A worktree that cannot be {action === "snooze" ? "snoozed" : "woken"} does not stop the rest, and the toast at the end names it.</p>
			</div>
		</OperationDialog>
	);
}

/** Snooze or Wake for picked worktrees: the picked ones, and the nested agent worktrees it fits once included. */
function PickedSleepDialog({ request, repository, action }: { request: PickedRequest; repository: Repository; action: "snooze" | "wake" }) {
	const store = useStore();
	const state = useAppState();
	const [included, setIncluded] = useState(false);
	const { picked, nested } = pickedCandidates(state, repository, request.paths);
	const fits = nested.filter(worktree => sleepsAs(state, action, worktree));
	const chosen = [...picked, ...(included ? fits : [])];
	return (
		<PickedSleepView
			action={action}
			repository={repository.name}
			rows={chosen.map(worktree => sleepRowOf(state, action, worktree))}
			nested={fits.length}
			included={included}
			onNested={setIncluded}
			onConfirm={() => {
				store.closeDialog();
				void store.sleepPicked({ action, repository: repository.path, worktrees: chosen.map(worktree => worktree.id) });
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}

/** The confirm a picked action opens. It closes itself when the repository is not listed, or none of the worktrees is. */
export function PickedWorktreesDialog({ request }: { request: PickedRequest }) {
	const store = useStore();
	const state = useAppState();
	const repository = repositoryOf(state, request);
	const gone = repository === undefined || !request.paths.some(path => repository.worktrees.some(worktree => worktree.path === path));
	useEffect(() => {
		if (gone) store.closeDialog();
	}, [gone, store]);
	if (gone) return null;
	return request.action === "done"
		? <PickedDoneDialog request={request} repository={repository} />
		: <PickedSleepDialog request={request} repository={repository} action={request.action} />;
}

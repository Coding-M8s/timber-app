import { useEffect, useState } from "react";
import { ADD_EXPLANATION } from "../../shared/crew-added";
import { MergeAdded } from "./MergeControls";
import type { IssueRef } from "../../shared/dispatch";
import { sameIssue } from "../../shared/dispatch";
import type { IssueTracker, Repository } from "../../shared/model";
import { GOAL_LIMIT, type OrchestratorPlan, isBriefed, planText, readPlan } from "../../shared/orchestrator";
import { boardTracker, describeTruncated } from "../issue-board-format";
import { issueKeyLabel } from "../issue-format";
import { ORCHESTRATOR_TEXT, PLAN_BOX_TEXT, type OrchestratorTarget, type OrchestratorTile } from "../orchestrator-format";
import { describeWorkerIssue } from "../orchestration-format";
import { MEMBERSHIP_TEXT, type Membership, membershipOf } from "../plan-membership-format";
import { emptyBoard } from "../store/issue-board";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type AppState, sessionsOf } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import { dispatchBody, noIssuesPart, trackerField } from "./DispatchDialog";
import { OperationDialog } from "./OperationDialog";
import { orchestratorIn, workersIn } from "../orchestration-state";
import { PICKER_TEXT } from "../orchestrator-pick-format";
import { useSleepingSessions } from "./use-sleeping-sessions";

export { PLAN_BOX_TEXT as PLAN_TEXT };

/** One word for where a plan goes, so another target is told apart. */
function targetKey(target: OrchestratorTarget | null): string {
	if (target === null) return "";
	if (target.kind === "new") return `new ${JSON.stringify([target.agent, target.model, target.effort])}`;
	return target.kind === "running" ? `running ${target.session.id}` : `asleep ${target.chip.id}`;
}

/**
 * Whether where the plan goes was sent the starting prompt, so it gets the plan
 * alone (issue 1557). `unread` while a sleeping one is not yet known to go on in
 * its conversation.
 */
function useBriefed(repository: string, target: OrchestratorTarget | null): { briefed: boolean; unread: boolean } {
	const chip = target?.kind === "asleep" ? target.chip : null;
	const saved = chip?.saved;
	const kept = saved?.kind === "agent" && saved.conversation !== undefined && isBriefed(saved);
	const read = useSleepingSessions(useStore(), repository, repository, kept ? chip!.id : "").get(chip?.index ?? -1);
	if (target?.kind === "running") return { briefed: !target.typed && isBriefed(target.session), unread: false };
	return { briefed: kept && read?.lost !== true, unread: kept && read === undefined };
}

/** What the dialog says runs: the agent's command when it will start, else that nothing does. */
const commandOf = ({ target, command }: OrchestratorTile) => target?.kind === "running" ? PLAN_BOX_TEXT.running : command ?? ORCHESTRATOR_TEXT.startFirst;

/** What a plan that went says, by where it went: a new or woken orchestrator has not got it yet. */
function doneText(target: OrchestratorTarget): string {
	if (target.kind !== "running") return PLAN_BOX_TEXT.starting;
	return target.typed ? PLAN_BOX_TEXT.typedSent : PLAN_BOX_TEXT.sent;
}

/** Whether the orchestrator started last did not get its prompt, also when it has ended and left a shell. */
function lostPrompt(state: AppState, repository: string): boolean {
	const primary = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.path === repository);
	const last = primary === undefined ? undefined : sessionsOf(state, primary.id).filter(session => session.orchestrator).at(-1);
	return last?.prompt?.state === "not-sent";
}

/** The last plan, held again only while its prompt did not arrive. */
function useDraft(repository: string) {
	const state = useAppState();
	const [draft] = useState<OrchestratorPlan>(() => (lostPrompt(state, repository) ? state.orchestratorPlans[repository] : undefined) ?? { issues: [], goal: "" });
	const [goal, setGoal] = useState(draft.goal);
	const [issues, setIssues] = useState<IssueRef[]>(draft.issues);
	const tick = (issue: IssueRef, ticked: boolean) => setIssues(current => ticked ? [...current, issue] : current.filter(other => !sameIssue(other, issue)));
	return { plan: { issues, goal }, setGoal, tick };
}

/** The tracker picked, and its open issues as the Dispatch dialog reads them. */
function useOpenIssues(repository: string) {
	const store = useStore();
	const state = useAppState();
	const board = state.issueBoards[repository] ?? emptyBoard();
	const [since] = useState(() => Date.now());
	const [picked, setPicked] = useState<IssueTracker | null>(board.picked);
	const tracker = boardTracker(board.trackers, picked);
	useEffect(() => {
		void store.readBoardTrackers(repository);
	}, [store, repository]);
	useEffect(() => {
		if (tracker !== null) void store.readOpenIssues(repository, tracker);
	}, [store, repository, tracker]);
	const version = state.timber?.known && state.timber.status.state === "ready" ? state.timber.status.version : null;
	return {
		trackers: board.trackers, tracker, setPicked, body: dispatchBody(board, tracker, since, version),
		async refresh() {
			await store.readBoardTrackers(repository);
			if (tracker !== null) await store.readOpenIssues(repository, tracker);
		},
	};
}

/** The open issues with a tick each, or why there are none to show. */
function issueList(list: ReturnType<typeof useOpenIssues>, plan: OrchestratorPlan, tick: (issue: IssueRef, ticked: boolean) => void, openTrackingSettings: () => void) {
	const { body, tracker } = list;
	if (body.kind !== "issues") return noIssuesPart(body, list.refresh, openTrackingSettings);
	const found = body.good.result.outcome === "found" ? body.good.result : null;
	const issues = found?.issues ?? [];
	return tracker !== null && (
		<>
			<ul className="plan-issues" aria-label="Open issues">
				{issues.map(issue => {
					const ref = { tracker, key: issue.key };
					return (
						<li key={issue.key}>
							<label>
								<input type="checkbox" checked={plan.issues.some(other => sameIssue(other, ref))} onChange={event => tick(ref, event.target.checked)} />
								<span><span className="dispatch-key">{issueKeyLabel(tracker, issue.key)}</span> {issue.title}</span>
							</label>
						</li>
					);
				})}
			</ul>
			{found?.truncated === true && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
		</>
	);
}

/** What goes with the message, and why it cannot be sent. */
function notes(tile: OrchestratorTile, changed: boolean) {
	const { target } = tile;
	const typed = target?.kind === "running" && target.typed;
	return [
		// A new one's agent may not be the crew's, or not as the crew has it.
		...(target?.kind === "new" && tile.note !== null ? [tile.note] : []),
		...(typed ? [PLAN_BOX_TEXT.typed] : []),
		...(target?.kind === "running" && !typed ? [PLAN_BOX_TEXT.asking] : []),
		...(changed ? [PLAN_BOX_TEXT.changed] : tile.planBlocked === null ? [] : [tile.planBlocked]),
	];
}

/** A worker that runs, as the Plan box lists it. */
export interface RunningWorker {
	path: string;
	label: string;
	name: string;
	membership: Membership;
}

/** Why a listed worker has no tick to give. */
const whyNoTick = (membership: Membership) => membership.kind === "added" ? MEMBERSHIP_TEXT.added : membership.kind === "not" ? membership.why : null;

/** The board's workers with a tick each (issue 1341), what adding one means, and its own button: nothing of it goes to the orchestrator. */
export function RunningWorkers({ workers, busy, failure, merges, onAdd }: { workers: readonly RunningWorker[]; busy: boolean; failure: string | null; merges: boolean; onAdd: (worktrees: string[], hold: boolean) => void }) {
	const [ticked, setTicked] = useState<string[]>([]);
	const [held, setHeld] = useState(false);
	// One that can be added no more is no longer ticked.
	const chosen = ticked.filter(path => workers.some(worker => worker.path === path && worker.membership.kind === "addable"));
	if (workers.length === 0) return null;
	return (
		<fieldset className="plan-workers">
			<legend className="field-label">{MEMBERSHIP_TEXT.running}</legend>
			<ul className="plan-issues" aria-label={MEMBERSHIP_TEXT.running}>
				{workers.map(({ path, label, name, membership }) => {
					const why = whyNoTick(membership);
					return (
						<li key={path}>
							<label>
								<input type="checkbox" disabled={why !== null} checked={chosen.includes(path)} onChange={event => setTicked(event.target.checked ? [...chosen, path] : chosen.filter(other => other !== path))} />
								<span><span className="dispatch-key">{label}</span> {name}{why !== null && <span className="plan-worker-why">{why}</span>}</span>
							</label>
						</li>
					);
				})}
			</ul>
			<p className="dialog-note">{ADD_EXPLANATION}</p>
			{merges && <MergeAdded many held={held} noteClass="dialog-note" onHold={setHeld} />}
			<button type="button" className="button" disabled={busy || chosen.length === 0} onClick={() => onAdd(chosen, merges && held)}>{MEMBERSHIP_TEXT.add}</button>
			{failure !== null && <p className="dialog-note" role="alert">{failure}</p>}
		</fieldset>
	);
}

/** The running workers of a repository, and the press that adds the ticked ones to the plan. */
function AddRunning({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	useEffect(() => {
		void store.readCrewPlan(repository);
	}, [store, repository]);
	const workers = workersIn(state, repository).flatMap(worker => {
		const membership = membershipOf(state, repository, worker.worktree);
		return membership === null ? [] : [{ path: worker.worktree.path, label: describeWorkerIssue(worker), name: worker.name, membership }];
	});
	const merges = state.crewPlans[repository]?.approved?.merge === true;
	const add = async (worktrees: string[], hold: boolean) => {
		setBusy(true);
		setFailure(null);
		const answer = await store.changeCrewWorkers({ repository, change: { kind: "add", worktrees, ...(hold ? { hold: true as const } : {}) } });
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
	};
	return <RunningWorkers workers={workers} busy={busy} failure={failure} merges={merges} onAdd={(worktrees, hold) => void add(worktrees, hold)} />;
}

/**
 * The Plan box (issue 1229), from the orchestrator's tile: tick open issues,
 * describe a goal, or both, read what will be sent, and send it. It goes to
 * the conversation the tile showed when this opened, never another.
 */
export function PlanDialog({ repository }: { repository: Repository }) {
	const store = useStore();
	const { path } = repository;
	const tile = orchestratorIn(useAppState(), path);
	const [opened] = useState(() => targetKey(tile.target));
	const { plan, setGoal, tick } = useDraft(path);
	const list = useOpenIssues(path);
	const { submission, state: submitted } = useSubmission(() => store.closeDialog());
	const changed = targetKey(tile.target) !== opened;
	const { briefed, unread } = useBriefed(path, tile.target);
	const read = readPlan(plan);
	const empty = plan.issues.length === 0 && plan.goal.trim() === "";
	const send = async (target: OrchestratorTarget): Promise<SubmissionOutcome> => {
		const failed = await store.runOrchestrator(path, target, plan);
		return failed === null ? { ok: true, toast: doneText(target) } : { ok: false, failure: { command: null, diagnostic: failed, output: null } };
	};
	const submit = () => {
		const { target } = tile;
		if (target !== null) void submission.submit(() => send(target));
	};
	return (
		<OperationDialog
			kind="plan-orchestrator"
			title={`Plan work in ${repository.name}`}
			className="steady plan-dialog"
			command={commandOf(tile)}
			submission={submitted}
			submitLabel="Plan"
			runningLabel="Sending"
			failureTitle="Could not send the plan"
			canSubmit={tile.target !== null && !changed && !unread && tile.planBlocked === null && read.ok}
			onSubmit={submit}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{PLAN_BOX_TEXT.note}</p>
			<label className="field">
				<span className="field-label">{PLAN_BOX_TEXT.goal}</span>
				<textarea className="field-input plan-goal" name="goal" rows={4} maxLength={GOAL_LIMIT} value={plan.goal} placeholder={PLAN_BOX_TEXT.goalHint} onChange={event => setGoal(event.target.value)} />
			</label>
			{trackerField(list.trackers, list.tracker, list.setPicked)}
			{issueList(list, plan, tick, () => store.openDialog({ kind: "settings", section: "repository", repository: path, group: "tracking" }))}
			<AddRunning repository={path} />
			{notes(tile, changed).map(note => <p key={note} className="dialog-note">{note}</p>)}
			{unread && <p className="dialog-note" role="status">{PICKER_TEXT.unread}</p>}
			{!read.ok && <p className="dialog-note" role="status">{empty ? PLAN_BOX_TEXT.empty : read.message}</p>}
			{read.ok && (
				<div>
					<p className="dialog-note">{PLAN_BOX_TEXT.message}</p>
					<pre className="dialog-command plan-message" aria-label="Message that will be sent">{planText(read.plan, briefed)}</pre>
				</div>
			)}
		</OperationDialog>
	);
}

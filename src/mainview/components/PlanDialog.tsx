import { useEffect, useState } from "react";
import type { IssueRef } from "../../shared/dispatch";
import { sameIssue } from "../../shared/dispatch";
import type { IssueTracker, Repository } from "../../shared/model";
import { GOAL_LIMIT, type OrchestratorPlan, orchestratorPrompt, readPlan } from "../../shared/orchestrator";
import { boardTracker, describeTruncated } from "../issue-board-format";
import { issueKeyLabel } from "../issue-format";
import { ORCHESTRATOR_TEXT, type OrchestratorTarget, type OrchestratorTile } from "../orchestrator-format";
import { emptyBoard } from "../store/issue-board";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type AppState, sessionsOf } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import { dispatchBody, noIssuesPart, trackerField } from "./DispatchDialog";
import { OperationDialog } from "./OperationDialog";
import { orchestratorIn } from "./Orchestrator";

export const PLAN_TEXT = {
	note: "The orchestrator reads the issues and the code, and writes a plan in its own session. It starts nothing.",
	goal: "Goal",
	goalHint: "What should be done, in your own words. Tick issues below, describe a goal, or both.",
	running: "Nothing starts. The message above goes to the orchestrator's session.",
	asking: "If it is asking you something, answer that first.",
	typed: "This agent was typed into a terminal, so the message is pasted with no Enter. Press Enter there to send it.",
	changed: "The orchestrator changed while this was open. Close this and press Plan again.",
	message: "Message",
	empty: "Tick an issue or describe a goal.",
	sent: "Sent the plan to the orchestrator.",
	typedSent: "Pasted the plan. Press Enter to send it.",
	starting: "The orchestrator is starting. The plan goes once it is ready.",
} as const;

/** One word for where a plan goes, so another target is told apart. */
function targetKey(target: OrchestratorTarget | null): string {
	if (target === null) return "";
	if (target.kind === "new") return `new ${JSON.stringify([target.agent, target.model, target.effort])}`;
	return target.kind === "running" ? `running ${target.session.id}` : `asleep ${target.chip.id}`;
}

/** What the dialog says runs: the agent's command when it will start, else that nothing does. */
const commandOf = ({ target, command }: OrchestratorTile) => target?.kind === "running" ? PLAN_TEXT.running : command ?? ORCHESTRATOR_TEXT.startFirst;

/** What a plan that went says, by where it went: a new or woken orchestrator has not got it yet. */
function doneText(target: OrchestratorTarget): string {
	if (target.kind !== "running") return PLAN_TEXT.starting;
	return target.typed ? PLAN_TEXT.typedSent : PLAN_TEXT.sent;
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
		...(typed ? [PLAN_TEXT.typed] : []),
		...(target?.kind === "running" && !typed ? [PLAN_TEXT.asking] : []),
		...(changed ? [PLAN_TEXT.changed] : tile.planBlocked === null ? [] : [tile.planBlocked]),
	];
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
			canSubmit={tile.target !== null && !changed && tile.planBlocked === null && read.ok}
			onSubmit={submit}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{PLAN_TEXT.note}</p>
			<label className="field">
				<span className="field-label">{PLAN_TEXT.goal}</span>
				<textarea className="field-input plan-goal" name="goal" rows={4} maxLength={GOAL_LIMIT} value={plan.goal} placeholder={PLAN_TEXT.goalHint} onChange={event => setGoal(event.target.value)} />
			</label>
			{trackerField(list.trackers, list.tracker, list.setPicked)}
			{issueList(list, plan, tick, () => store.openDialog({ kind: "settings", section: "repository", repository: path, group: "tracking" }))}
			{notes(tile, changed).map(note => <p key={note} className="dialog-note">{note}</p>)}
			{!read.ok && <p className="dialog-note" role="status">{empty ? PLAN_TEXT.empty : read.message}</p>}
			{read.ok && (
				<div>
					<p className="dialog-note">{PLAN_TEXT.message}</p>
					<pre className="dialog-command plan-message" aria-label="Message that will be sent">{orchestratorPrompt(read.plan)}</pre>
				</div>
			)}
		</OperationDialog>
	);
}

import { useEffect, useState } from "react";
import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import type { DispatchState } from "../../shared/dispatch";
import type { IssueTracker, Repository } from "../../shared/model";
import {
	type DispatchRow, type DispatchSources, type RowChoice, type RowChoices, DISPATCH_TEXT, NOTHING_TICKED,
	describeDispatching, dispatchCommands, dispatchFollowUps, dispatchRows, dispatchSubmitLabel, dispatchTitle, dispatchedIssues, fieldOf, openIssuesHeading, withChoice, workflowPicked,
} from "../dispatch-format";
import { LIMIT_CHOICES, LIMIT_HINT, LIMIT_LABEL, QUEUE_RUNS_TEXT, freePlaces, limitOf } from "../dispatch-queue-format";
import { type BoardBody, boardBodyOf } from "../issue-board-body";
import { boardTracker, boardTrackerChoices, boardTrackerOption, describeTruncated } from "../issue-board-format";
import { type IssueBoard, boardKey, emptyBoard } from "../store/issue-board";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type AppState, repositoryPick } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import { Quiet } from "./IssuesBoard";
import { OperationDialog } from "./OperationDialog";
import { agentOptionLabel } from "./worktree-modes/agent-choice";
import { WORKFLOW_AGENT_OPTION, pickOfOption } from "./worktree-modes/dialog-controller";
import { type WorkflowOptions, workflowOfOption } from "./worktree-modes/workflow-choice";

/**
 * What the dialog shows of the open issues, in the issues board's words:
 * only an answer that came after the dialog opened, at `since`, so an issue
 * someone took meanwhile is not offered from an old list.
 */
export function dispatchBody(board: IssueBoard, tracker: IssueTracker | null, since: number, version: string | null): BoardBody {
	const read = tracker === null ? null : board.latest[boardKey(tracker, "open")] ?? null;
	const latest = read !== null && read.at >= since ? read : null;
	const good = latest?.result.ok && latest.result.outcome !== "failed" ? { result: latest.result, at: latest.at } : null;
	return boardBodyOf({ tracker, list: "open", hidden: [], latest, good, reading: false, filters: [], savedFilters: [], milestone: null }, board.trackers, version);
}

export interface DispatchListProps {
	rows: readonly DispatchRow[];
	tracker: IssueTracker;
	/** Whether the tracker has more open issues than Timber lists. */
	truncated: boolean;
	workflows: WorkflowOptions;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	onChange: (key: string, change: Partial<RowChoice>) => void;
	onWorkflow: (key: string, workflow: string | null) => void;
}

/** The Agent field's value: the workflow's own, a saved agent, or the empty one while none is chosen. */
const agentValue = ({ plan }: DispatchRow) => plan.source === "workflow" ? WORKFLOW_AGENT_OPTION : plan.agent?.name ?? "";

/** A row's Agent field. The workflow's own agent is offered while the workflow sets one. */
function agentField({ agents, locations, signIns, onChange }: DispatchListProps, row: DispatchRow) {
	const { plan, issue } = row;
	const own = plan.source === "workflow" ? plan : plan.source === "override" ? plan.decided : null;
	return (
		<select className="field-input" aria-label={fieldOf("Agent", issue.tracker, issue.key)} value={agentValue(row)} disabled={!row.ticked} onChange={event => onChange(row.key, { agent: pickOfOption(event.target.value) ?? undefined })}>
			{own !== null && <option value={WORKFLOW_AGENT_OPTION}>{own.kind === "command" ? "The workflow's agent" : "None, as the workflow says"}</option>}
			{agentValue(row) === "" && <option value="">None</option>}
			{agents.map(agent => <option key={agent.name} value={agent.name}>{agentOptionLabel(agent, locations, signIns)}</option>)}
		</select>
	);
}

/** One issue: its tick, key, title, and note, then its workflow and agent. */
function issueRow(props: DispatchListProps, row: DispatchRow, workflows: readonly { name: string }[]) {
	const { issue } = row;
	const pick = row.ticked ? "dispatch-pick" : "dispatch-pick dispatch-left-out";
	return (
		<tr key={row.key}>
			<td>
				<label className="dispatch-issue">
					<input type="checkbox" checked={row.ticked} disabled={!row.open} onChange={event => props.onChange(row.key, { ticked: event.target.checked })} />
					<span className="dispatch-issue-text">
						<span className="dispatch-key">{row.label}</span> {issue.title}
						<span className="dispatch-note">{row.note}</span>
						{row.problem !== null && <span className="dispatch-note" role="status">{row.problem}</span>}
					</span>
				</label>
			</td>
			{workflows.length > 0 && (
				<td className={pick}>
					<select className="field-input" aria-label={fieldOf("Workflow", issue.tracker, issue.key)} value={row.workflow ?? ""} disabled={!row.ticked} onChange={event => props.onWorkflow(row.key, workflowOfOption(event.target.value))}>
						<option value="">None</option>
						{workflows.map(({ name }) => <option key={name} value={name}>{name}</option>)}
					</select>
				</td>
			)}
			<td className={pick}>{agentField(props, row)}</td>
		</tr>
	);
}

/** The open issues, one row each. Holds no state, so every state can be rendered in a test. */
export function DispatchList(props: DispatchListProps) {
	const { rows, tracker, truncated, workflows } = props;
	const offered = workflows?.ok ? workflows.workflows : [];
	return (
		<>
			<table className="dispatch-list">
				<thead>
					<tr>
						<th scope="col">{openIssuesHeading(rows.length)}</th>
						{offered.length > 0 && <th scope="col" className="dispatch-pick">Workflow</th>}
						<th scope="col" className="dispatch-pick">Agent</th>
					</tr>
				</thead>
				<tbody>{rows.map(row => issueRow(props, row, offered))}</tbody>
			</table>
			{truncated && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
			{workflows?.ok === false && <p className="field-hint" role="status">Workflows could not be read, so none can be picked. {workflows.message}</p>}
		</>
	);
}

function sourcesOf(state: AppState, repository: Repository, board: IssueBoard, workflows: WorkflowOptions, limit: number): DispatchSources {
	const dispatches = state.dispatches[repository.path];
	return {
		githubRepository: board.trackers?.ok ? board.trackers.githubRepository : null,
		worktrees: repository.worktrees,
		starting: dispatches?.starting ?? [],
		queue: dispatches?.queue ?? [],
		free: freePlaces(dispatches, limit),
		agents: state.preferences.agents,
		locations: state.agentLocations,
		repositoryAgent: repositoryPick(state, repository.path),
		workflows,
	};
}

/** Reads what the dialog shows as it opens, and the open issues of the tracker picked. Answers the workflows, undefined until read. */
function useDispatchReads(repository: string, tracker: IssueTracker | null): WorkflowOptions {
	const store = useStore();
	const [workflows, setWorkflows] = useState<WorkflowOptions>(undefined);
	useEffect(() => {
		void store.readBoardTrackers(repository);
		void store.locateAgents();
		void store.readSetupWait(repository);
		void store.listWorkflows(repository).then(setWorkflows);
	}, [store, repository]);
	useEffect(() => {
		if (tracker !== null) void store.readOpenIssues(repository, tracker);
	}, [store, repository, tracker]);
	return workflows;
}

/** The limit in the dialog: the repository's until another is picked. `chosen` is what Dispatch then saves; Cancel changes nothing. */
function useLimit(dispatches: DispatchState | undefined) {
	const [picked, setLimit] = useState<number | null>(null);
	return { limit: picked ?? limitOf(dispatches), chosen: picked === null ? {} : { limit: picked }, setLimit };
}

/** What the dialog holds and does: the tracker picked, each issue's choices, and the run, over what the store has read. */
function useDispatchForm(repository: Repository) {
	const store = useStore();
	const state = useAppState();
	const { path } = repository;
	const board = state.issueBoards[path] ?? emptyBoard();
	const [since] = useState(() => Date.now());
	const [picked, setPicked] = useState<IssueTracker | null>(board.picked);
	const { limit, chosen, setLimit } = useLimit(state.dispatches[path]);
	const [choices, setChoices] = useState<RowChoices>({});
	const { submission, state: submitted } = useSubmission(() => store.closeDialog());
	const tracker = boardTracker(board.trackers, picked);
	const workflows = useDispatchReads(path, tracker);
	const sources = sourcesOf(state, repository, board, workflows, limit);
	const version = state.timber?.known && state.timber.status.state === "ready" ? state.timber.status.version : null;
	const body = dispatchBody(board, tracker, since, version);
	const found = body.kind === "issues" && body.good.result.outcome === "found" ? body.good.result : null;
	const rows = dispatchRows(found?.issues ?? [], choices, sources);
	const issues = dispatchedIssues(rows);
	const change = (key: string, next: Partial<RowChoice>) => {
		setChoices(current => withChoice(current, key, next));
		submission.clearFailure();
	};
	const run = async (): Promise<SubmissionOutcome> => {
		const refused = await store.dispatchIssues({ repository: path, issues, ...chosen });
		return refused === null ? { ok: true, toast: describeDispatching(issues.length) } : { ok: false, failure: { command: null, diagnostic: refused, output: null } };
	};
	return {
		state, board, tracker, workflows, body, rows, issues, submitted, limit, setLimit, setPicked, change,
		truncated: found?.truncated ?? false,
		pickWorkflow: (key: string, workflow: string | null) => change(key, workflowPicked(workflow, sources)),
		submit: () => void submission.submit(run),
		async refresh() {
			await store.readBoardTrackers(path);
			if (tracker !== null) await store.readOpenIssues(path, tracker);
		},
	};
}
type DispatchForm = ReturnType<typeof useDispatchForm>;

/** The Tracker field, only with two or more set up. */
function trackerField({ board: { trackers }, tracker, setPicked }: DispatchForm) {
	const choices = boardTrackerChoices(trackers);
	if (choices.length === 0 || tracker === null) return null;
	return (
		<label className="field">
			<span className="field-label">Tracker</span>
			<select className="field-input" name="tracker" value={tracker} onChange={event => setPicked(event.target.value as IssueTracker)}>
				{choices.map(one => <option key={one} value={one}>{boardTrackerOption(trackers, one)}</option>)}
			</select>
		</label>
	);
}

/** The Workers at once field, under the list. */
function limitField({ limit, setLimit }: DispatchForm) {
	return (
		<div className="field dispatch-limit">
			<label className="field-label" htmlFor="dispatch-limit">{LIMIT_LABEL}</label>
			<select id="dispatch-limit" className="field-input" aria-describedby="dispatch-limit-hint" value={limit} onChange={event => setLimit(Number(event.target.value))}>
				{LIMIT_CHOICES.map(choice => <option key={choice} value={choice}>{choice}</option>)}
			</select>
			<span id="dispatch-limit-hint" className="field-hint">{LIMIT_HINT} {QUEUE_RUNS_TEXT}</span>
		</div>
	);
}

/** The open issues, or, in the issues board's words, why there are none to show. */
function issuesPart(form: DispatchForm, openTrackingSettings: () => void) {
	const { body, state, tracker } = form;
	if (body.kind === "loading") return <p className="dialog-note" role="status">Reading the open issues.</p>;
	if (body.kind === "quiet") {
		return (
			<>
				<Quiet {...body} onSettings={body.settings ? openTrackingSettings : null} />
				<div><button type="button" className="button quiet" onClick={() => void form.refresh()}>Refresh</button></div>
			</>
		);
	}
	return tracker !== null && (
		<DispatchList
			rows={form.rows} tracker={tracker} truncated={form.truncated} workflows={form.workflows}
			agents={state.preferences.agents} locations={state.agentLocations} signIns={state.agentSignIns}
			onChange={form.change} onWorkflow={form.pickWorkflow}
		/>
	);
}

/**
 * Dispatch several issues (issue 1091), from the Orchestration board: tick
 * open issues, choose a workflow and an agent for each, read the commands,
 * and start them with one press. The main process does the work after the
 * dialog closed, and the board shows it.
 */
export function DispatchDialog({ repository }: { repository: Repository }) {
	const store = useStore();
	const form = useDispatchForm(repository);
	const { rows, issues } = form;
	const { path } = repository;
	return (
		<OperationDialog
			kind="dispatch-issues"
			title={dispatchTitle(repository.name)}
			className="steady dispatch-dialog"
			command={issues.length === 0 ? NOTHING_TICKED : dispatchCommands(path, issues).join("\n")}
			submission={form.submitted}
			submitLabel={dispatchSubmitLabel(issues.length)}
			reserveLabels={[dispatchSubmitLabel(rows.length)]}
			runningLabel="Starting"
			failureTitle="Could not dispatch the issues"
			canSubmit={issues.length > 0 && rows.every(row => row.problem === null)}
			onSubmit={form.submit}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{DISPATCH_TEXT}</p>
			{trackerField(form)}
			{issuesPart(form, () => store.openDialog({ kind: "settings", section: "repository", repository: path, group: "tracking" }))}
			{rows.length > 0 && limitField(form)}
			{dispatchFollowUps(rows, form.state.setupWaits[path]).map(({ note, command }) => (
				<div key={`${note}\n${command}`}>
					<p className="dialog-note">{note}</p>
					<pre className="dialog-command" aria-label="Command that will start next">{command}</pre>
				</div>
			))}
		</OperationDialog>
	);
}

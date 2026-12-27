import { useEffect, useRef, useState } from "react";
import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import { type DispatchFailure, type DispatchFix, type DispatchRequest, type DispatchState, crewRolesOf, sameIssue } from "../../shared/dispatch";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueTracker, Repository } from "../../shared/model";
import {
	type DispatchRow, type DispatchSources, type RowChoice, type RowChoices, DISPATCH_TEXT, NOTHING_TICKED,
	QUICK_FIX_TEXT, START_FROM_LABEL, STARTS_NOW, describeDispatching, describeNotOffered, dispatchCommands, dispatchFollowUps, dispatchRows, dispatchSubmitLabel, dispatchTitle, dispatchedIssues, fieldOf, openIssuesHeading, placesOfRow, rowKey, workflowPicked,
} from "../dispatch-format";
import { type RaceSources, RACE_TEXT, firstRacers } from "../race-format";
import { joinNames } from "../start-work-format";
import { offeredArenaTools } from "../../shared/arenas";
import { RaceFields } from "./RaceFields";
import { useArenaTools } from "./use-arena-tools";
import { useModelLists } from "../use-model-lists";
import { blockerLabel } from "../start-work-format";
import { type TaskDraft, type TaskRow, createdIssue, draftOf, newDraft, replacesFailed, taskIssueRequest, taskRows, withCrewPickedDrafts } from "../dispatch-task-format";
import { useRowPicks } from "../use-row-picks";
import { freePlaces, limitOf } from "../dispatch-queue-format";
import { describeNewIssue, describeNewIssueFailure } from "../new-issue-format";
import { type BoardBody, boardBodyOf } from "../issue-board-body";
import { boardTracker, boardTrackerChoices, boardTrackerOption, describeTruncated } from "../issue-board-format";
import { type IssueBoard, boardKey, emptyBoard } from "../store/issue-board";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type AppState, repositoryPick } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import type { NotOffered } from "../../shared/dispatch-offer";
import { DispatchAgentFields } from "./DispatchAgentFields";
import { DispatchCrewField, DispatchLimitField, DispatchStartField, DispatchWorkflowOptions } from "./DispatchFields";
import { DispatchTasks } from "./DispatchTasks";
import { Quiet } from "./IssuesBoard";
import { OperationDialog } from "./OperationDialog";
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
	/** The saved agents Dispatch does not offer (issue 1232). */
	notOffered: readonly NotOffered[];
	/** What a race (issue 1244) is judged against, or left out where nothing can be raced. */
	race?: RaceSources | undefined;
	/** The choices as made, which hold each race's fields. */
	choices?: RowChoices;
	onChange: (key: string, change: Partial<RowChoice>) => void;
	onWorkflow: (key: string, workflow: string | null) => void;
}

/** A ticked row's Race switch (issue 1244), then its race's agents, or the one agent's fields. */
function agentCell(props: DispatchListProps, row: DispatchRow) {
	const { issue } = row;
	const { race } = props;
	const drafts = props.choices?.[row.key]?.racers;
	const agentFields = (
		<DispatchAgentFields
			start={row} label={field => fieldOf(field, issue.tracker, issue.key)} disabled={!row.ticked}
			agents={props.agents} locations={props.locations} signIns={props.signIns} notOffered={props.notOffered}
			onAgent={agent => props.onChange(row.key, { agent })} onFields={fields => props.onChange(row.key, { fields })}
		/>
	);
	if (race === undefined || !row.ticked) return agentFields;
	const toggle = (on: boolean) => props.onChange(row.key, { racers: on ? firstRacers(row.plan.source === "workflow" ? undefined : row.plan.agent?.name, props.agents, race) : undefined });
	return (
		<>
			<label className="dispatch-race">
				<input type="checkbox" aria-label={fieldOf(RACE_TEXT.race, issue.tracker, issue.key)} checked={row.race !== null} disabled={race.unsupported && row.race === null} onChange={event => toggle(event.target.checked)} />
				{RACE_TEXT.race}
			</label>
			{race.unsupported && <span className="dispatch-note">{RACE_TEXT.unsupported}</span>}
			{row.race === null || drafts === undefined ? agentFields : (
				<RaceFields
					race={row.race} drafts={drafts} sources={race} agents={props.agents} locations={props.locations} signIns={props.signIns}
					label={(field, at) => `${fieldOf(field, issue.tracker, issue.key)}, racer ${at}`} onChange={racers => props.onChange(row.key, { racers })}
				/>
			)}
		</>
	);
}

/** One issue: its tick, key, title, and note, then its workflow, and its agent with a model and effort. */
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
						{row.crewNote !== null && <span className="dispatch-note">{row.crewNote}</span>}
						{row.problem !== null && <span className="dispatch-note" role="status">{row.problem}</span>}
					</span>
				</label>
				{row.ticked && row.offer !== null && (
					<DispatchStartField
						offer={row.offer} blocker={blockerLabel(issue, row.offer)} label={fieldOf(START_FROM_LABEL, issue.tracker, issue.key)}
						chosen={row.from !== null} onChoose={stacked => props.onChange(row.key, { stacked })}
					/>
				)}
			</td>
			{workflows.length > 0 && (
				<td className={pick}>
					<select className="field-input" aria-label={fieldOf("Workflow", issue.tracker, issue.key)} value={row.workflow ?? ""} disabled={!row.ticked || row.race !== null} onChange={event => props.onWorkflow(row.key, workflowOfOption(event.target.value))}>
						<DispatchWorkflowOptions workflows={workflows} />
					</select>
				</td>
			)}
			<td className={`${pick} dispatch-agent`}>{agentCell(props, row)}</td>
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
						<th scope="col" className="dispatch-pick dispatch-agent">Agent and model</th>
					</tr>
				</thead>
				<tbody>{rows.map(row => issueRow(props, row, offered))}</tbody>
			</table>
			{describeNotOffered(props.notOffered).map(line => <p key={line} className="field-hint">{line}</p>)}
			{truncated && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
			{workflows?.ok === false && <p className="field-hint" role="status">Workflows could not be read, so none can be picked. {workflows.message}</p>}
		</>
	);
}

/** The dialog's rows and typed tasks, with Timber's models for the tool of each agent they come to. */
function useStarts(repository: string, issues: readonly SuggestedIssue[], sources: DispatchSources, choices: RowChoices, drafts: readonly TaskDraft[]) {
	const { lists, read } = useModelLists(repository);
	const listed = { ...sources, models: lists };
	const rows = dispatchRows(issues, choices, listed);
	const typed = taskRows(drafts, listed, rows.filter(row => row.note === STARTS_NOW).reduce((sum, row) => sum + placesOfRow(row), 0));
	const tools = [...rows, ...typed.map(row => row.start), ...rows.flatMap(row => row.race?.racers ?? [])].flatMap(row => row.model?.tool ?? []).join(" ");
	useEffect(() => read(tools), [read, tools]);
	return { rows, typed };
}

/** The typed tasks (issue 1233), and the issues made from them while the dialog is open. */
function useTasks(repository: string, again: DispatchFix | undefined, agents: readonly AgentSetting[], onMade: (issue: SuggestedIssue) => void) {
	const store = useStore();
	const [drafts, setDrafts] = useState<TaskDraft[]>(() => again === undefined ? [] : [draftOf(1, again, agents)]);
	const next = useRef(drafts.length);
	const [made, setMade] = useState<SuggestedIssue[]>([]);
	const change = (id: number, next: Partial<TaskDraft>) => setDrafts(current => current.map(draft => draft.id === id ? { ...draft, ...next } : draft));
	const remove = (id: number) => setDrafts(current => current.filter(draft => draft.id !== id));
	async function create({ draft }: TaskRow, tracker: IssueTracker, listed: readonly SuggestedIssue[], version: string | null) {
		if (draft.creating) return;
		const request = taskIssueRequest(tracker, draft);
		change(draft.id, { creating: true, failure: undefined });
		const result = await store.createBoardIssue(repository, request);
		if (result.outcome !== "created") return change(draft.id, { creating: false, failure: describeNewIssueFailure(result, version) });
		const said = describeNewIssue(result, tracker, request);
		store.showToast(said.text, said.problem);
		const issue = createdIssue(tracker, result, listed);
		setMade(current => [...current, issue]);
		remove(draft.id);
		onMade(issue);
	}
	const followCrew = () => setDrafts(withCrewPickedDrafts);
	return { drafts, made, change, remove, create, followCrew, add: () => setDrafts(current => [...current, newDraft(++next.current)]) };
}

/** The tracker's list with the issues made here that it does not have yet. */
const withMade = (listed: readonly SuggestedIssue[], made: readonly SuggestedIssue[], tracker: IssueTracker | null) =>
	[...listed, ...made.filter(issue => issue.tracker === tracker && !listed.some(other => sameIssue(other, issue)))];

/** What the desktop answers of a repository's dispatches, as the dialog's rows read it. */
function dispatchedOf(dispatches: AppState["dispatches"][string] | undefined, limit: number, crew: string | undefined) {
	return {
		starting: dispatches?.starting ?? [],
		queue: dispatches?.queue ?? [],
		free: freePlaces(dispatches, limit),
		notOffered: dispatches?.notOffered ?? [],
		...crewRolesOf(dispatches, crew),
	};
}

function sourcesOf(state: AppState, repository: Repository, board: IssueBoard, workflows: WorkflowOptions, limit: number, crew: string | undefined): DispatchSources {
	return {
		...dispatchedOf(state.dispatches[repository.path], limit, crew),
		githubRepository: board.trackers?.ok ? board.trackers.githubRepository : null,
		worktrees: repository.worktrees,
		repository,
		agents: state.preferences.agents,
		locations: state.agentLocations,
		repositoryAgent: repositoryPick(state, repository.path),
		workflows,
	};
}

/** What a race (issue 1244) is judged against here: the agents' sign-ins, Timber's arena tools, and the limit in the dialog. */
function useRaceSources(repository: string, state: AppState, limit: number): RaceSources {
	const tools = useArenaTools(repository);
	return {
		kinds: state.preferences.agentSignInKinds, tools: tools === null ? null : offeredArenaTools(tools), limit,
		unsupported: state.arenas[repository]?.state === "unsupported", by: "dispatch",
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

/** Sends the dispatch, as the dialog's submit reads its answer. */
async function dispatchOutcome(store: ReturnType<typeof useStore>, request: DispatchRequest): Promise<SubmissionOutcome> {
	const refused = await store.dispatchIssues(request);
	return refused === null ? { ok: true, toast: describeDispatching(request.issues.length, request.fixes?.length) } : { ok: false, failure: { command: null, diagnostic: refused, output: null } };
}

/** The Timber the dialog's words and failures name, or null while it is not known to run. */
const readyVersion = ({ timber }: AppState) => timber?.known && timber.status.state === "ready" ? timber.status.version : null;

/** The issues the tracker's answer lists, or null while there is none. */
const foundIn = (body: BoardBody) => body.kind === "issues" && body.good.result.outcome === "found" ? body.good.result : null;

/** Whether there is something to start, and every ticked row and typed task can. */
const allReady = (count: number, rows: readonly DispatchRow[], typed: readonly TaskRow[]) => count > 0 && rows.every(row => row.problem === null) && typed.every(row => row.fix !== null);

/** What the dialog sends. `fixes` is left out with none. */
const requestOf = (repository: string, issues: DispatchRequest["issues"], fixes: readonly DispatchFix[], chosen: Pick<DispatchRequest, "limit">): DispatchRequest =>
	({ repository, issues, ...(fixes.length === 0 ? {} : { fixes: [...fixes] }), ...chosen });

/** A quick fix typed in again and sent on another branch: its old line goes once the new one is taken. */
async function forgetting(store: ReturnType<typeof useStore>, repository: string, again: (DispatchFailure & DispatchFix) | undefined, typed: readonly TaskRow[], outcome: Promise<SubmissionOutcome>) {
	const answer = await outcome;
	if (answer.ok && again !== undefined && replacesFailed(again, typed)) store.dismissDispatchFailure(repository, again);
	return answer;
}

/** What the dialog holds and does: the tracker picked, each issue's choices, the typed tasks, and the run, over what the store has read. */
function useDispatchForm(repository: Repository, again: (DispatchFailure & DispatchFix) | undefined) {
	const store = useStore();
	const state = useAppState();
	const { path } = repository;
	const board = state.issueBoards[path] ?? emptyBoard();
	const [since] = useState(() => Date.now());
	const [picked, setPicked] = useState<IssueTracker | null>(board.picked);
	const { limit, chosen, setLimit } = useLimit(state.dispatches[path]);
	const { submission, state: submitted } = useSubmission(() => store.closeDialog());
	const picks = useRowPicks(() => submission.clearFailure());
	const { change, crew } = picks;
	const tracker = boardTracker(board.trackers, picked);
	const workflows = useDispatchReads(path, tracker);
	const race = useRaceSources(path, state, limit);
	const sources = { ...sourcesOf(state, repository, board, workflows, limit, crew), race };
	const version = readyVersion(state);
	const body = dispatchBody(board, tracker, since, version);
	const found = foundIn(body);
	const tasks = useTasks(path, again, state.preferences.agents, issue => change(rowKey(issue), { ticked: true }));
	const { rows, typed } = useStarts(path, withMade(found?.issues ?? [], tasks.made, tracker), sources, picks.choices, tasks.drafts);
	const issues = dispatchedIssues(rows);
	const fixes = typed.flatMap(row => row.fix ?? []);
	const pickCrew = (next: string) => {
		picks.pickCrew(next);
		tasks.followCrew();
	};
	const run = () => forgetting(store, path, again, typed, dispatchOutcome(store, requestOf(path, issues, fixes, chosen)));
	return {
		notOffered: sources.notOffered, race, choices: picks.choices, state, board, tracker, workflows, body, rows, issues, fixes, typed, tasks, submitted, limit, setLimit, setPicked, change, crew, pickCrew,
		truncated: found?.truncated ?? false,
		/** Whether every ticked row and typed task can start. */
		ready: allReady(issues.length + fixes.length, rows, typed),
		pickWorkflow: (key: string, workflow: string | null) => change(key, workflowPicked(workflow, sources)),
		createIssue: (row: TaskRow) => void (tracker !== null && tasks.create(row, tracker, found?.issues ?? [], version)),
		submit: () => void submission.submit(run),
		async refresh() {
			await store.readBoardTrackers(path);
			if (tracker !== null) await store.readOpenIssues(path, tracker);
		},
	};
}
type DispatchForm = ReturnType<typeof useDispatchForm>;

/** The Tracker field, only with two or more set up. The Plan box asks with it too. */
export function trackerField(trackers: IssueBoard["trackers"], tracker: IssueTracker | null, setPicked: (tracker: IssueTracker) => void) {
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

/** While there are no open issues to show: that they are being read, or why not, in the issues board's words. */
export function noIssuesPart(body: Exclude<BoardBody, { kind: "issues" }>, refresh: () => Promise<void>, openTrackingSettings: () => void) {
	if (body.kind === "loading") return <p className="dialog-note" role="status">Reading the open issues.</p>;
	return (
		<>
			<Quiet {...body} onSettings={body.settings ? openTrackingSettings : null} />
			<div><button type="button" className="button quiet" onClick={() => void refresh()}>Refresh</button></div>
		</>
	);
}

/** The open issues, or why there are none to show. An issue made here shows either way. */
function issuesPart(form: DispatchForm, openTrackingSettings: () => void) {
	const { body, state, tracker, rows } = form;
	const quiet = body.kind === "issues" ? null : noIssuesPart(body, form.refresh, openTrackingSettings);
	if (quiet !== null && rows.length === 0) return quiet;
	return tracker !== null && (
		<>
			{quiet}
			<DispatchList
				rows={rows} tracker={tracker} truncated={form.truncated} workflows={form.workflows}
				agents={state.preferences.agents} locations={state.agentLocations} signIns={state.agentSignIns} notOffered={form.notOffered}
				race={form.race} choices={form.choices} onChange={form.change} onWorkflow={form.pickWorkflow}
			/>
		</>
	);
}

/** The typed tasks, with what their fields read. */
function tasksPart(form: DispatchForm) {
	const { state, tasks } = form;
	return (
		<DispatchTasks
			rows={form.typed} tracker={form.tracker} agents={state.preferences.agents} locations={state.agentLocations} signIns={state.agentSignIns} notOffered={form.notOffered}
			onAdd={tasks.add} onChange={tasks.change} onRemove={tasks.remove} onCreate={form.createIssue}
		/>
	);
}

/** What starts after the worktrees: the ticked rows' and the quick fixes'. */
function followUpsPart({ rows, typed, state }: DispatchForm, repository: string) {
	const fixes = typed.flatMap(({ fix, start }) => fix === null || start.plan.source === "workflow" || start.plan.agent === null ? [] : [{ branch: fix.branch, brief: fix.brief, agent: start.plan.agent.name, command: start.command ?? start.plan.agent.command }]);
	const raced = rows.filter(row => row.ticked && row.race !== null).map(row => row.label);
	const note = raced.length === 0 ? null : <p key="race" className="dialog-note">{RACE_TEXT.then(joinNames(raced))}</p>;
	return [note, ...dispatchFollowUps(rows, state.setupWaits[repository], fixes).map(({ note, command }) => (
		<div key={`${note}\n${command}`}>
			<p className="dialog-note">{note}</p>
			<pre className="dialog-command" aria-label="Command that will start next">{command}</pre>
		</div>
	))];
}

/**
 * Dispatch several issues (issue 1091), from the Orchestration board: tick
 * open issues, choose a workflow and an agent for each, read the commands,
 * and start them with one press. A task can be typed too (issue 1233): a
 * quick fix without an issue, or an issue made first. The main process does
 * the work after the dialog closed, and the board shows it. `again` is a
 * quick fix that started nothing, typed in already.
 */
export function DispatchDialog({ repository, again }: { repository: Repository; again?: (DispatchFailure & DispatchFix) | undefined }) {
	const store = useStore();
	const form = useDispatchForm(repository, again);
	const { rows, issues, fixes, typed } = form;
	const { path } = repository;
	const count = issues.length + fixes.length;
	return (
		<OperationDialog
			kind="dispatch-issues"
			title={dispatchTitle(repository.name)}
			className="steady dispatch-dialog"
			command={count === 0 ? NOTHING_TICKED : dispatchCommands(path, [...issues, ...fixes], form.state.preferences.agents).join("\n")}
			submission={form.submitted}
			submitLabel={dispatchSubmitLabel(count)}
			reserveLabels={[dispatchSubmitLabel(rows.length + typed.length)]}
			runningLabel="Starting"
			failureTitle="Could not dispatch"
			canSubmit={form.ready}
			// A click outside never throws away what was typed.
			busy={typed.some(({ draft }) => draft.text !== "" || draft.branch !== null || draft.title !== null || draft.creating)}
			onSubmit={form.submit}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{DISPATCH_TEXT} {QUICK_FIX_TEXT}</p>
			{trackerField(form.board.trackers, form.tracker, form.setPicked)}
			<DispatchCrewField state={form.state.dispatches[path]} pick={form.crew} onPick={form.pickCrew} />
			{issuesPart(form, () => store.openDialog({ kind: "settings", section: "repository", repository: path, group: "tracking" }))}
			{tasksPart(form)}
			{rows.length + typed.length > 0 && <DispatchLimitField limit={form.limit} onLimit={form.setLimit} />}
			{followUpsPart(form, path)}
		</OperationDialog>
	);
}

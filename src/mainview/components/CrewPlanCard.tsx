import { useEffect, useState } from "react";
import type { AddAnswer } from "../../shared/crew-add";
import { addedNote } from "../../shared/crew-added";
import { CREW_BODY_LIMIT, CREW_COMMENT_LIMIT, CREW_TITLE_LIMIT, type CrewAsk, type CrewPlanView, type CrewRow, REPORT_BRIEF, type RowIssue, rowWorker } from "../../shared/crew-plan";
import type { DispatchState } from "../../shared/dispatch";
import { ISSUE_TRACKERS } from "../../shared/issue-trackers";
import { MEMBERSHIP_TEXT } from "../plan-membership-format";
import type { IssueTracker } from "../../shared/model";
import { offeredArenaTools } from "../../shared/arenas";
import { planCollapsed } from "../../shared/collapsed-plans";
import { type PlanAgents, addRows, modelTools, problemOf, raceChange, raceHereOf, rowControls, rowRacers, sentRow } from "../crew-plan-rows";
import { type RaceSources, RACE_TEXT, firstRacers } from "../race-format";
import { type AddDrafts, CrewAddRequests } from "./CrewAddRequests";
import { MergeTick } from "./MergeControls";
import { RaceFields } from "./RaceFields";
import { useArenaTools } from "./use-arena-tools";
import { PLAN_TEXT, type PlanDraft, type RowChange, type RowRacing, briefLine, changedIssue, describeRowState, describeRowWho, hasPlanToShow, rowCommands, workerCommands } from "../crew-plan-format";
import { TRACKER_NAMES } from "../issue-format";
import { useAppState, useStore } from "../store/react";
import { useModelLists } from "../use-model-lists";
import { PlanAgentFields } from "./PlanAgentFields";
import { PlanFold } from "./PlanFold";

export interface CrewPlanViewProps extends PlanAgents {
	view: CrewPlanView;
	dispatches: DispatchState | undefined;
	draft: PlanDraft;
	/** A decision is on its way. */
	busy: boolean;
	/** Why the last press did nothing, or null. */
	failure: string | null;
	/** What a race (issue 1244) is judged against here: Timber's arena tools once read, and whether it has arenas. */
	arenas?: Pick<RaceSources, "tools" | "unsupported">;
	onDraft: (draft: PlanDraft) => void;
	onApprove: (rows: CrewRow[]) => void;
	onSendBack: (comment: string) => void;
	onClear: () => void;
	/** Take a worker the person added out of the plan (issue 1341). */
	onRemoveAdded: (worker: string) => void;
	onAsk: (ask: CrewAsk, approve: boolean) => void;
	/** The person's answer to a `timber crew add` (issue 1343), and what is written on each and not sent. */
	onAnswerAdd: (id: string, answer: AddAnswer) => void;
	addDrafts: AddDrafts;
	onPause: (paused: boolean) => void;
	/** Turn "Merge when ready" (issue 1554) on or off for the approved plan. */
	onMerge: (on: boolean) => void;
	/** The approved plan shows as its one-line heading (issue 1513). */
	collapsed: boolean;
	onCollapse: (collapsed: boolean) => void;
}

type Edit = (change: RowChange) => void;

function TrackerSelect({ value, label, onPick }: { value: IssueTracker | null; label: string; onPick: (tracker: IssueTracker) => void }) {
	return (
		<select className="field-input" aria-label={label} value={value ?? ""} onChange={event => onPick(event.target.value as IssueTracker)}>
			{value === null && <option value="">{PLAN_TEXT.pickTracker}</option>}
			{ISSUE_TRACKERS.map(tracker => <option key={tracker} value={tracker}>{TRACKER_NAMES[tracker]}</option>)}
		</select>
	);
}

function issueFields(issue: RowIssue, of: string, edit: Edit) {
	if (issue.kind === "none") {
		return <input className="field-input" aria-label={`Branch for ${of}`} value={issue.branch} onChange={event => edit({ issue: { ...issue, branch: event.target.value } })} />;
	}
	const tracker = <TrackerSelect value={issue.tracker} label={`Tracker for ${of}`} onPick={picked => edit({ issue: { ...issue, tracker: picked } })} />;
	if (issue.kind === "use") {
		return <>{tracker}<input className="field-input" aria-label={`Issue for ${of}`} placeholder="Number or key" value={issue.key} onChange={event => edit({ issue: { ...issue, key: event.target.value.trim() } })} /></>;
	}
	return (
		<>
			{tracker}
			<input className="field-input crew-plan-wide" aria-label={`Issue title for ${of}`} maxLength={CREW_TITLE_LIMIT} value={issue.title} onChange={event => edit({ issue: { ...issue, title: event.target.value } })} />
			<textarea className="field-input crew-plan-wide" rows={3} maxLength={CREW_BODY_LIMIT} aria-label={`Issue body for ${of}`} placeholder="Issue body" value={issue.body} onChange={event => edit({ issue: { ...issue, body: event.target.value } })} />
		</>
	);
}

/** Before Timber's arena tools are read, no agent is left out for them. */
const NO_ARENA_READ: Pick<RaceSources, "tools" | "unsupported"> = { tools: null, unsupported: false };

const racingOf = (row: CrewRow, { agents }: Pick<PlanAgents, "agents">): RowRacing | null => row.racers === undefined ? null : { racers: row.racers, agents };

interface RowProps {
	repository: string;
	row: CrewRow;
	at: number;
	count: number;
	busy: boolean;
	from: PlanAgents;
	arenas: CrewPlanViewProps["arenas"];
	edit: Edit;
	move: (by: -1 | 1) => void;
	remove: () => void;
}

/** The commands a row runs and the line its agent is sent first. */
function RowShown({ repository, issue, racing }: { repository: string; issue: RowIssue; racing: RowRacing | null }) {
	return (
		<>
			{rowCommands(repository, issue, racing).map(command => <code key={command} className="crew-plan-command">{command}</code>)}
			{issue.kind === "new" && <p className="crew-plan-note">{PLAN_TEXT.unmade}</p>}
			<p className="crew-plan-note">{PLAN_TEXT.briefLine} <span className="crew-plan-line">{briefLine(issue)}</span></p>
		</>
	);
}

/** How to ask and report, which the app adds under each brief (see `delegatedBrief`). */
function BriefEnd() {
	return <details className="crew-plan-note"><summary>{PLAN_TEXT.briefEnd}</summary><p className="crew-plan-text">{REPORT_BRIEF}</p></details>;
}

/** A row's Race switch (issue 1244), then its race's agents, or the one agent's fields. */
function RowAgents({ row, of, from, arenas = NO_ARENA_READ, edit }: Pick<RowProps, "row" | "from" | "edit" | "arenas"> & { of: string }) {
	const sources: RaceSources = { kinds: from.kinds, ...arenas, limit: null, by: "app" };
	const raced = row.racers !== undefined;
	const { drafts, race } = rowRacers(row, from);
	return (
		<>
			<label className="dispatch-race">
				<input type="checkbox" aria-label={`${RACE_TEXT.race} ${of}`} checked={raced} disabled={arenas.unsupported && !raced} onChange={event => edit(raceChange(row, event.target.checked ? firstRacers(row.agent, from.agents, sources) : null))} />
				{RACE_TEXT.race}
			</label>
			{arenas.unsupported && !raced && <p className="crew-plan-note">{RACE_TEXT.unsupported}</p>}
			{raced
				? <RaceFields race={race} drafts={drafts} sources={sources} agents={from.agents} locations={from.locations} signIns={from.signIns} label={(field, racer) => `${field} for ${of}, racer ${racer}`} onChange={next => edit(raceChange(row, next))} />
				: <PlanAgentFields row={row} of={of} from={from} className="crew-plan-fields" noteClass="field-hint" edit={edit} />}
		</>
	);
}

/** One task of the proposed plan, every part of it editable. */
function ProposedRow({ repository, row, at, count, busy, from, arenas, edit, move, remove }: RowProps) {
	const of = `task ${at + 1}`;
	const problem = problemOf(row, from);
	const choices = [["use", PLAN_TEXT.use], ["new", PLAN_TEXT.create], ["none", PLAN_TEXT.none]] as const;
	return (
		<li className="crew-plan-row">
			<div className="crew-plan-row-head">
				<span className="crew-plan-number">{at + 1}</span>
				<input className="field-input crew-plan-title" aria-label={`Title of ${of}`} maxLength={CREW_TITLE_LIMIT} value={row.title} onChange={event => edit({ title: event.target.value })} />
				<button type="button" className="text-button" aria-label={`${PLAN_TEXT.up}: ${of}`} disabled={busy || at === 0} onClick={() => move(-1)}>{PLAN_TEXT.up}</button>
				<button type="button" className="text-button" aria-label={`${PLAN_TEXT.down}: ${of}`} disabled={busy || at === count - 1} onClick={() => move(1)}>{PLAN_TEXT.down}</button>
				<button type="button" className="text-button" aria-label={`${PLAN_TEXT.remove} ${of}`} disabled={busy || count === 1} onClick={remove}>{PLAN_TEXT.remove}</button>
			</div>
			<textarea className="field-input crew-plan-brief" rows={3} aria-label={`Brief for ${of}`} value={row.brief} onChange={event => edit({ brief: event.target.value })} />
			<div className="crew-plan-fields">
				<select className="field-input" aria-label={`Issue choice for ${of}`} value={row.issue.kind} onChange={event => edit({ issue: changedIssue(row.issue, event.target.value as RowIssue["kind"], row.title) })}>
					{choices.map(([kind, words]) => <option key={kind} value={kind}>{words}</option>)}
				</select>
				{issueFields(row.issue, of, edit)}
			</div>
			<RowAgents row={row} of={of} from={from} arenas={arenas} edit={edit} />
			<RowShown repository={repository} issue={row.issue} racing={racingOf(row, from)} />
			{problem !== null && <p className="crew-plan-problem" role="alert">{problem}</p>}
			{row.unsure !== undefined && <button type="button" className="text-button" aria-label={`${PLAN_TEXT.createAgain}: ${of}`} onClick={() => edit({ unsure: undefined })}>{PLAN_TEXT.createAgain}</button>}
		</li>
	);
}

/** The plan that waits for the person, with Approve and Send back. */
function proposedPlan(props: CrewPlanViewProps) {
	const { view, draft, busy, onDraft, onApprove, onSendBack } = props;
	const proposed = view.proposed!;
	const rows = draft.rows;
	const waiting = busy || view.deciding;
	const change = (next: CrewRow[]) => onDraft({ ...draft, rows: next });
	const blocked = rows.some(row => problemOf(row, props) !== null);
	const added = addedNote({ proposed: { ...proposed, rows }, approved: view.approved }, draft.merge === true);
	return (
		<div className="crew-plan-part" role="group" aria-label={PLAN_TEXT.proposed}>
			<h4 className="crew-plan-heading">{PLAN_TEXT.proposed}</h4>
			{proposed.goal !== "" && <p className="crew-plan-goal">{proposed.goal}</p>}
			<p className="crew-plan-note">{proposed.heard ? PLAN_TEXT.nothingYet : PLAN_TEXT.unheard}</p>
			{proposed.review !== undefined && <p className="crew-plan-note">{proposed.review}</p>}
			{added !== null && <p className="crew-plan-note">{added}</p>}
			<ol className="crew-plan-rows">
				{rows.map((row, at) => (
					<ProposedRow
						key={row.id} repository={view.repository} row={row} at={at} count={rows.length} busy={waiting} from={props} arenas={props.arenas}
						{...rowControls(rows, at, change)}
					/>
				))}
			</ol>
			<BriefEnd />
			<MergeTick checked={draft.merge === true} disabled={waiting} unavailable={view.merge?.unavailable} noteClass="crew-plan-note" onChange={merge => onDraft({ ...draft, merge })} />
			<div className="crew-plan-actions">
				<button type="button" className="button primary" disabled={waiting || blocked} onClick={() => onApprove(rows.map(row => sentRow(row, props)))}>{waiting ? PLAN_TEXT.approving : PLAN_TEXT.approve}</button>
				<textarea className="field-input crew-plan-comment" rows={1} maxLength={CREW_COMMENT_LIMIT} aria-label={PLAN_TEXT.comment} placeholder={PLAN_TEXT.comment} value={draft.comment} onChange={event => onDraft({ ...draft, comment: event.target.value })} />
				<button type="button" className="button" disabled={waiting} onClick={() => onSendBack(draft.comment)}>{PLAN_TEXT.sendBack}</button>
			</div>
		</div>
	);
}

/** What an approved row runs: its commands, or for a worker added while it ran, that nothing does, and Remove. */
function approvedRuns({ view, busy, onRemoveAdded, agents }: CrewPlanViewProps, row: CrewRow) {
	if (row.added === undefined) return rowCommands(view.repository, row.issue, racingOf(row, { agents })).map(command => <code key={command} className="crew-plan-command">{command}</code>);
	const worker = rowWorker(row)!;
	return (
		<div className="crew-plan-actions">
			<span className="crew-plan-note">{PLAN_TEXT.added}</span>
			<button type="button" className="text-button" title={MEMBERSHIP_TEXT.removeTitle} aria-label={`${MEMBERSHIP_TEXT.remove}: ${worker}`} disabled={busy} onClick={() => onRemoveAdded(worker)}>{MEMBERSHIP_TEXT.remove}</button>
		</div>
	);
}

function approvedPlan(props: CrewPlanViewProps) {
	const { view, dispatches, busy, onClear, onMerge, collapsed, onCollapse } = props;
	const { id, rows, goal } = view.approved!;
	const body = `crew-plan-approved-${id}`;
	return (
		<div className="crew-plan-part" role="group" aria-label={PLAN_TEXT.approved}>
			<div className="crew-plan-row-head">
				<h4 className="crew-plan-heading"><PlanFold tasks={rows.length} open={!collapsed} body={body} className="section-fold" onCollapse={onCollapse} /></h4>
				<button type="button" className="text-button" disabled={busy} onClick={onClear}>{PLAN_TEXT.clear}</button>
			</div>
			{!collapsed && (
				<div id={body} className="crew-plan-part">
					{goal !== "" && <p className="crew-plan-goal">{goal}</p>}
					<MergeTick checked={view.merge?.on === true} disabled={busy} unavailable={view.merge?.unavailable} noteClass="crew-plan-note" onChange={onMerge} />
					<ol className="crew-plan-rows">
						{rows.map((row, at) => (
							<li key={row.id} className="crew-plan-row">
								<div className="crew-plan-row-head">
									<span className="crew-plan-number">{at + 1}</span>
									<span className="crew-plan-title">{row.title}</span>
									<span className="crew-plan-note">{describeRowWho(row)}</span>
									<span className="crew-plan-state">{describeRowState(row, dispatches)}</span>
								</div>
								{approvedRuns(props, row)}
								<details className="crew-plan-note"><summary>Brief</summary><p className="crew-plan-text">{row.brief}</p></details>
							</li>
						))}
					</ol>
				</div>
			)}
		</div>
	);
}

/** The tasks outside the approved plan, which the orchestrator waits on. */
function askedTasks({ view, busy, onAsk }: CrewPlanViewProps) {
	return (
		<div className="crew-plan-part" role="group" aria-label={PLAN_TEXT.asks}>
			<h4 className="crew-plan-heading">{PLAN_TEXT.asks}</h4>
			<ul className="crew-plan-rows">
				{view.asks.map(ask => (
					<li key={ask.id} className="crew-plan-row">
						<div className="crew-plan-row-head">
							<span className="crew-plan-title">{ask.worker}</span>
							<span className="crew-plan-note">{[ask.agent, ask.model, ask.effort].filter(Boolean).join(" \u00b7 ")}</span>
						</div>
						<p className="crew-plan-note">{ask.reason}</p>
						<p className="crew-plan-text" tabIndex={0}>{ask.brief}</p>
						{workerCommands(view.repository, ask.worker).map(command => <code key={command} className="crew-plan-command">{command}</code>)}
						<div className="crew-plan-actions">
							<button type="button" className="button primary" aria-label={`${PLAN_TEXT.start}: ${ask.worker}`} disabled={busy} onClick={() => onAsk(ask, true)}>{PLAN_TEXT.start}</button>
							<button type="button" className="button" aria-label={`${PLAN_TEXT.refuse}: ${ask.worker}`} disabled={busy} onClick={() => onAsk(ask, false)}>{PLAN_TEXT.refuse}</button>
						</div>
					</li>
				))}
			</ul>
			<BriefEnd />
		</div>
	);
}

/** The orchestrator's plan on the board (issue 1238). Holds no state; `CrewPlanCard` gives it what the store has. */
export function CrewPlanBoard(props: CrewPlanViewProps) {
	const { view, busy, failure, onPause } = props;
	return (
		<section className="orchestration-group crew-plan" aria-label="Orchestrator's plan">
			<div className="crew-plan-row-head">
				<h3 className="orchestration-group-title">Plan</h3>
				<button type="button" className="text-button" disabled={busy} onClick={() => onPause(!view.paused)}>{view.paused ? PLAN_TEXT.resume : PLAN_TEXT.pause}</button>
			</div>
			{view.paused && <p className="crew-plan-note" role="status">{PLAN_TEXT.paused}</p>}
			<CrewAddRequests view={view} from={props} busy={busy} drafts={props.addDrafts} onAnswer={props.onAnswerAdd} />
			{view.asks.length > 0 && askedTasks(props)}
			{view.proposed !== null && proposedPlan(props)}
			{view.approved !== null && approvedPlan(props)}
			{failure !== null && <p className="crew-plan-problem" role="alert">{failure}</p>}
		</section>
	);
}

/** The draft of the proposed plan: the person's edits while the plan they were made to is the one shown. */
function useDraft(repository: string, planId: string | undefined, rows: readonly CrewRow[]) {
	const store = useStore();
	// Another plan with the same tasks starts afresh, so its tick is off.
	const base = JSON.stringify([planId, rows]);
	const [, redraw] = useState(0);
	const kept = store.crewPlanDraft(repository);
	const draft: PlanDraft = kept?.base === base ? kept.draft : { rows: structuredClone([...rows]), comment: "" };
	const write = (next: PlanDraft) => {
		store.keepCrewPlanDraft(repository, { base, draft: next });
		redraw(count => count + 1);
	};
	return { draft, write };
}

function ShownPlan({ view }: { view: CrewPlanView }) {
	const store = useStore();
	const state = useAppState();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const { repository } = view;
	const { lists, read } = useModelLists(repository);
	const { draft, write } = useDraft(repository, view.proposed?.id, view.proposed?.rows ?? []);
	// A draft of a request to add changed: the card is drawn again, with the models of the agent it names.
	const [, redraw] = useState(0);
	const { agents } = state.preferences;
	// Each agent in the plan needs its tool's models.
	const planned = { agents, lists, locations: null, signIns: null, kinds: {} };
	const tools = modelTools([...draft.rows, ...addRows(view.adds ?? [], store.crewAddDraft)], planned);
	const arenaTools = useArenaTools(repository);
	useEffect(() => {
		for (const tool of tools.split(" ")) if (tool !== "") read(tool);
	}, [tools, read]);
	const press = async (run: () => ReturnType<typeof store.pauseCrew>) => {
		setBusy(true);
		setFailure(null);
		const answer = await run();
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
	};
	const seen = { planId: view.proposed?.id ?? "", revision: view.proposed?.revision ?? 0 };
	const unsupported = state.arenas[repository]?.state === "unsupported";
	return (
		<CrewPlanBoard
			view={view} dispatches={state.dispatches[repository]} draft={draft} busy={busy} failure={failure}
			arenas={{ tools: arenaTools === null ? null : offeredArenaTools(arenaTools), unsupported }}
			here={raceHereOf(state.dispatches[repository], arenaTools, unsupported)}
			agents={agents} locations={state.agentLocations} signIns={state.agentSignIns} kinds={state.preferences.agentSignInKinds} lists={lists}
			onDraft={write}
			onApprove={rows => void press(() => store.decideCrewPlan({ repository, ...seen, decision: "approve", rows, ...(draft.merge === true ? { merge: true } : {}) }))}
			onSendBack={comment => void press(() => store.decideCrewPlan({ repository, ...seen, decision: "send-back", comment }))}
			onClear={() => void press(() => store.decideCrewPlan({ repository, planId: view.approved!.id, decision: "clear" }))}
			onRemoveAdded={worker => void press(() => store.changeCrewWorkers({ repository, change: { kind: "remove", worker } }))}
			onAsk={(ask, approve) => void press(() => store.decideCrewTask({ repository, id: ask.id, approve }))}
			onAnswerAdd={(id, answer) => void press(() => store.changeCrewWorkers({ repository, change: { kind: "answer-add", id, answer } }))}
			addDrafts={{
				read: store.crewAddDraft,
				keep: (key, kept) => {
					store.keepCrewAddDraft(key, kept);
					redraw(count => count + 1);
				},
			}}
			onPause={paused => void press(() => store.pauseCrew({ repository, paused }))}
			onMerge={on => void press(() => store.changeCrewMerge({ repository, planId: view.approved!.id, change: { kind: "plan", on } }))}
			collapsed={planCollapsed(state.layout.collapsedPlans, repository, view.approved?.id ?? "")}
			onCollapse={collapsed => store.setPlanCollapsed(repository, view.approved!.id, collapsed)}
		/>
	);
}

/** A repository's plan on its Orchestration board, once there is one. */
export function CrewPlanCard({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	useEffect(() => {
		void store.readCrewPlan(repository);
	}, [store, repository]);
	const view = state.crewPlans[repository];
	return hasPlanToShow(view, state.dispatches[repository]) ? <ShownPlan key={repository} view={view} /> : null;
}

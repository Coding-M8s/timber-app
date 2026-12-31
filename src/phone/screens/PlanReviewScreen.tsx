import { type RefObject, useEffect, useRef, useState } from "react";
import { PLAN_TEXT, type PlanDraft, type RowChange, briefLine, changedIssue, describeRowWho, rowCommands } from "../../mainview/crew-plan-format";
import { type PlanAgents, askedModel, problemOf, raceHereOf, rowControls, sentRow } from "../../mainview/crew-plan-rows";
import { TRACKER_NAMES } from "../../mainview/issue-format";
import { addedNote } from "../../shared/crew-added";
import { MergeTick } from "../../mainview/components/MergeControls";
import { PlanAgentFields } from "../../mainview/components/PlanAgentFields";
import { useModelReads } from "../../mainview/use-model-reads";
import { ANSWER_NEW_MILLISECONDS } from "../../shared/answer-question";
import { CREW_BODY_LIMIT, CREW_COMMENT_LIMIT, CREW_TITLE_LIMIT, type CrewPlanDecision, type CrewPlanView, type CrewRow, type ProposedPlan, type RowIssue } from "../../shared/crew-plan";
import type { DispatchState } from "../../shared/dispatch";
import { ISSUE_TRACKERS } from "../../shared/issue-trackers";
import type { IssueTracker, Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { fitsOneMessage } from "../../shared/phone/protocol";
import type { PullRequestList } from "../../shared/pull-requests";
import type { PhoneOrchestration } from "../orchestration-reads";
import { sendPlanDecision } from "../plan-send";
import { useDispatchAgents } from "../use-agents";
import { useConnectedEngine } from "../use-dispatch";
import { useOrchestration } from "../use-orchestration";
import { usePermissions } from "../use-permissions";
import { BriefEnd, PLAN_CARD_TEXT } from "./PlanCard";
import { FormScroller, ScreenHeader, type Status } from "./parts";

export const PLAN_REVIEW_TEXT = {
	title: "Review plan",
	changed: "The plan changed. This is the new one.",
	gone: "This plan was decided, or is gone.",
	issuesOff: "This plan creates issues. Allow that in Settings, Phone, at the desktop, or pick another issue choice.",
	tooLarge: "This plan is too large to send from this device. Approve it at the desktop.",
	reading: "Reading from the desktop.",
	raced: "A race's agents are changed at the desktop.",
} as const;

type Edit = (change: RowChange) => void;

function IssueFields({ issue, of, off, edit }: { issue: RowIssue; of: string; off: boolean; edit: Edit }) {
	if (issue.kind === "none") return <input className="field-input plan-field" name="plan-branch" aria-label={`Branch for ${of}`} value={issue.branch} disabled={off} autoCapitalize="off" autoCorrect="off" onChange={event => edit({ issue: { ...issue, branch: event.target.value } })} />;
	const tracker = (
		<select className="field-input plan-field" name="plan-tracker" aria-label={`Tracker for ${of}`} value={issue.tracker ?? ""} disabled={off} onChange={event => edit({ issue: { ...issue, tracker: event.target.value as IssueTracker } })}>
			{issue.tracker === null && <option value="">{PLAN_TEXT.pickTracker}</option>}
			{ISSUE_TRACKERS.map(one => <option key={one} value={one}>{TRACKER_NAMES[one]}</option>)}
		</select>
	);
	if (issue.kind === "use") return <>{tracker}<input className="field-input plan-field" name="plan-issue-key" aria-label={`Issue for ${of}`} placeholder="Number or key" value={issue.key} disabled={off} autoCapitalize="off" autoCorrect="off" onChange={event => edit({ issue: { ...issue, key: event.target.value.trim() } })} /></>;
	return (
		<>
			{tracker}
			<input className="field-input plan-field" name="plan-issue-title" aria-label={`Issue title for ${of}`} maxLength={CREW_TITLE_LIMIT} value={issue.title} disabled={off} onChange={event => edit({ issue: { ...issue, title: event.target.value } })} />
			<textarea className="field-input plan-field" rows={3} maxLength={CREW_BODY_LIMIT} name="plan-issue-body" aria-label={`Issue body for ${of}`} placeholder="Issue body" value={issue.body} disabled={off} onChange={event => edit({ issue: { ...issue, body: event.target.value } })} />
		</>
	);
}

interface RowProps {
	repository: string;
	row: CrewRow;
	at: number;
	count: number;
	off: boolean;
	from: PlanAgents;
	/** Whether the agents are read: until then no row is faulted for one. */
	read: boolean;
	edit: Edit;
	move: (by: -1 | 1) => void;
	remove: () => void;
}

/** One task of the proposed plan, every part of it editable. */
export function ProposedRow({ repository, row, at, count, off, from, read, edit, move, remove }: RowProps) {
	const of = `task ${at + 1}`;
	const problem = read ? problemOf(row, from) : null;
	const choices = [["use", PLAN_TEXT.use], ["new", PLAN_TEXT.create], ["none", PLAN_TEXT.none]] as const;
	return (
		<li className="plan-edit" data-plan-row={row.id}>
			<div className="plan-actions">
				<span className="plan-number">{at + 1}</span>
				<button type="button" className="button-small" aria-label={`${PLAN_TEXT.up}: ${of}`} disabled={off || at === 0} onClick={() => move(-1)}>{PLAN_TEXT.up}</button>
				<button type="button" className="button-small" aria-label={`${PLAN_TEXT.down}: ${of}`} disabled={off || at === count - 1} onClick={() => move(1)}>{PLAN_TEXT.down}</button>
				<button type="button" className="button-small" aria-label={`${PLAN_TEXT.remove} ${of}`} disabled={off || count === 1} onClick={remove}>{PLAN_TEXT.remove}</button>
			</div>
			<input className="field-input plan-field" name="plan-title" aria-label={`Title of ${of}`} maxLength={CREW_TITLE_LIMIT} value={row.title} disabled={off} onChange={event => edit({ title: event.target.value })} />
			<textarea className="field-input plan-field" rows={4} name="plan-brief" aria-label={`Brief for ${of}`} value={row.brief} disabled={off} onChange={event => edit({ brief: event.target.value })} />
			<select className="field-input plan-field" name="plan-issue-choice" aria-label={`Issue choice for ${of}`} value={row.issue.kind} disabled={off} onChange={event => edit({ issue: changedIssue(row.issue, event.target.value as RowIssue["kind"], row.title) })}>
				{choices.map(([kind, words]) => <option key={kind} value={kind}>{words}</option>)}
			</select>
			<IssueFields issue={row.issue} of={of} off={off} edit={edit} />
			{row.racers === undefined
				? <PlanAgentFields row={row} of={of} from={from} className="dispatch-model" noteClass="sheet-note" disabled={off} edit={edit} />
				: (
					<>
						<p className="sheet-note" data-plan-race="true">{describeRowWho(row)}</p>
						<p className="sheet-note">{PLAN_REVIEW_TEXT.raced}</p>
					</>
				)}
			{rowCommands(repository, row.issue, row.racers === undefined ? null : { racers: row.racers, agents: from.agents }).map(command => <pre key={command} className="commands" data-commands="plan">{command}</pre>)}
			{row.issue.kind === "new" && <p className="sheet-note">{PLAN_TEXT.unmade}</p>}
			<p className="sheet-note">{PLAN_TEXT.briefLine} {briefLine(row.issue)}</p>
			{problem !== null && <p className="field-error" role="alert">{problem}</p>}
			{row.unsure !== undefined && <button type="button" className="button-small" aria-label={`${PLAN_TEXT.createAgain}: ${of}`} disabled={off} onClick={() => edit({ unsure: undefined })}>{PLAN_TEXT.createAgain}</button>}
		</li>
	);
}

/** Keep a draft of the plan now on screen, and say whether it took the place of the one seen before. */
export function takePlan(board: Pick<PhoneOrchestration, "planDraft" | "keepPlanDraft">, rows: readonly CrewRow[], base: string, seen: string | null): boolean {
	if (board.planDraft()?.base !== base) board.keepPlanDraft({ base, draft: { rows: structuredClone([...rows]), comment: "" } });
	return seen !== null && seen !== base;
}

/** The person's edits to the proposed plan, kept on the board, and left behind when the plan changes. */
function useDraft(board: PhoneOrchestration, proposed: ProposedPlan | null, ownDecision: RefObject<boolean>) {
	const base = proposed === null ? null : JSON.stringify([proposed.id, proposed.rows]);
	const [, redraw] = useState(0);
	const [changed, setChanged] = useState(false);
	/** The plan last shown, also before the screen was left. */
	const seen = useRef(board.planDraft()?.base ?? null);
	/** Since when this plan is on screen: a press sooner than a person can read it does nothing. */
	const since = useRef(performance.now());
	const kept = board.planDraft();
	const draft: PlanDraft = base !== null && kept?.base === base ? kept.draft : { rows: structuredClone(proposed?.rows ?? []), comment: "" };
	useEffect(() => {
		if (base === null) return;
		if (takePlan(board, proposed!.rows, base, seen.current)) {
			// Another plan is under the finger, so the next press waits again.
			since.current = performance.now();
			// The phone's own approval changes the plan as it makes issues, which is no news to the person.
			if (!ownDecision.current) setChanged(true);
		}
		seen.current = base;
	}, [base]);
	const write = (next: PlanDraft) => {
		if (base === null) return;
		board.keepPlanDraft({ base, draft: next });
		redraw(count => count + 1);
	};
	const readable = () => performance.now() - since.current >= ANSWER_NEW_MILLISECONDS;
	return { draft, write, changed, readable };
}

/** What the rows are checked against: the desktop's saved agents, and Timber's models for those in the plan. */
function usePlanAgents(engine: PhoneEngine, repository: string, rows: readonly CrewRow[], dispatches: DispatchState | null | undefined): { from: PlanAgents; read: boolean } {
	const agents = useDispatchAgents(engine, 0);
	const { lists, read } = useModelReads(repository, engine.listArenaModels);
	const from: PlanAgents = {
		agents: agents.saved.map(({ name, command, agent }) => ({ name, command, ...(agent === undefined ? {} : { agent }) })),
		locations: agents.read ? agents.saved.map(({ name, command, lookup }) => ({ name, command, lookup })) : null,
		// A phone is told of no sign-in: the desktop refuses an approval those bar, and says why.
		signIns: null, kinds: {}, lists,
		// Workers at once is said on a race before the press (issue 1325). A phone reads no arena tools: the desktop refuses those.
		here: raceHereOf(dispatches, null, false),
	};
	// Each agent in the plan needs its tool's models.
	const tools = [...new Set(rows.flatMap(row => askedModel(row, from)?.pick?.tool ?? []))].join(" ");
	useEffect(() => read(tools), [read, tools]);
	return { from, read: agents.read };
}

/** Why the phone does not send this approval, or null. A task's own problem is said on the task. */
export function whyNotApprove({ read, creates, allowsIssues, approval }: { read: boolean; creates: boolean; allowsIssues: boolean | undefined; approval: CrewPlanDecision | null }): string | null {
	if (!read || (creates && allowsIssues === undefined)) return PLAN_REVIEW_TEXT.reading;
	if (creates && !allowsIssues) return PLAN_REVIEW_TEXT.issuesOff;
	return approval !== null && !fitsOneMessage(approval) ? PLAN_REVIEW_TEXT.tooLarge : null;
}

/** What a decision on the plan on screen names, the approval as it would be sent, and why it is not. Null with no plan. */
function decisionsOn(repository: string, proposed: ProposedPlan | null, { rows, merge }: PlanDraft, from: PlanAgents, read: boolean, allowsIssues: boolean | undefined) {
	if (proposed === null) return null;
	const seen = { repository, planId: proposed.id, revision: proposed.revision };
	const approval = { ...seen, decision: "approve" as const, rows: read ? rows.map(row => sentRow(row, from)) : rows, ...(merge === true ? { merge: true as const } : {}) };
	const why = whyNotApprove({ read, approval, creates: rows.some(row => row.issue.kind === "new"), allowsIssues });
	return { seen, approval, why, blocked: why !== null || rows.some(row => problemOf(row, from) !== null) };
}

/** Send back and Approve. */
function Decide({ on, comment, off, working, decide }: { on: NonNullable<ReturnType<typeof decisionsOn>>; comment: string; off: boolean; working: boolean; decide: (decision: CrewPlanDecision) => Promise<unknown> }) {
	return (
		<div className="form-foot">
			<button type="button" className="button-second" data-action="send-back" disabled={off} onClick={() => void decide({ ...on.seen, decision: "send-back", comment })}>{PLAN_TEXT.sendBack}</button>
			<button type="button" className="button-main" data-action="approve" disabled={off || on.blocked} onClick={() => void decide(on.approval)}>{working ? PLAN_CARD_TEXT.deciding : PLAN_TEXT.approve}</button>
		</div>
	);
}

/** Why the approval is not sent, and why the last decision did not go through. */
function Problems({ why, failure }: { why: string | null; failure: string | null }) {
	return (
		<>
			{why !== null && <p className="sheet-note" role="status" data-plan-why="true">{why}</p>}
			{failure !== null && <p className="field-error" role="alert" data-problem="plan">{failure}</p>}
		</>
	);
}

/** What stands where the plan was, while there is none to show. */
function NoPlan({ read, busy }: { read: boolean; busy: boolean }) {
	if (busy) return null;
	return <p className="sheet-note" role="status">{read ? PLAN_REVIEW_TEXT.gone : "Reading the plan."}</p>;
}

/** A decision on its way, and what went wrong with the last one. A decision that was taken goes back to the board. */
function useDecide(engine: PhoneEngine, board: PhoneOrchestration, readable: () => boolean, onBack: () => void) {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const decide = async (decision: CrewPlanDecision) => {
		if (!readable()) return;
		setBusy(true);
		setFailure(null);
		const sent = await sendPlanDecision(engine, decision);
		await board.rereadPlan();
		setBusy(false);
		if (sent.outcome !== "done") return setFailure(sent.message);
		board.keepPlanDraft(undefined);
		onBack();
	};
	return { busy, failure, decide };
}

/** Decided on another device, or cleared at the desktop, while this screen was open: it closes and the board says so. */
function useLeaveWhenDecided(board: PhoneOrchestration, proposed: boolean, working: boolean, onBack: () => void): void {
	const shown = useRef(false);
	shown.current ||= proposed;
	useEffect(() => {
		if (proposed || working || !shown.current) return;
		board.keepPlanDraft(undefined);
		board.tell(PLAN_REVIEW_TEXT.gone);
		onBack();
	}, [proposed, working]);
}

interface PlanFormProps {
	repository: string;
	proposed: NonNullable<CrewPlanView["proposed"]>;
	/** The approved plan, whose added workers (issue 1341) approving keeps. */
	approved: CrewPlanView["approved"];
	/** Why the app cannot merge here (issue 1554), or nothing. */
	unavailable: string | undefined;
	draft: PlanDraft;
	write: (next: PlanDraft) => void;
	from: PlanAgents;
	read: boolean;
	off: boolean;
}

/** The goal, each task, and the comment that goes with Send back. */
function PlanForm({ repository, proposed, approved, unavailable, draft, write, from, read, off }: PlanFormProps) {
	const { rows, comment } = draft;
	const change = (next: CrewRow[]) => write({ ...draft, rows: next });
	const added = addedNote({ proposed: { ...proposed, rows }, approved }, draft.merge === true);
	return (
		<>
			{proposed.goal !== "" && <p className="sheet-note">{proposed.goal}</p>}
			<p className="sheet-note">{proposed.heard ? PLAN_TEXT.nothingYet : PLAN_TEXT.unheard}</p>
			{proposed.review !== undefined && <p className="sheet-note">{proposed.review}</p>}
			{added !== null && <p className="sheet-note">{added}</p>}
			<ol className="plan-rows">
				{rows.map((row, at) => <ProposedRow key={row.id} repository={repository} row={row} at={at} count={rows.length} off={off} from={from} read={read} {...rowControls(rows, at, change)} />)}
			</ol>
			<BriefEnd />
			<MergeTick checked={draft.merge === true} disabled={off} unavailable={unavailable} noteClass="sheet-note" onChange={merge => write({ ...draft, merge })} />
			<textarea className="field-input plan-field" rows={2} maxLength={CREW_COMMENT_LIMIT} name="plan-comment" aria-label={PLAN_TEXT.comment} placeholder={PLAN_TEXT.comment} value={comment} disabled={off} onChange={event => write({ ...draft, comment: event.target.value })} />
		</>
	);
}

export interface PlanReviewScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	board: PhoneOrchestration;
	pullRequests: PullRequestList | undefined;
	status: Status;
	onBack: () => void;
}

/** What the screen shows and does: the plan read and heard, the person's edits, and the decision. */
function usePlanReview({ engine, repository, board, pullRequests, status, onBack }: PlanReviewScreenProps) {
	const connected = status !== "not-connected";
	const reading = useConnectedEngine(engine, connected);
	const { plan, dispatches } = useOrchestration(board, connected ? reading : null, repository, pullRequests);
	const proposed = plan?.proposed ?? null;
	const deciding = useRef(false);
	const { draft, write, changed, readable } = useDraft(board, proposed, deciding);
	const { busy, failure, decide } = useDecide(engine, board, readable, onBack);
	const working = busy || plan?.deciding === true;
	// Another device's decision changes the plan too, and that is news here.
	deciding.current = busy;
	const { from, read } = usePlanAgents(reading, repository.path, draft.rows, dispatches);
	const permissions = usePermissions(connected ? engine : null, connected);
	const off = !connected || working;
	useLeaveWhenDecided(board, proposed !== null, working, onBack);

	const on = decisionsOn(repository.path, proposed, draft, from, read, permissions?.issues);
	return { plan, proposed, draft, write, changed, busy, failure, decide, working, from, read, off, on };
}

/**
 * The proposed plan on a phone (issue 1243): each task edited, moved, or removed, then approved or sent back. A
 * decision names the plan and revision on screen, and the desktop refuses it when the plan is another by then. A
 * plan that changes while this is open replaces the one shown, and says so.
 */
export function PlanReviewScreen(props: PlanReviewScreenProps) {
	const { repository, status, onBack } = props;
	const { plan, proposed, draft, write, changed, busy, failure, decide, working, from, read, off, on } = usePlanReview(props);

	return (
		<main className="screen" data-screen="plan-review">
			<ScreenHeader title={PLAN_REVIEW_TEXT.title} detail={repository.name} status={status} disabled={busy} onBack={onBack} />
			<FormScroller>
				{changed && <p className="field-error" role="alert" data-plan-changed="true">{PLAN_REVIEW_TEXT.changed}</p>}
				{proposed === null
					? <NoPlan read={plan !== undefined} busy={busy} />
					: <PlanForm repository={repository.path} proposed={proposed} approved={plan!.approved} unavailable={plan!.merge?.unavailable} draft={draft} write={write} from={from} read={read} off={off} />}
				<Problems why={on?.why ?? null} failure={failure} />
			</FormScroller>
			{on !== null && <Decide on={on} comment={draft.comment} off={off} working={working} decide={decide} />}
		</main>
	);
}

import { useRef, useState } from "react";
import { PLAN_TEXT, briefLine, describeRowState, describeRowWho, rowCommands, workerCommands, planWaitsFor } from "../../mainview/crew-plan-format";
import { TRACKER_NAMES } from "../../mainview/issue-format";
import { PlanFold } from "../../mainview/components/PlanFold";
import { MergeTick } from "../../mainview/components/MergeControls";
import { useStillPress } from "../../mainview/components/card-addons/still";
import { type CollapsedPlans, planCollapsed } from "../../shared/collapsed-plans";
import { addedNote } from "../../shared/crew-added";
import { type CrewAsk, type CrewPlanView, type CrewRow, REPORT_BRIEF, type RowIssue } from "../../shared/crew-plan";
import type { DispatchState } from "../../shared/dispatch";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { Sent } from "../dispatch-send";
import { PLAN_CARD_KEY } from "../orchestration";
import type { PhoneOrchestration } from "../orchestration-reads";
import { pressPlan, sendPlanMerge, sendPlanPause, sendPlanTask } from "../plan-send";

export const PLAN_CARD_TEXT = { heading: "Plan", review: "Review", deciding: "Approving\u2026", raced: "Runs as a Timber arena.",
	adds: (count: number) => count === 1 ? "1 request to add waits at the desktop." : `${count} requests to add wait at the desktop.`,
} as const;

/** A row's issue choice in words. */
export function describeIssueChoice(issue: RowIssue): string {
	if (issue.kind === "none") return `${PLAN_TEXT.none}: ${issue.branch}`;
	const tracker = issue.tracker === null ? PLAN_TEXT.pickTracker : TRACKER_NAMES[issue.tracker];
	return issue.kind === "use" ? `${PLAN_TEXT.use}: ${tracker} ${issue.key}` : `${PLAN_TEXT.create}: ${tracker}, ${issue.title}`;
}

const Commands = ({ commands }: { commands: readonly string[] }) => commands.map(command => <pre key={command} className="worker-command" data-commands="plan">{command}</pre>);

/** How to ask and report, which the app adds under each brief (issue 1242): shown wherever a task can be let go. */
export const BriefEnd = () => <details className="plan-note"><summary>{PLAN_TEXT.briefEnd}</summary><p className="plan-brief">{REPORT_BRIEF}</p></details>;

/** One task as the card shows it: its place in the order, its title, agent and model, issue choice, brief, and commands. */
function Row({ repository, row, at, state }: { repository: string; row: CrewRow; at: number; state?: string | undefined }) {
	return (
		<li className="plan-row" data-plan-row={row.id}>
			<p className="plan-title">{at + 1}. {row.title}</p>
			<p className="plan-note">{describeRowWho(row)}</p>
			<p className="plan-note">{describeIssueChoice(row.issue)}</p>
			{state !== undefined && <p className="plan-note">{state}</p>}
			<details className="plan-note">
				<summary>Brief</summary>
				<p>{briefLine(row.issue)}</p>
				<p className="plan-brief">{row.brief}</p>
			</details>
			{/* A race's (issue 1244) command names its agents' tools, which the review reads. */}
			{row.added !== undefined ? <p className="plan-note">{PLAN_TEXT.added}</p> : row.racers === undefined ? <Commands commands={rowCommands(repository, row.issue)} /> : <p className="plan-note">{PLAN_CARD_TEXT.raced}</p>}
		</li>
	);
}

interface AsksProps {
	repository: string;
	asks: readonly CrewAsk[];
	off: boolean;
	onAsk: (ask: CrewAsk, approve: boolean) => void;
}

/** A task outside the approved plan, which the orchestrator waits on. */
function Asked({ repository, ask, off, onAsk }: { ask: CrewAsk } & Omit<AsksProps, "asks">) {
	const element = useRef<HTMLDivElement>(null);
	// A press on buttons that just slid under the finger sends nothing.
	const press = useStillPress(element, answer => onAsk(ask, answer === "start"));
	return (
		<li className="plan-row">
			<p className="plan-title">{ask.worker}</p>
			<p className="plan-note">{describeRowWho(ask)}</p>
			<p className="plan-note">{ask.reason}</p>
			<p className="plan-brief">{ask.brief}</p>
			<Commands commands={workerCommands(repository, ask.worker)} />
			<div className="plan-actions" ref={element}>
				<button type="button" className="button-small" aria-label={`${PLAN_TEXT.start}: ${ask.worker}`} disabled={off} onClick={() => press("start")}>{PLAN_TEXT.start}</button>
				<button type="button" className="button-small" aria-label={`${PLAN_TEXT.refuse}: ${ask.worker}`} disabled={off} onClick={() => press("refuse")}>{PLAN_TEXT.refuse}</button>
			</div>
		</li>
	);
}

export interface PlanCardViewProps {
	view: CrewPlanView;
	dispatches: DispatchState | undefined;
	/** Not connected, or a press is on its way. */
	off: boolean;
	onPause: (paused: boolean) => void;
	onAsk: (ask: CrewAsk, approve: boolean) => void;
	/** Turn "Merge when ready" (issue 1554) on or off for the approved plan. */
	onMerge: (planId: string, on: boolean) => void;
	onReview: () => void;
	/** Ask to clear the approved plan of this id (issue 1560). */
	onClear: (planId: string) => void;
	/** The approved plan shows as its one-line heading (issue 1513). */
	collapsed: boolean;
	onCollapse: (collapsed: boolean) => void;
}

/** The tasks outside the approved plan that wait for the person. */
function AsksPart({ repository, asks, off, onAsk }: AsksProps) {
	if (asks.length === 0) return null;
	return (
		<div role="group" aria-label={PLAN_TEXT.asks}>
			<h3 className="plan-heading">{PLAN_TEXT.asks}</h3>
			<ul className="plan-rows">{asks.map(ask => <Asked key={ask.id} repository={repository} ask={ask} off={off} onAsk={onAsk} />)}</ul>
			<BriefEnd />
		</div>
	);
}

/** What the proposed plan waits for, in words. */
function waitsFor({ deciding }: CrewPlanView, proposed: NonNullable<CrewPlanView["proposed"]>): string {
	return deciding ? PLAN_CARD_TEXT.deciding : planWaitsFor(proposed);
}

function ProposedPart({ view }: { view: CrewPlanView }) {
	const { repository, proposed } = view;
	if (proposed === null) return null;
	const added = addedNote(view);
	return (
		<div role="group" aria-label={PLAN_TEXT.proposed}>
			<h3 className="plan-heading">{PLAN_TEXT.proposed}</h3>
			{proposed.goal !== "" && <p className="plan-brief">{proposed.goal}</p>}
			<p className="plan-note" role={view.deciding ? "status" : undefined}>{waitsFor(view, proposed)}</p>
			{proposed.review !== undefined && <p className="plan-note">{proposed.review}</p>}
			{added !== null && <p className="plan-note">{added}</p>}
			<ol className="plan-rows">{proposed.rows.map((row, at) => <Row key={row.id} repository={repository} row={row} at={at} />)}</ol>
		</div>
	);
}

type ApprovedProps = Pick<PlanCardViewProps, "view" | "dispatches" | "off" | "onClear" | "onMerge" | "collapsed" | "onCollapse">;

function ApprovedPart({ view: { repository, approved, merge }, dispatches, off, onClear, onMerge, collapsed, onCollapse }: ApprovedProps) {
	if (approved === null) return null;
	const body = `plan-approved-${approved.id}`;
	return (
		<div role="group" aria-label={PLAN_TEXT.approved}>
			<div className="plan-actions plan-approved-head">
				<h3 className="plan-heading"><PlanFold tasks={approved.rows.length} open={!collapsed} body={body} className="plan-fold" onCollapse={onCollapse} /></h3>
				<button type="button" className="button-small" data-plan-clear="true" disabled={off} onClick={() => onClear(approved.id)}>{PLAN_TEXT.clear}</button>
			</div>
			{!collapsed && (
				<div id={body}>
					{approved.goal !== "" && <p className="plan-brief">{approved.goal}</p>}
					<MergeTick checked={merge?.on === true} disabled={off} unavailable={merge?.unavailable} noteClass="plan-note" onChange={on => onMerge(approved.id, on)} />
					<ol className="plan-rows">{approved.rows.map((row, at) => <Row key={row.id} repository={repository} row={row} at={at} state={describeRowState(row, dispatches)} />)}</ol>
				</div>
			)}
		</div>
	);
}

/** The orchestrator's plan on the board (issue 1243), in the desktop card's words. Holds no state. */
export function PlanCardView({ view, dispatches, off, onPause, onAsk, onMerge, onReview, onClear, collapsed, onCollapse }: PlanCardViewProps) {
	const { repository, proposed, asks, paused } = view;
	const adds = view.adds?.length ?? 0;
	const waits = proposed !== null || asks.length > 0 || adds > 0;
	return (
		<section className="worker-group" data-worker-group="plan" aria-labelledby="workers-plan">
			<h2 id="workers-plan" className="worker-group-name">{PLAN_CARD_TEXT.heading}</h2>
			<ul className="worker-cards">
				<li className={waits ? "worker-card plan-card highlighted" : "worker-card plan-card"} data-card={PLAN_CARD_KEY}>
					<div className="plan-head">
						<button type="button" className="button-small" data-plan-pause="true" disabled={off} onClick={() => onPause(!paused)}>{paused ? PLAN_TEXT.resume : PLAN_TEXT.pause}</button>
						{proposed !== null && <button type="button" className="button-small" data-plan-review="true" onClick={onReview}>{PLAN_CARD_TEXT.review}</button>}
					</div>
					<div className="plan-body">
						{paused && <p className="plan-note" role="status">{PLAN_TEXT.paused}</p>}
						{adds > 0 && <p className="plan-note">{PLAN_CARD_TEXT.adds(adds)}</p>}
						<AsksPart repository={repository} asks={asks} off={off} onAsk={onAsk} />
						<ProposedPart view={view} />
						<ApprovedPart view={view} dispatches={dispatches} off={off} onClear={onClear} onMerge={onMerge} collapsed={collapsed} onCollapse={onCollapse} />
					</div>
				</li>
			</ul>
		</section>
	);
}

export interface PlanCardProps {
	engine: PhoneEngine | null;
	board: PhoneOrchestration;
	view: CrewPlanView;
	dispatches: DispatchState | undefined;
	onReview: () => void;
	onClear: (planId: string) => void;
	planFolds: PlanFolds;
}

/** The approved plans collapsed on this phone (issue 1513), and the press that collapses or opens one. */
export interface PlanFolds {
	plans: CollapsedPlans;
	keep: (repository: string, planId: string, collapsed: boolean) => void;
}

/** The plan's card with its presses: each sent once, what went wrong said over the cards, and the plan read again. */
export function PlanCard({ engine, board, view, dispatches, onReview, onClear, planFolds }: PlanCardProps) {
	const [busy, setBusy] = useState(false);
	const press = async (run: (engine: PhoneEngine) => Promise<Sent>) => {
		if (engine === null || busy) return;
		setBusy(true);
		await pressPlan(board, () => run(engine));
		setBusy(false);
	};
	const { repository } = view;
	return (
		<PlanCardView
			view={view} dispatches={dispatches} off={engine === null || busy} onReview={onReview} onClear={onClear}
			onPause={paused => void press(live => sendPlanPause(live, { repository, paused }))}
			onAsk={(ask, approve) => void press(live => sendPlanTask(live, { repository, id: ask.id, approve }))}
			onMerge={(planId, on) => void press(live => sendPlanMerge(live, { repository, planId, change: { kind: "plan", on } }))}
			collapsed={planCollapsed(planFolds.plans, repository, view.approved?.id ?? "")}
			onCollapse={collapsed => planFolds.keep(repository, view.approved!.id, collapsed)}
		/>
	);
}

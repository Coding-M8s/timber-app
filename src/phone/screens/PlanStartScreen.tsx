import { useState } from "react";
import { boardTrackerChoices, boardTrackerOption, describeTruncated } from "../../mainview/issue-board-format";
import { issueKeyLabel } from "../../mainview/issue-format";
import { ORCHESTRATOR_TEXT, PLAN_BOX_TEXT } from "../../mainview/orchestrator-format";
import { type IssueRef, sameIssue } from "../../shared/dispatch";
import type { IssueTracker, Repository } from "../../shared/model";
import { GOAL_LIMIT, type OrchestratorPlan, isBriefed, planText, readPlan } from "../../shared/orchestrator";
import type { OrchestratorOffer } from "../../shared/orchestrator-start";
import { PHONE_COLS, PHONE_ROWS } from "../../shared/phone/action-params";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { type Sent, sent } from "../dispatch-send";
import { type PhoneOrchestrator, phoneOrchestrator } from "../orchestration";
import type { PhoneOrchestration } from "../orchestration-reads";
import { useConnectedEngine, useOpenIssues } from "../use-dispatch";
import { useOrchestration } from "../use-orchestration";
import { Quiet } from "./IssuesScreen";
import { FormScroller, ScreenHeader, type Status } from "./parts";

export const PLAN_START_TEXT = {
	title: "Plan work",
	runs: "Runs on the desktop",
	open: "Open the orchestrator",
} as const;

/** Where a plan goes: the running session, or a new one with its agent and command, or nowhere yet. */
export function planTarget({ running, asleep }: PhoneOrchestrator, offer: OrchestratorOffer | null | undefined): { session: string } | { agent: string; command: string } | null {
	if (running !== null) return running.session.prompt?.state === "pending" ? null : { session: running.session.id };
	if (asleep || offer?.start == null) return null;
	return { agent: offer.start.agent, command: offer.start.command };
}

/** Why nothing can be sent now, or null. */
function whyNowhere({ running, asleep }: PhoneOrchestrator, offer: OrchestratorOffer | null | undefined): string | null {
	if (running !== null) return running.session.prompt?.state === "pending" ? ORCHESTRATOR_TEXT.starting : null;
	if (asleep) return ORCHESTRATOR_TEXT.startFirst;
	if (offer === undefined) return "Reading what would start.";
	return offer === null ? "What would start could not be read." : offer.why;
}

/** How a send ended: done, pasted for the person to send, or why not. */
type Ended = Sent | { outcome: "typed"; session: string };

async function send(engine: PhoneEngine, repository: string, target: NonNullable<ReturnType<typeof planTarget>>, plan: OrchestratorPlan): Promise<Ended> {
	if ("session" in target) {
		let waits = false;
		const answer = await sent(engine.planWithOrchestrator({ repository, session: target.session, ...plan }).then(result => {
			waits = result.outcome === "pasted" && result.waitsForEnter === true;
			return result;
		}));
		return waits ? { outcome: "typed", session: target.session } : answer;
	}
	return sent(engine.openTerminal({ repository, worktree: repository, cols: PHONE_COLS, rows: PHONE_ROWS, orchestrator: { plan, shown: target } }));
}

export function IssueTicks({ open, issues, off, tick }: { open: ReturnType<typeof useOpenIssues>; issues: readonly IssueRef[]; off: boolean; tick: (issue: IssueRef, ticked: boolean) => void }) {
	const { body, found, tracker } = open;
	if (body.kind === "loading") return <p className="sheet-note" role="status">Reading the open issues.</p>;
	if (body.kind === "quiet") {
		return (
			<>
				<Quiet body={body} />
				<button type="button" className="button-second" data-action="refresh" onClick={open.refresh}>Refresh</button>
			</>
		);
	}
	if (tracker === null) return null;
	return (
		<>
			<ul className="dispatch-issues" aria-label="Open issues">
				{(found?.issues ?? []).map(issue => {
					const ref = { tracker, key: issue.key };
					return (
						<li key={issue.key} className="dispatch-issue" data-plan-issue={issue.key}>
							<label className="dispatch-tick">
								<input type="checkbox" checked={issues.some(other => sameIssue(other, ref))} disabled={off} onChange={event => tick(ref, event.target.checked)} />
								<span className="dispatch-text"><span><span className="dispatch-key">{issueKeyLabel(tracker, issue.key)}</span> {issue.title}</span></span>
							</label>
						</li>
					);
				})}
			</ul>
			{found?.truncated === true && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
		</>
	);
}

/** A send on its way, what refused the last one, and the session a pasted message waits in. */
function useSend(engine: PhoneEngine, repository: string, board: PhoneOrchestration, onDone: () => void) {
	const [running, setRunning] = useState(false);
	const [refused, setRefused] = useState<string | null>(null);
	const [typed, setTyped] = useState<string | null>(null);
	const submit = async (target: NonNullable<ReturnType<typeof planTarget>>, plan: OrchestratorPlan) => {
		setRunning(true);
		setRefused(null);
		board.tell(null);
		const ended = await send(engine, repository, target, plan);
		setRunning(false);
		if (ended.outcome === "typed") return setTyped(ended.session);
		if (ended.outcome === "refused") {
			// What would start may be why.
			void board.rereadOffer();
			return setRefused(ended.message);
		}
		if (ended.outcome === "unknown") board.tell(ended.message);
		onDone();
	};
	return { running, refused, typed, submit };
}

function TrackerPick({ open, off }: { open: ReturnType<typeof useOpenIssues>; off: boolean }) {
	const choices = boardTrackerChoices(open.board.trackers);
	if (choices.length === 0 || open.tracker === null) return null;
	return (
		<label className="field">
			<span className="field-label">Tracker</span>
			<select className="field-input plan-field" name="plan-work-tracker" value={open.tracker} disabled={off} onChange={event => open.pickTracker(event.target.value as IssueTracker)}>
				{choices.map(one => <option key={one} value={one}>{boardTrackerOption(open.board.trackers, one)}</option>)}
			</select>
		</label>
	);
}

/** What runs on the desktop: the command of a new orchestrator, or that the running one takes the plan, or why neither. */
export function Runs({ orchestrator, offer, target }: { orchestrator: PhoneOrchestrator; offer: OrchestratorOffer | null | undefined; target: ReturnType<typeof planTarget> }) {
	return (
		<>
			<div className="commit-label">{PLAN_START_TEXT.runs}</div>
			{target !== null && "command" in target ? (
				<>
					<pre className="commands" data-commands="orchestrator">{target.command}</pre>
					{offer?.start?.note != null && <p className="sheet-note">{offer.start.note}</p>}
				</>
			) : <p className="sheet-note">{target === null ? whyNowhere(orchestrator, offer) : PLAN_BOX_TEXT.running}</p>}
			{target !== null && "session" in target && <p className="sheet-note">{orchestrator.running?.typed ? PLAN_BOX_TEXT.typed : PLAN_BOX_TEXT.asking}</p>}
		</>
	);
}

/** The exact message the orchestrator is sent, or why there is none yet. One sent the starting prompt gets the plan alone. */
export function Message({ read, empty, briefed = false }: { read: ReturnType<typeof readPlan>; empty: boolean; briefed?: boolean }) {
	if (!read.ok) return <p className="sheet-note" role="status">{empty ? PLAN_BOX_TEXT.empty : read.message}</p>;
	return (
		<>
			<p className="sheet-note">{PLAN_BOX_TEXT.message}</p>
			<pre className="commands" data-commands="message">{planText(read.plan, briefed)}</pre>
		</>
	);
}

/** What a send that did not end on the board says. */
function Ended({ refused, typed }: { refused: string | null; typed: string | null }) {
	return (
		<>
			{refused !== null && <p className="field-error" role="alert" data-problem="plan">{refused}</p>}
			{typed !== null && <p className="sheet-note" role="status" data-plan-typed="true">{PLAN_BOX_TEXT.typedSent}</p>}
		</>
	);
}

/** Cancel and Plan, or Open once a message waits there for Enter. */
function Foot({ typed, running, ready, onBack, onPlan, onOpen }: { typed: string | null; running: boolean; ready: boolean; onBack: () => void; onPlan: () => void; onOpen: (session: string) => void }) {
	if (typed !== null) return <div className="form-foot"><button type="button" className="button-main" data-action="open" onClick={() => onOpen(typed)}>{PLAN_START_TEXT.open}</button></div>;
	return (
		<div className="form-foot">
			<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onBack}>Cancel</button>
			<button type="button" className="button-main" data-action="plan" disabled={!ready} onClick={onPlan}>{running ? "Sending\u2026" : "Plan"}</button>
		</div>
	);
}

/** The goal typed and the issues ticked. */
function useWanted() {
	const [goal, setGoal] = useState("");
	const [issues, setIssues] = useState<IssueRef[]>([]);
	const tick = (issue: IssueRef, ticked: boolean) => setIssues(current => ticked ? [...current, issue] : current.filter(other => !sameIssue(other, issue)));
	return { goal, setGoal, issues, tick };
}

export interface PlanStartScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	board: PhoneOrchestration;
	pullRequests: PullRequestList | undefined;
	sessions: readonly TerminalSession[];
	sleeping: readonly string[];
	status: Status;
	onBack: () => void;
	/** Open the orchestrator's session, in the primary checkout. */
	onOpen: (worktreeId: string, session: string) => void;
}

/**
 * The desktop's Plan box on a phone (issue 1243): a goal, ticked open issues, or both, the command that starts when
 * none runs, and the exact message, before Plan sends it once.
 */
export function PlanStartScreen({ engine, repository, board, pullRequests, sessions, sleeping, status, onBack, onOpen }: PlanStartScreenProps) {
	const connected = status !== "not-connected";
	const reading = useConnectedEngine(engine, connected);
	const open = useOpenIssues(reading, repository.path, connected);
	const { offer } = useOrchestration(board, connected ? reading : null, repository, pullRequests);
	const { goal, setGoal, issues, tick } = useWanted();
	const { running, refused, typed, submit } = useSend(engine, repository.path, board, onBack);
	const orchestrator = phoneOrchestrator(repository, { sessions, sleeping, arenas: undefined, pullRequests }, offer);
	const target = planTarget(orchestrator, offer);
	const read = readPlan({ issues, goal });
	const off = running || typed !== null;
	const ready = connected && !running && target !== null && read.ok;

	return (
		<main className="screen" data-screen="plan-start">
			<ScreenHeader title={PLAN_START_TEXT.title} detail={repository.name} status={status} disabled={running} onBack={onBack} />
			<FormScroller>
				<p className="sheet-note">{PLAN_BOX_TEXT.note}</p>
				<label className="field">
					<span className="field-label">{PLAN_BOX_TEXT.goal}</span>
					<textarea className="field-input plan-field" name="goal" rows={4} maxLength={GOAL_LIMIT} value={goal} placeholder={PLAN_BOX_TEXT.goalHint} disabled={off} onChange={event => setGoal(event.target.value)} />
				</label>
				<TrackerPick open={open} off={off} />
				<IssueTicks open={open} issues={issues} off={off} tick={tick} />
				<Runs orchestrator={orchestrator} offer={offer} target={target} />
				<Message read={read} empty={goal.trim() === "" && issues.length === 0} briefed={orchestrator.running !== null && !orchestrator.running.typed && isBriefed(orchestrator.running.session)} />
				<Ended refused={refused} typed={typed} />
			</FormScroller>
			<Foot typed={typed} running={running} ready={ready} onBack={onBack} onPlan={() => ready && void submit(target, read.plan)} onOpen={session => onOpen(orchestrator.worktree!, session)} />
		</main>
	);
}

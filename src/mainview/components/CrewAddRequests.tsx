import { type AddAnswer, requestRow } from "../../shared/crew-add";
import { ADD_EXPLANATION } from "../../shared/crew-added";
import { CREW_COMMENT_LIMIT, type CrewPlanView, REPORT_BRIEF } from "../../shared/crew-plan";
import { type PlanAgents, addAnswer, problemOf } from "../crew-plan-rows";
import { type AddDraft, PLAN_TEXT, addDraft, addDraftKey, briefLine, editedRow, workerCommands } from "../crew-plan-format";
import { MergeAdded } from "./MergeControls";
import { PlanAgentFields } from "./PlanAgentFields";

/**
 * The tasks sessions asked to have in the plan with `timber crew add` (issue
 * 1343), each with what approving it would do.
 */

/** What is written on a request and not sent, kept while the card is not on screen. `keep` draws the card again. */
export interface AddDrafts {
	read(key: string): AddDraft | undefined;
	keep(key: string, draft: AddDraft): void;
}

interface AddProps {
	repository: string;
	request: NonNullable<CrewPlanView["adds"]>[number];
	from: PlanAgents;
	busy: boolean;
	drafts: AddDrafts;
	onAnswer: (id: string, answer: AddAnswer) => void;
	/** Whether the approved plan merges when ready (issue 1554). */
	merges: boolean;
}

function AddRequest({ repository, request, from, busy, drafts, onAnswer, merges }: AddProps) {
	const { id, worker, running = false } = request;
	const key = addDraftKey(request);
	const draft = addDraft(request, drafts.read(key));
	const write = (next: AddDraft) => drafts.keep(key, next);
	const row = requestRow(request, draft, 1);
	const problem = running ? null : problemOf(row, from);
	return (
		<li className="crew-plan-row">
			<div className="crew-plan-row-head">
				<span className="crew-plan-title">{worker}</span>
				<span className="crew-plan-note">{PLAN_TEXT.askedBy(request.from, request.path)}</span>
			</div>
			{!request.heard && <p className="crew-plan-note">{PLAN_TEXT.askerEnded}</p>}
			{running ? (
				<>
					<p className="crew-plan-note">{PLAN_TEXT.runsAlready}</p>
					<p className="crew-plan-note">{ADD_EXPLANATION}</p>
					{merges && <MergeAdded held={draft.hold === true} noteClass="crew-plan-note" onHold={hold => write({ ...draft, hold })} />}
					{request.brief !== "" && <p className="crew-plan-text" tabIndex={0}>{request.brief}</p>}
				</>
			) : (
				<>
					<textarea className="field-input crew-plan-brief" rows={3} aria-label={`Brief for ${worker}`} value={draft.brief} onChange={event => write({ ...draft, brief: event.target.value })} />
					<PlanAgentFields
						row={row} of={worker} from={from} className="crew-plan-fields" noteClass="field-hint"
						edit={change => {
							const next = editedRow(row, change);
							write({ brief: next.brief, agent: next.agent, ...(next.model === undefined ? {} : { model: next.model }), ...(next.effort === undefined ? {} : { effort: next.effort }), ...(next.fallback === undefined ? {} : { fallback: next.fallback }), reason: draft.reason });
						}}
					/>
					{workerCommands(repository, worker).map(command => <code key={command} className="crew-plan-command">{command}</code>)}
					<p className="crew-plan-note">{PLAN_TEXT.briefLine} <span className="crew-plan-line">{briefLine(row.issue)}</span></p>
					<details className="crew-plan-note"><summary>{PLAN_TEXT.briefEnd}</summary><p className="crew-plan-text">{REPORT_BRIEF}</p></details>
					{problem !== null && <p className="crew-plan-problem" role="alert">{problem}</p>}
				</>
			)}
			<div className="crew-plan-actions">
				<button type="button" className="button primary" aria-label={`${PLAN_TEXT.addToPlan}: ${worker}`} disabled={busy || problem !== null} onClick={() => onAnswer(id, { ...addAnswer(running, row, from), ...(running && merges && draft.hold === true ? { hold: true as const } : {}) })}>{PLAN_TEXT.addToPlan}</button>
				<textarea className="field-input crew-plan-comment" rows={1} maxLength={CREW_COMMENT_LIMIT} aria-label={`${PLAN_TEXT.reason}: ${worker}`} placeholder={PLAN_TEXT.reason} value={draft.reason} onChange={event => write({ ...draft, reason: event.target.value })} />
				<button type="button" className="button" aria-label={`${PLAN_TEXT.refuse}: ${worker}`} disabled={busy} onClick={() => onAnswer(id, { approve: false, reason: draft.reason })}>{PLAN_TEXT.refuse}</button>
			</div>
		</li>
	);
}

export function CrewAddRequests({ view, ...props }: Omit<AddProps, "repository" | "request" | "merges"> & { view: CrewPlanView }) {
	if (view.adds === undefined) return null;
	return (
		<div className="crew-plan-part" role="group" aria-label={PLAN_TEXT.adds}>
			<h4 className="crew-plan-heading">{PLAN_TEXT.adds}</h4>
			<ul className="crew-plan-rows">
				{view.adds.map(request => <AddRequest key={request.id} repository={view.repository} request={request} merges={view.approved?.merge === true} {...props} />)}
			</ul>
		</div>
	);
}

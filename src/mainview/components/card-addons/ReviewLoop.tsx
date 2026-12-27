import { type Ref, useEffect, useRef, useState } from "react";
import { findAgent } from "../../../shared/agent";
import type { ReviewLoopCard, ReviewLoopChange } from "../../../shared/review-loop";
import { reviewerCommand } from "../../../shared/review-loop";
import { type PlanAgents, askedModel } from "../../crew-plan-rows";
import type { ModelPick } from "../../dispatch-models";
import { useAppState, useStore } from "../../store/react";
import { useModelLists } from "../../use-model-lists";
import { ModelEffortFields } from "../DispatchFields";
import { agentOptionLabel } from "../worktree-modes/agent-choice";
import type { CardAddOnProps } from "./card-addon";
import { useStill } from "./still";

export const REVIEW_LOOP_CARD_TEXT = {
	group: "Review loop",
	points: "Points still open",
	openReviewer: "Open reviewer",
	another: "Another round",
	retry: "Try again",
	takeover: "Take over",
	stronger: "Stronger model\u2026",
	cancel: "Cancel",
	agent: "Agent to continue with",
	model: "Model",
	effort: "Effort",
	continueWith: (agent: string) => `Continue with ${agent}`,
	handover: "It gets the task, the open points, and the changes so far in the same worktree, not this conversation.",
} as const;

/** What a stronger model is picked from. */
export interface Stronger {
	agent: string;
	model?: string;
	effort?: string;
}

/**
 * The review loop on a worker's card (issue 1245): the round, what waits for
 * the person, and at the limit what is still open with what can be done.
 */
export function ReviewLoopAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const state = useAppState();
	useEffect(() => {
		void store.readReviewLoops(repository);
	}, [store, repository]);
	const card = (state.reviewLoops[repository] ?? []).find(each => each.worktree === worker.worktree.path);
	return card === undefined ? null : <Loop repository={repository} card={card} agent={worker.agent} />;
}

function Loop({ repository, card, agent }: { repository: string; card: ReviewLoopCard; agent: string | null }) {
	const store = useStore();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [picking, setPicking] = useState<Stronger | null>(null);
	const controls = useRef<HTMLDivElement>(null);
	// As for a question's choices: a press on a card that just slid under the pointer does nothing.
	const still = useStill(controls, true);
	const press = async (change: ReviewLoopChange) => {
		if (busy || !still()) return;
		setBusy(true);
		setFailure(null);
		const answer = await store.changeReviewLoop({ repository, worktree: card.worktree, change });
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
		else setPicking(null);
	};
	return (
		<ReviewLoopView
			card={card} busy={busy} failure={failure} controls={controls}
			onChange={change => void press(change)}
			onOpenReviewer={session => store.revealSession(session)}
			onStronger={() => setPicking({ agent: agent ?? "" })}
			picker={picking === null ? null : <StrongerPicker repository={repository} picked={picking} busy={busy} onPick={setPicking} onCancel={() => setPicking(null)} onContinue={to => void press({ kind: "stronger", ...to })} />}
		/>
	);
}

interface StrongerPickerProps {
	repository: string;
	picked: Stronger;
	busy: boolean;
	onPick: (picked: Stronger) => void;
	onCancel: () => void;
	onContinue: (to: Stronger) => void;
}

/** Who goes on with the worker, over the saved agents and their models. */
function StrongerPicker({ repository, picked, ...rest }: StrongerPickerProps) {
	const state = useAppState();
	const { agents, agentSignInKinds: kinds } = state.preferences;
	const { lists, read } = useModelLists(repository);
	const from: PlanAgents = { agents, lists, locations: state.agentLocations, signIns: state.agentSignIns, kinds };
	const pick = askedModel(picked, from)?.pick ?? null;
	const tool = pick?.tool;
	useEffect(() => {
		if (tool !== undefined && tool !== null) read(tool);
	}, [tool, read]);
	return <StrongerPickerView picked={picked} from={from} pick={pick} {...rest} />;
}

export interface StrongerPickerViewProps extends Omit<StrongerPickerProps, "repository"> {
	from: PlanAgents;
	/** The picked agent's Model and Effort fields, or null while no saved agent is picked. */
	pick: ModelPick | null;
}

/** The model or the level picked. Another model starts from its own level. */
const withModel = ({ agent }: Stronger, model: string): Stronger => ({ agent, ...(model === "" ? {} : { model }) });
const withEffort = ({ agent, model }: Stronger, effort: string): Stronger => ({ agent, ...(model === undefined ? {} : { model }), ...(effort === "" ? {} : { effort }) });

/** The fields, with the command that would run shown before the press. */
export function StrongerPickerView({ picked, from, pick, busy, onPick, onCancel, onContinue }: StrongerPickerViewProps) {
	const { agents, locations, signIns } = from;
	const saved = findAgent(agents, picked.agent) !== null;
	const command = saved ? reviewerCommand(picked, agents) : null;
	return (
		<div className="worker-limit-offer">
			<select className="field-input" aria-label={REVIEW_LOOP_CARD_TEXT.agent} value={picked.agent} disabled={busy} onChange={event => onPick({ agent: event.target.value })}>
				{!saved && <option value={picked.agent}>{REVIEW_LOOP_CARD_TEXT.agent}</option>}
				{agents.map(each => <option key={each.name} value={each.name}>{agentOptionLabel(each, locations, signIns)}</option>)}
			</select>
			{pick !== null && (
				<ModelEffortFields
					pick={pick} model={picked.model ?? ""} modelLabel={REVIEW_LOOP_CARD_TEXT.model} effortLabel={REVIEW_LOOP_CARD_TEXT.effort} noteClass="card-question-note" effortClass="field-input" disabled={busy}
					onModel={model => onPick(withModel(picked, model))}
					onEffort={effort => onPick(withEffort(picked, effort))}
				/>
			)}
			{command !== null && <pre className="commands" tabIndex={0}>{command}</pre>}
			<p className="card-question-note">{REVIEW_LOOP_CARD_TEXT.handover}</p>
			<button type="button" className="button primary" disabled={busy || command === null} onClick={() => onContinue(picked)}>{REVIEW_LOOP_CARD_TEXT.continueWith(picked.agent)}</button>
			<button type="button" className="button quiet" disabled={busy} onClick={onCancel}>{REVIEW_LOOP_CARD_TEXT.cancel}</button>
		</div>
	);
}

export interface ReviewLoopViewProps {
	card: ReviewLoopCard;
	busy: boolean;
	failure: string | null;
	controls?: Ref<HTMLDivElement>;
	/** The stronger model's fields, while they are open. */
	picker?: React.ReactNode;
	onChange: (change: ReviewLoopChange) => void;
	onStronger: () => void;
	onOpenReviewer: (session: string) => void;
}

export function ReviewLoopView({ card, busy, failure, controls, picker = null, onChange, onStronger, onOpenReviewer }: ReviewLoopViewProps) {
	const { words, notes, points, reviewer, actions } = card;
	return (
		<div className="card-question worker-limit" role="group" aria-label={REVIEW_LOOP_CARD_TEXT.group} ref={controls}>
			<p className="worker-limit-why" role="status">{words}</p>
			{notes.map(note => <p key={note} className="card-question-note">{note}</p>)}
			{points.length > 0 && <ul className="card-question-note review-points" tabIndex={0} aria-label={REVIEW_LOOP_CARD_TEXT.points}>{points.map((point, index) => <li key={index}>{point}</li>)}</ul>}
			{reviewer !== undefined && <button type="button" className="button" onClick={() => onOpenReviewer(reviewer)}>{REVIEW_LOOP_CARD_TEXT.openReviewer}</button>}
			{picker ?? actions.map(action => action === "stronger"
				? <button key={action} type="button" className="button" disabled={busy} onClick={onStronger}>{REVIEW_LOOP_CARD_TEXT.stronger}</button>
				: <button key={action} type="button" className={action === "takeover" ? "button quiet" : "button"} disabled={busy} onClick={() => onChange({ kind: action })}>{REVIEW_LOOP_CARD_TEXT[action]}</button>)}
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}

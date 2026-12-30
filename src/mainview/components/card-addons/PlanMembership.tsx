import { useState } from "react";
import { ADD_EXPLANATION } from "../../../shared/crew-added";
import type { CrewWorkersRequest } from "../../../shared/crew-added";
import { MEMBERSHIP_TEXT, type Membership, membershipOf } from "../../plan-membership-format";
import { useAppState, useStore } from "../../store/react";
import { MergeAdded } from "../MergeControls";
import type { CardAddOnProps } from "./card-addon";

/** Whether a worker is in the orchestrator's plan, with the button that adds or removes it (issue 1341). */
export function PlanMembershipAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const state = useAppState();
	const membership = membershipOf(state, repository, worker.worktree);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	if (membership === null) return null;
	const press = async (change: CrewWorkersRequest["change"]) => {
		setBusy(true);
		setFailure(null);
		const answer = await store.changeCrewWorkers({ repository, change });
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
	};
	return (
		<CardPlanMembership
			membership={membership} name={worker.name} busy={busy} failure={failure} merges={state.crewPlans[repository]?.approved?.merge === true}
			onAdd={hold => void press({ kind: "add", worktrees: [worker.worktree.path], ...(hold ? { hold: true as const } : {}) })}
			onRemove={name => void press({ kind: "remove", worker: name })}
		/>
	);
}

export interface CardPlanMembershipProps {
	membership: Membership;
	/** The worker's worktree, as its card names it. */
	name: string;
	busy: boolean;
	failure: string | null;
	/** Whether the approved plan merges when ready (issue 1554). */
	merges: boolean;
	onAdd: (hold: boolean) => void;
	onRemove: (worker: string) => void;
}

/** Holds only whether the person asked to add it: what that means is said before the press. */
export function CardPlanMembership({ membership, name, busy, failure, merges, onAdd, onRemove }: CardPlanMembershipProps) {
	const [asking, setAsking] = useState(false);
	const [held, setHeld] = useState(false);
	return (
		<div className="card-plan" role="group" aria-label="Orchestrator's plan">
			{membership.kind === "added" && (
				<>
					<p>{MEMBERSHIP_TEXT.added}</p>
					<button type="button" className="text-button" title={MEMBERSHIP_TEXT.removeTitle} aria-label={`${MEMBERSHIP_TEXT.remove}: ${name}`} disabled={busy} onClick={() => onRemove(membership.worker)}>{MEMBERSHIP_TEXT.remove}</button>
				</>
			)}
			{membership.kind === "not" && (
				<>
					<button type="button" className="text-button" aria-label={`${MEMBERSHIP_TEXT.add}: ${name}`} disabled>{MEMBERSHIP_TEXT.add}</button>
					<p>{membership.why}</p>
				</>
			)}
			{membership.kind === "addable" && !asking && <button type="button" className="text-button" aria-label={`${MEMBERSHIP_TEXT.add}: ${name}`} onClick={() => setAsking(true)}>{MEMBERSHIP_TEXT.add}</button>}
			{membership.kind === "addable" && asking && (
				<>
					<p>{ADD_EXPLANATION}</p>
					{merges && <MergeAdded held={held} noteClass="card-question-note" onHold={setHeld} />}
					<button type="button" className="button primary" aria-label={`${MEMBERSHIP_TEXT.confirm}: ${name}`} disabled={busy} onClick={() => { setAsking(false); onAdd(merges && held); }}>{MEMBERSHIP_TEXT.confirm}</button>
					<button type="button" className="button quiet" onClick={() => setAsking(false)}>{MEMBERSHIP_TEXT.cancel}</button>
				</>
			)}
			{failure !== null && <p role="alert">{failure}</p>}
		</div>
	);
}

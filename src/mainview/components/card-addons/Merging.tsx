import { mergeCardOf } from "../../../shared/crew-merge";
import { useAppState, useStore } from "../../store/react";
import { MergeLine } from "../MergeControls";
import type { CardAddOnProps } from "./card-addon";
import { useCardPress } from "./still";

/** Where a worker of the plan stands with merging when ready (issue 1554), on its card, with "Do not merge this one". */
export function MergingAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const view = useAppState().crewPlans[repository];
	const { busy, failure, controls, press } = useCardPress();
	const merging = mergeCardOf(view, worker.worktree.path);
	if (merging === null) return null;
	const { card } = merging;
	const hold = (held: boolean) => press(() => store.changeCrewMerge(merging.hold(held)));
	return (
		<div className="card-question" role="group" aria-label="Merging" ref={controls}>
			<MergeLine card={card} name={worker.name} disabled={busy} noteClass="card-question-note" commandClass="crew-plan-command" onHold={held => void hold(held)} />
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}

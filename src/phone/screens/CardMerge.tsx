import { useRef, useState } from "react";
import { MergeLine } from "../../mainview/components/MergeControls";
import { useStill } from "../../mainview/components/card-addons/still";
import type { WorkerTile } from "../../mainview/orchestration-format";
import { mergeCardOf } from "../../shared/crew-merge";
import type { CrewPlanView } from "../../shared/crew-plan";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PhoneOrchestration } from "../orchestration-reads";
import { pressPlan, sendPlanMerge } from "../plan-send";

/** What the cards' "Do not merge this one" (issue 1554) is sent with: the plan as last read, and the desktop while connected. */
export interface CardMerges {
	engine: PhoneEngine | null;
	board: PhoneOrchestration;
	view: CrewPlanView | null | undefined;
}

/** Where a worker of the plan stands with merging when ready, on its card, in the desktop card's words. */
export function CardMerge({ worker, merges: { engine, board, view } }: { worker: WorkerTile; merges: CardMerges }) {
	const element = useRef<HTMLDivElement>(null);
	// A press on a card that just slid under the finger sends nothing.
	const still = useStill(element, true);
	const [busy, setBusy] = useState(false);
	const merging = mergeCardOf(view, worker.worktree.path);
	if (merging === null) return null;
	const { card } = merging;
	const hold = async (held: boolean) => {
		if (engine === null || busy || !still()) return;
		setBusy(true);
		await pressPlan(board, () => sendPlanMerge(engine, merging.hold(held)));
		setBusy(false);
	};
	return (
		<div className="worker-merge" ref={element}>
			<MergeLine card={card} name={worker.name} disabled={engine === null || busy} noteClass="sheet-note" commandClass="worker-merge-command" onHold={held => void hold(held)} />
		</div>
	);
}

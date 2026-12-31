import { MOVE_OFFLINE, type Movable, type ShownList, describeHere, describePlace, stepPlace, whyFixed } from "../moves";
import { Chevron } from "./parts";

export interface MoveRowsProps {
	list: ShownList;
	movable: Movable;
	connected: boolean;
	/** A move runs: the rows wait. */
	running: boolean;
	/** Why the last move did not happen, or null. */
	problem: string | null;
	onMove: (step: -1 | 1) => void;
	onDismiss: () => void;
}

/** What a row says under its name: where the move would put the thing, or why it cannot. */
function rowDetail(list: ShownList, movable: Movable, step: -1 | 1, connected: boolean): string {
	if (!connected) return MOVE_OFFLINE;
	const fixed = whyFixed(list, movable);
	if (fixed !== null) return fixed;
	const place = stepPlace(list, movable, step);
	if (place === null) return step < 0 ? "Already at the top" : "Already at the bottom";
	return describePlace(list, movable, place);
}

interface StepRowProps {
	id: "up" | "down";
	label: string;
	detail: string;
	/** Whether pressing it does anything. It stays focusable either way, so a move that ends at the edge does not lose the focus. */
	on: boolean;
	onChoose: () => void;
}

function StepRow({ id, label, detail, on, onChoose }: StepRowProps) {
	return (
		<button type="button" className="row action-row" data-move-step={id} aria-disabled={!on} onClick={() => on && onChoose()}>
			<span className="row-text">
				<span className="row-name">{label}</span>
				<span className="row-detail">{detail}</span>
			</span>
			<Chevron />
		</button>
	);
}

/** Why a move did not happen. */
function MoveProblem({ className, problem, onDismiss }: { className: string; problem: string; onDismiss: () => void }) {
	return (
		<p className={className} role="alert" data-problem="move">
			{problem}
			<button type="button" className="text-button" data-action="dismiss" onClick={onDismiss}>Dismiss</button>
		</p>
	);
}

/**
 * The part of a pressed thing's sheet that moves it a place up or down (issue 913): how a move is made without dragging.
 * The sheet stays open between moves, and a live line says where the thing is now. The rows are `aria-disabled`, not
 * `disabled`, so the focus is not lost when the thing reaches an end.
 */
export function MoveRows({ list, movable, connected, running, problem, onMove, onDismiss }: MoveRowsProps) {
	const can = (step: -1 | 1) => connected && !running && stepPlace(list, movable, step) !== null;
	return (
		<>
			{movable.kind === "worktree" && list.rowArrangement.sort !== "my-order" ? <p className="sheet-note" data-move-sorted="true">{whyFixed(list, movable)}</p> : (
				<>
					<p className="sheet-note" aria-live="polite" data-move-here="true">{`Place: ${describeHere(list, movable)}`}</p>
					<div className="sheet-rows" role="group" aria-label="Move">
						<StepRow id="up" label="Move up" detail={rowDetail(list, movable, -1, connected)} on={can(-1)} onChoose={() => onMove(-1)} />
						<StepRow id="down" label="Move down" detail={rowDetail(list, movable, 1, connected)} on={can(1)} onChoose={() => onMove(1)} />
					</div>
				</>
			)}
			{problem !== null && <MoveProblem className="repository-problem" problem={problem} onDismiss={onDismiss} />}
		</>
	);
}

/** Why a drag did not move anything, under the list, and after one that did, the words for a screen reader. */
export function MoveOutcome({ problem, said, onDismiss }: { problem: string | null; said: string; onDismiss: () => void }) {
	return (
		<>
			{problem !== null && <MoveProblem className="commit-problem" problem={problem} onDismiss={onDismiss} />}
			<p className="visually-hidden" role="status" data-move-said="true">{said}</p>
		</>
	);
}

import { CONFLICT_SIDES, FINISH_ACTIONS, type ConflictSide, type FinishAction, describeSides } from "../../shared/conflicts";
import type { GitOperation } from "../../shared/commit-staged";
import type { FileChange } from "../../shared/file-changes";
import { PERMISSION_REFUSED } from "../../shared/phone/settings";
import type { ReadChanges } from "../commit-plan";
import { type FinishState, finishState, sideLabel } from "../../shared/conflict-sheets";

/** What the Changes tab needs to offer the conflict actions (issue 817). */
export interface ConflictActions {
	/** Whether the desktop allows them from phones. Null while it is not known: then neither they nor why not is shown. */
	allowed: boolean | null;
	/** What the last action said, over the list until the next one. */
	note: string | null;
	onSide: (operation: GitOperation | null, file: FileChange, side: ConflictSide) => void;
	onFinish: (operation: GitOperation, action: FinishAction) => void;
}

/** Over the list: what the last action said, and where a merge or rebase in progress stands. `read` is the list, or null while there is none. */
export function ConflictStatus({ read, conflicts }: { read: ReadChanges | null; conflicts: ConflictActions }) {
	const finish = read === null ? null : finishState(read, "on the desktop");
	return (
		<>
			{conflicts.note !== null && <p className="commit-note" role="status" data-note="conflicts">{conflicts.note}</p>}
			{finish !== null && <FinishBar state={finish} conflicts={conflicts} />}
		</>
	);
}

/** Over the list while a merge or rebase is in progress: where it stands, and Continue and Abort once no file is in conflict. */
function FinishBar({ state, conflicts }: { state: FinishState; conflicts: ConflictActions }) {
	const { operation, text, ready } = state;
	return (
		<div className="finish-bar" data-operation={operation}>
			<p className="finish-text" role="status">{text}</p>
			{ready && conflicts.allowed === true && (
				<div className="sync-buttons">
					{FINISH_ACTIONS.map(action => (
						<button key={action} type="button" className={action === "abort" ? "sync-button danger" : "sync-button"} data-action={`${action}-operation`} onClick={() => conflicts.onFinish(operation, action)}>
							{action === "continue" ? "Continue" : "Abort"}
						</button>
					))}
				</div>
			)}
			{ready && conflicts.allowed === false && <p className="finish-text" data-permission="conflicts">{PERMISSION_REFUSED.conflicts}</p>}
		</div>
	);
}

/** Under the Merge conflicts title: what Ours and Theirs are, or that choosing is off. */
export function SidesNote({ operation, allowed }: { operation: GitOperation | null; allowed: boolean | null }) {
	if (allowed === null) return null;
	return <p className="sides-note" data-permission={allowed ? undefined : "conflicts"}>{allowed ? describeSides(operation) : PERMISSION_REFUSED.conflicts}</p>;
}

/** Ours and Theirs under a conflicted file's row. */
export function SideButtons({ file, onSide }: { file: FileChange; onSide: (side: ConflictSide) => void }) {
	return (
		<div className="sync-buttons side-buttons" data-conflict={file.path}>
			{CONFLICT_SIDES.map(side => (
				<button key={side} type="button" className="sync-button" data-side={side} aria-label={`Keep ${side} in ${file.path}`} onClick={() => onSide(side)}>{sideLabel(side)}</button>
			))}
		</div>
	);
}

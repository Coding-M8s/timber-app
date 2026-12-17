import { useState } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { AllowedStatus } from "../../shared/issue-statuses";
import { issueKeyLabel } from "../../mainview/issue-format";
import { MOVE_TO_LABEL, type MoveChoices, type MoveTarget } from "../../mainview/issue-move-format";
import { ActionRows } from "./ActionRows";
import { ActionSheet } from "./ActionSheet";

export interface IssueMoveSheetProps {
	issue: SuggestedIssue;
	choices: MoveChoices;
	/** Move it. Answers why it did not move, or null. */
	onMove: (target: AllowedStatus) => Promise<string | null>;
	/** A move runs, so the sheet must stay. */
	onRunning: (running: boolean) => void;
	onClose: () => void;
}

/** Move to: the statuses the desktop's menu offers, each off with its reason when it cannot be reached, then the command of the one chosen, and Run. */
export function IssueMoveSheet({ issue, choices, onMove, onRunning, onClose }: IssueMoveSheetProps) {
	const [target, setTarget] = useState<MoveTarget | null>(null);
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	if (target !== null) {
		const run = async () => {
			setProblem(null);
			setRunning(true);
			onRunning(true);
			try {
				const failed = await onMove(target.status);
				if (failed === null) onClose();
				else setProblem(failed);
			} finally {
				onRunning(false);
				setRunning(false);
			}
		};
		return (
			<ActionSheet
				name="issue-move" title={`Move ${issueKeyLabel(issue.tracker, issue.key)} to ${target.status.name}`} notes={[]} command={target.command} blocker={null} running={running}
				outcome={problem === null ? null : { tone: "failed", title: null, text: problem, files: [], link: null, shell: false }}
				onRun={() => void run()} onCancel={onClose}
			/>
		);
	}
	return (
		<div className="sheet-backdrop" data-sheet="issue-statuses" onClick={event => event.target === event.currentTarget && onClose()}>
			<div className="sheet" role="dialog" aria-label={MOVE_TO_LABEL}>
				<h2 className="sheet-title">{MOVE_TO_LABEL}</h2>
				{choices.kind === "targets"
					? (
						<div className="sheet-rows">
							<ActionRows rows={choices.targets.map(each => ({ id: each.status.name, label: each.status.name, blocker: each.blocked }))} busy={false} onChoose={name => setTarget(choices.targets.find(each => each.status.name === name) ?? null)} />
						</div>
					)
					: <p className="sheet-note" role="status">{choices.text}</p>}
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}

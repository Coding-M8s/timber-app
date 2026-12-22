import { useState } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import { ASSIGN_MENU_LABEL, type AssigneeChoice, type AssigneeMenu, assignCommand, describeChoice, describeMenuCommand } from "../../mainview/issue-assign-format";
import { issueKeyLabel } from "../../mainview/issue-format";
import { ActionRows } from "./ActionRows";
import { IssueRunSheet } from "./IssueRunSheet";

export interface IssueAssignSheetProps {
	issue: SuggestedIssue;
	menu: AssigneeMenu;
	/** Assign it. Answers why it was not assigned, or null. */
	onAssign: (choice: AssigneeChoice) => Promise<string | null>;
	/** An assignment runs, so the sheet must stay. */
	onRunning: (running: boolean) => void;
	onClose: () => void;
}

/** What the sheet of a choice is called. */
export function assignTitle(issue: Pick<SuggestedIssue, "tracker" | "key">, choice: AssigneeChoice): string {
	const key = issueKeyLabel(issue.tracker, issue.key);
	return choice.assignee === "none" ? `Unassign ${key}` : `Assign ${key} to ${choice.me ? "you" : choice.name}`;
}

/** Assign to (issue 1166): the desktop menu's people and Unassigned, the one who has it off, then the command of the one chosen, and Run. */
export function IssueAssignSheet({ issue, menu, onAssign, onRunning, onClose }: IssueAssignSheetProps) {
	const [choice, setChoice] = useState<AssigneeChoice | null>(null);
	const { tracker, key } = issue;
	if (choice !== null) {
		return <IssueRunSheet name="issue-assign" title={assignTitle(issue, choice)} command={assignCommand(tracker, key, choice.assignee)} onRun={() => onAssign(choice)} onRunning={onRunning} onClose={onClose} />;
	}
	const rows = menu.choices.map(each => ({ id: each.assignee, label: describeChoice(each), blocker: each.current ? describeMenuCommand(tracker, key, each) : null }));
	return (
		<div className="sheet-backdrop" data-sheet="issue-people" onClick={event => event.target === event.currentTarget && onClose()}>
			<div className="sheet" role="dialog" aria-label={ASSIGN_MENU_LABEL}>
				<h2 className="sheet-title">{ASSIGN_MENU_LABEL}</h2>
				{menu.note !== null && menu.note !== "" && <p className="sheet-note" role="status">{menu.note}</p>}
				<div className="sheet-rows">
					<ActionRows rows={rows} busy={false} onChoose={id => setChoice(menu.choices.find(each => each.assignee === id) ?? null)} />
				</div>
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}

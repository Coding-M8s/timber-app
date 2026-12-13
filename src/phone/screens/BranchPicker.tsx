import type { BranchSuggestion } from "../../shared/model";
import { displayText } from "../../shared/timber-record";
import { type BranchRows, branchNote } from "../start-from";

export interface BranchPickerProps {
	text: string;
	listed: BranchRows;
	/** Whether the list shows: until a branch is picked, and again when the text is edited. */
	open: boolean;
	/** The listed branch the text names, or null. */
	picked: BranchSuggestion | null;
	disabled: boolean;
	/** Why the last Create stopped, shown under this field, or null. */
	problem: string | null;
	onText: (text: string) => void;
	onPick: (branch: BranchSuggestion) => void;
	/** The field has the keyboard: the list shows again, unless a branch is picked. */
	onFocus: () => void;
}

/**
 * Existing branch (issue 821): a Branch field with the branches that match
 * under it, each marked local or remote, in the form's flow. Only a listed
 * branch can be opened: picking one fills the field and closes the list,
 * and editing the text opens it again. A remote branch says what Timber
 * does with it.
 */
export function BranchPicker({ text, listed, open, picked, disabled, problem, onText, onPick, onFocus }: BranchPickerProps) {
	const note = branchNote(picked);
	const words = listed.note ?? listed.more;
	return (
		<div className="field" data-field="branch">
			<label className="field-label" htmlFor="branch-filter">Branch</label>
			<input id="branch-filter" className="field-input" role="combobox" aria-expanded={open && listed.rows.length > 0} aria-controls="branch-list" value={text} disabled={disabled} placeholder="Part of a branch name" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} onFocus={onFocus} onChange={event => onText(event.target.value)} />
			{open && listed.rows.length > 0 && (
				<ul id="branch-list" className="suggestion-list" role="listbox" aria-label="Branches to open">
					{listed.rows.map(branch => (
						// Keeps the keyboard in the field, so a tap is a pick and never lost to the field losing it.
						<li key={`${branch.kind}:${branch.selector}`} role="option" aria-selected={branch.selector === picked?.selector} className="suggestion" data-branch={branch.selector} onMouseDown={event => event.preventDefault()} onClick={() => !disabled && onPick(branch)}>
							<span className="branch-name mono">{displayText(branch.selector)}</span>
							<span className="suggestion-status">{branch.kind}</span>
						</li>
					))}
				</ul>
			)}
			{open && words !== null && <p className="sheet-note" role="status" data-note="branches">{words}</p>}
			{note !== null && <p className="sheet-note" data-note="remote-branch">{note}</p>}
			{problem !== null && <p className="field-error" role="alert" data-problem="branch">{problem}</p>}
		</div>
	);
}

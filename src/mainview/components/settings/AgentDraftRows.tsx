import { useState } from "react";
import type { AgentSetting } from "../../../shared/agent";
import { SESSION_NAME_LIMIT } from "../../../shared/terminal";
import { type AgentDraft, addAgentDraft, agentDraftsOf, editAgentDraft, removeAgentDraft } from "../../agent-format";

/** The drafts of the rows as drawn from what is saved. Rows keep their keys while what is saved stays the same, so a field keeps its focus. */
export function useSavedDrafts<T extends AgentSetting>(saved: readonly T[]): AgentDraft[] {
	const [shown, setShown] = useState<{ saved: readonly T[]; drafts: AgentDraft[] }>(() => ({ saved, drafts: agentDraftsOf(saved) }));
	const fromSaved = shown.saved === saved ? shown.drafts : agentDraftsOf(saved);
	if (shown.saved !== saved) setShown({ saved, drafts: fromSaved });
	return fromSaved;
}

/** The add, edit and remove handlers of a list of rows, each making the next drafts through `change`. */
export function draftHandlers(drafts: AgentDraft[], change: (next: AgentDraft[]) => void) {
	return {
		onAdd: (preset?: Parameters<typeof addAgentDraft>[1]) => change(addAgentDraft(drafts, preset)),
		onEdit: (key: string, edit: Parameters<typeof editAgentDraft>[2]) => change(editAgentDraft(drafts, key, edit)),
		onRemove: (key: string) => change(removeAgentDraft(drafts, key)),
	};
}

export interface NameCommandFieldsProps {
	draft: AgentDraft;
	idPrefix: string;
	hintId: string;
	invalid: boolean;
	label: string;
	removeId?: string;
	onEdit: (key: string, change: { name?: string; command?: string }) => void;
	onRemove: () => void;
}

/** The name and command fields of a row, with its Remove button. */
export function NameCommandFields({ draft, idPrefix, hintId, invalid, label, removeId, onEdit, onRemove }: NameCommandFieldsProps) {
	const nameId = `${idPrefix}-name-${draft.key}`;
	const commandId = `${idPrefix}-command-${draft.key}`;
	return (
		<div className="agent-row-fields">
			<div className="field agent-name">
				<label className="field-label" htmlFor={nameId}>Name</label>
				<input id={nameId} className="field-input" type="text" autoComplete="off" maxLength={SESSION_NAME_LIMIT} value={draft.name} aria-invalid={invalid} onChange={event => onEdit(draft.key, { name: event.target.value })} />
			</div>
			<div className="field agent-command">
				<label className="field-label" htmlFor={commandId}>Command</label>
				<input id={commandId} className="field-input mono" type="text" spellCheck={false} autoComplete="off" aria-describedby={hintId} aria-invalid={invalid} value={draft.command} onChange={event => onEdit(draft.key, { command: event.target.value })} />
			</div>
			<button type="button" id={removeId} className="text-button agent-remove" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
		</div>
	);
}

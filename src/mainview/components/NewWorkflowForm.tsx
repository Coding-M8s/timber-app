import { type KeyboardEvent as ReactKeyboardEvent, type SubmitEvent, useEffect, useId, useSyncExternalStore } from "react";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import {
	type NewWorkflowDraft, type WorkflowFormDraft, cancelNewWorkflow, changeNewWorkflow, openNewWorkflow, readNewWorkflowAgain, readNewWorkflowDrafts, saveNewWorkflow,
	setNewWorkflowDraft, subscribeNewWorkflows, takeClosedNewWorkflow, typeInNewWorkflow,
} from "../new-workflow";
import type { AppStore } from "../store/store";
import { machineWorkflows, workflowNameProblem } from "../workflow-settings-format";
import { ADD_WORKFLOW_LABEL, WORKFLOWS_HIDDEN, newWorkflowBlocked, newWorkflowMessages, ownWorkflows, workflowSettingsRequest } from "../workflows-panel-format";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { FileNote, SaveCommand, SaveOutcomeNotes, TrackedFileChoice, WorkflowFormFields } from "./settings/TimberSections";

/*
 * Add a workflow in the side panel's Workflows view (issue 831): a button,
 * and in its place, once pressed, the form for a new workflow, with the
 * fields of Settings' own. It is saved through Timber into the
 * repository's `.timber.toml`, with the command shown before it runs. What
 * is open, and its save, are in ../new-workflow.ts.
 */

/** Whether the person took the keyboard out of the panel, such as to a terminal, while it waited. */
function keyboardElsewhere(): boolean {
	const active = document.activeElement;
	return active !== null && active !== document.body && document.getElementById(CHOPS_PANEL_ID)?.contains(active) !== true;
}

function focusAfterForm(added: string | null): void {
	const find = (selector: string) => document.querySelector<HTMLElement>(`#${CHOPS_PANEL_ID} ${selector}`);
	const row = added === null ? null : find(`[data-workflow="${CSS.escape(added)}"] button`);
	(row ?? find("[data-add-workflow]"))?.focus();
}

/** Once a form closed: the keyboard goes to the workflow it added, or back to Add a workflow, unless the person took it elsewhere. */
function useFocusAfterForm(repository: string, open: boolean): void {
	useEffect(() => {
		const added = open ? undefined : takeClosedNewWorkflow(repository);
		if (added !== undefined && !keyboardElsewhere()) focusAfterForm(added);
	}, [repository, open]);
}

function AddWorkflowButton({ store, repository, draft, focusTarget }: { store: AppStore; repository: string; draft: Exclude<NewWorkflowDraft, WorkflowFormDraft> | undefined; focusTarget: boolean }) {
	const opening = draft?.state === "opening";
	return (
		<>
			{draft?.state === "failed" && <TimberFailureDetails title="Could not read this repository's settings" failure={draft.failure} />}
			{draft?.state === "hidden" && (
				<div className="sidebar-error info" role="status">
					<p className="sidebar-error-text">{WORKFLOWS_HIDDEN}</p>
					<div>
						<button type="button" className="button quiet small" onClick={() => { setNewWorkflowDraft(repository, null); store.openDialog(workflowSettingsRequest(repository)); }}>Open Settings</button>
					</div>
				</div>
			)}
			{/* Not `disabled` while it opens, which would drop the keyboard to the page. */}
			<button type="button" className="button small" data-add-workflow="" data-side-panel-focus={focusTarget ? "state" : undefined} aria-disabled={opening} onClick={() => void openNewWorkflow(store, repository, keyboardElsewhere)}>
				{ADD_WORKFLOW_LABEL}
			</button>
		</>
	);
}

/** What the form shows of its draft: what holds Save back, and Timber's messages. */
function formLook({ settings, fields, editTracked, outcome }: WorkflowFormDraft) {
	const own = ownWorkflows(settings);
	const saving = outcome.state === "saving";
	const blocked = newWorkflowBlocked(settings, editTracked);
	return {
		own,
		saving,
		blocked,
		held: saving || blocked !== null || workflowNameProblem(fields.name, null, own) !== null,
		messages: newWorkflowMessages(outcome.state === "invalid" ? outcome.fields : [], fields.name),
	};
}

type FormLook = ReturnType<typeof formLook>;

function FormFields({ draft, look, onChange }: { draft: WorkflowFormDraft; look: FormLook; onChange: (change: Partial<WorkflowFormDraft>) => void }) {
	const { settings, fields, editTracked, takesKeyboard } = draft;
	return (
		<fieldset className="new-workflow-fields" disabled={look.saving}>
			<WorkflowFormFields
				scope="repository"
				draft={look.own}
				inherited={machineWorkflows(null, settings.effective, look.own)}
				form={{ original: null, fields }}
				onForm={form => onChange({ fields: form.fields })}
				messages={look.messages.fields}
				takesKeyboard={takesKeyboard}
			/>
			<FileNote settings={settings} />
			{settings.tracked && <TrackedFileChoice checked={editTracked} disabled={look.saving} onChange={checked => onChange({ editTracked: checked })} />}
		</fieldset>
	);
}

/** Why Save is held back, when it is, then Cancel and Save. */
function FormFoot({ look: { blocked, held, saving }, onCancel }: { look: FormLook; onCancel: () => void }) {
	const noteId = useId();
	return (
		<>
			{blocked !== null && <p id={noteId} className="dialog-note">{blocked}</p>}
			<div className="chop-editor-actions">
				<button type="button" className="button quiet" aria-disabled={saving} onClick={onCancel}>Cancel</button>
				<button type="submit" className="button primary" aria-disabled={held} aria-describedby={blocked === null ? undefined : noteId}>{saving ? "Saving" : "Save"}</button>
			</div>
		</>
	);
}

function NewWorkflowForm({ store, repository, draft }: { store: AppStore; repository: string; draft: WorkflowFormDraft }) {
	const titleId = useId();
	useEffect(() => changeNewWorkflow(repository, { takesKeyboard: false }), [repository]);
	const look = formLook(draft);
	const { settings, editTracked, outcome } = draft;
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		// Saves nothing while it is held.
		void saveNewWorkflow(store, repository);
	};
	const onKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
		if (event.key !== "Escape") return;
		// The form's own key, so a panel on top of a narrow window stays.
		event.preventDefault();
		event.stopPropagation();
		cancelNewWorkflow(repository);
	};
	return (
		<form className="chop-editor new-workflow" aria-labelledby={titleId} aria-busy={look.saving} onSubmit={submit} onKeyDown={onKeyDown} noValidate>
			<h3 id={titleId} className="new-workflow-title">New workflow</h3>
			<FormFields draft={draft} look={look} onChange={change => typeInNewWorkflow(repository, change)} />
			<SaveOutcomeNotes outcome={outcome} rest={look.messages.rest} onReadAgain={() => void readNewWorkflowAgain(store, repository)} />
			<SaveCommand label="New workflow save command" scope="repository" editTracked={settings.tracked && editTracked} />
			<FormFoot look={look} onCancel={() => cancelNewWorkflow(repository)} />
		</form>
	);
}

/** Whether the form for a new workflow is open in a repository. */
export function useNewWorkflowOpen(repository: string | null): boolean {
	const all = useSyncExternalStore(subscribeNewWorkflows, readNewWorkflowDrafts, readNewWorkflowDrafts);
	return repository !== null && all[repository]?.state === "form";
}

/** Add a workflow, or the form it opened in its place. `focusTarget`: it takes the keyboard when the view is shown by its key. */
export function AddWorkflow({ store, repository, focusTarget = false }: { store: AppStore; repository: string; focusTarget?: boolean }) {
	const draft = useSyncExternalStore(subscribeNewWorkflows, readNewWorkflowDrafts, readNewWorkflowDrafts)[repository];
	useFocusAfterForm(repository, draft?.state === "form");
	return draft?.state === "form"
		? <NewWorkflowForm key={repository} store={store} repository={repository} draft={draft} />
		: <AddWorkflowButton store={store} repository={repository} draft={draft} focusTarget={focusTarget} />;
}

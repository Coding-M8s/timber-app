import { type KeyboardEvent as ReactKeyboardEvent, type SubmitEvent, useEffect, useId, useSyncExternalStore } from "react";
import type { TimberFailure } from "../../shared/model";
import type { TimberSettingsReadResult, TimberSettingsSnapshot } from "../../shared/timber-config";
import { type GroupOutcome, IDLE_OUTCOME, outcomeOfSave, typingPutsAway } from "../timber-settings-format";
import { type WorkflowFields, machineWorkflows, newWorkflowFields, workflowNameProblem } from "../workflow-settings-format";
import { ADD_WORKFLOW_LABEL, WORKFLOWS_HIDDEN, newWorkflowBlocked, newWorkflowMessages, newWorkflowSave, ownWorkflows, workflowSettingsRequest } from "../workflows-panel-format";
import type { AppStore } from "../store/store";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { FileNote, SaveCommand, SaveOutcomeNotes, TrackedFileChoice, WorkflowFormFields } from "./settings/TimberSections";

/*
 * Add a workflow in the side panel's Workflows view (issue 831): a button,
 * and in its place, once pressed, the form for a new workflow, with the
 * fields of Settings' own. It is saved through Timber into the
 * repository's `.timber.toml`, with the command shown before it runs.
 */

/** The form as open: the repository's settings it was read from, and what was typed. */
interface FormDraft {
	state: "form";
	settings: TimberSettingsSnapshot;
	fields: WorkflowFields;
	editTracked: boolean;
	outcome: GroupOutcome;
	/** Whether the name takes the keyboard as the form is drawn: only the first time, not as the view shows again. */
	takesKeyboard: boolean;
}

/** What Add a workflow came to in one repository: its settings are read, they could not be, every workflow is hidden there, or the form. */
type Draft = { state: "opening" } | { state: "failed"; failure: TimberFailure } | { state: "hidden" } | FormDraft;

/*
 * Kept here by repository, as the chops panel keeps its form, because the
 * view is not drawn while the panel is hidden or shows another view: a form
 * half typed is still there when its repository shows again, and a save
 * that answers meanwhile still closes it.
 */
let drafts: Readonly<Record<string, Draft>> = {};
/** The repository whose form closed, and the workflow it added, or null when it was canceled: where the keyboard goes next. */
let closed: { repository: string; added: string | null } | null = null;
const listeners = new Set<() => void>();

function setDraft(repository: string, draft: Draft | null): void {
	const { [repository]: _last, ...rest } = drafts;
	drafts = draft === null ? rest : { ...rest, [repository]: draft };
	for (const listener of [...listeners]) listener();
}

function formOf(repository: string): FormDraft | null {
	const draft = drafts[repository];
	return draft?.state === "form" ? draft : null;
}

function changeForm(repository: string, change: Partial<FormDraft>): void {
	const form = formOf(repository);
	if (form !== null) setDraft(repository, { ...form, ...change });
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

const readDrafts = () => drafts;

/** Whether the person took the keyboard out of the panel, such as to a terminal, while it waited. */
function keyboardElsewhere(): boolean {
	const active = document.activeElement;
	return active !== null && active !== document.body && document.getElementById(CHOPS_PANEL_ID)?.contains(active) !== true;
}

function draftOfRead(read: TimberSettingsReadResult): Draft {
	if (read.outcome === "failed") return { state: "failed", failure: read.failure };
	if (ownWorkflows(read.settings) === false) return { state: "hidden" };
	return { state: "form", settings: read.settings, fields: newWorkflowFields(), editTracked: false, outcome: IDLE_OUTCOME, takesKeyboard: !keyboardElsewhere() };
}

/** Open the form, from a read of the repository's own settings, which a save is made on top of. */
async function openForm(store: AppStore, repository: string): Promise<void> {
	const { state } = drafts[repository] ?? {};
	if (state === "opening" || state === "form") return;
	setDraft(repository, { state: "opening" });
	setDraft(repository, draftOfRead(await store.readTimberSettings({ scope: "repository", repository })));
}

function cancelForm(repository: string): void {
	if (formOf(repository)?.outcome.state === "saving") return;
	closed = { repository, added: null };
	setDraft(repository, null);
}

/** After a conflict: the settings as they are now under what was typed, which stays. */
async function readAgain(store: AppStore, repository: string): Promise<void> {
	const read = await store.readTimberSettings({ scope: "repository", repository });
	// A save started meanwhile says itself what came of it.
	if (formOf(repository)?.outcome.state === "saving") return;
	changeForm(repository, read.outcome === "read" ? { settings: read.settings, outcome: IDLE_OUTCOME } : { outcome: { state: "failed", failure: read.failure } });
}

async function saveForm(store: AppStore, repository: string): Promise<void> {
	const form = formOf(repository);
	if (form === null || form.outcome.state === "saving") return;
	const request = newWorkflowSave(repository, form.settings, form.fields, form.editTracked);
	if (request === null) return;
	changeForm(repository, { outcome: { state: "saving" } });
	const answer = await store.saveTimberSettings(request);
	if (answer.outcome !== "saved") {
		changeForm(repository, { outcome: outcomeOfSave(answer) });
		return;
	}
	// Listed before the form closes, so the new row is there to take the keyboard.
	await store.readWorkflowList(repository);
	closed = { repository, added: form.fields.name };
	setDraft(repository, null);
}

/** Once a form closed: the keyboard goes to the workflow it added, or back to Add a workflow, unless the person took it elsewhere. */
function useFocusAfterForm(repository: string, open: boolean): void {
	useEffect(() => {
		if (open || closed === null || closed.repository !== repository) return;
		const { added } = closed;
		closed = null;
		if (keyboardElsewhere()) return;
		const panel = document.getElementById(CHOPS_PANEL_ID);
		const row = added === null ? null : panel?.querySelector<HTMLElement>(`[data-workflow="${CSS.escape(added)}"] button`);
		(row ?? panel?.querySelector<HTMLElement>("[data-add-workflow]"))?.focus();
	}, [repository, open]);
}

function AddWorkflowButton({ store, repository, draft, focusTarget }: { store: AppStore; repository: string; draft: Exclude<Draft, FormDraft> | undefined; focusTarget: boolean }) {
	const opening = draft?.state === "opening";
	return (
		<>
			{draft?.state === "failed" && <TimberFailureDetails title="Could not read this repository's settings" failure={draft.failure} />}
			{draft?.state === "hidden" && (
				<div className="sidebar-error info" role="status">
					<p className="sidebar-error-text">{WORKFLOWS_HIDDEN}</p>
					<div>
						<button type="button" className="button quiet small" onClick={() => { setDraft(repository, null); store.openDialog(workflowSettingsRequest(repository)); }}>Open Settings</button>
					</div>
				</div>
			)}
			{/* Not `disabled` while it opens, which would drop the keyboard to the page. */}
			<button type="button" className="button small" data-add-workflow="" data-side-panel-focus={focusTarget ? "state" : undefined} aria-disabled={opening} onClick={() => void openForm(store, repository)}>
				{ADD_WORKFLOW_LABEL}
			</button>
		</>
	);
}

function NewWorkflowForm({ store, repository, draft }: { store: AppStore; repository: string; draft: FormDraft }) {
	const titleId = useId();
	const noteId = useId();
	const { settings, fields, editTracked, outcome, takesKeyboard } = draft;
	useEffect(() => changeForm(repository, { takesKeyboard: false }), [repository]);
	const own = ownWorkflows(settings);
	const saving = outcome.state === "saving";
	const blocked = newWorkflowBlocked(settings, editTracked);
	const held = saving || blocked !== null || workflowNameProblem(fields.name, null, own) !== null;
	const messages = newWorkflowMessages(outcome.state === "invalid" ? outcome.fields : [], fields.name);
	// Typing puts a past failure away, but not what Timber said of the fields.
	const change = (changed: Partial<FormDraft>) => changeForm(repository, { ...changed, ...(typingPutsAway(outcome) ? { outcome: IDLE_OUTCOME } : {}) });
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!held) void saveForm(store, repository);
	};
	const onKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
		if (event.key !== "Escape") return;
		// The form's own key, so a panel on top of a narrow window stays.
		event.preventDefault();
		event.stopPropagation();
		cancelForm(repository);
	};
	return (
		<form className="chop-editor new-workflow" aria-labelledby={titleId} aria-busy={saving} onSubmit={submit} onKeyDown={onKeyDown} noValidate>
			<h3 id={titleId} className="chop-editor-title">New workflow</h3>
			<fieldset className="new-workflow-fields" disabled={saving}>
				<WorkflowFormFields
					scope="repository"
					draft={own}
					inherited={machineWorkflows(null, settings.effective, own)}
					form={{ original: null, fields }}
					onForm={form => change({ fields: form.fields })}
					messages={messages.fields}
					takesKeyboard={takesKeyboard}
				/>
				<FileNote settings={settings} />
				{settings.tracked && <TrackedFileChoice checked={editTracked} disabled={saving} onChange={checked => change({ editTracked: checked })} />}
			</fieldset>
			<SaveOutcomeNotes outcome={outcome} rest={messages.rest} onReadAgain={() => void readAgain(store, repository)} />
			<SaveCommand label="New workflow save command" scope="repository" editTracked={settings.tracked && editTracked} />
			{blocked !== null && <p id={noteId} className="dialog-note">{blocked}</p>}
			<div className="chop-editor-actions">
				<button type="button" className="button quiet" aria-disabled={saving} onClick={() => cancelForm(repository)}>Cancel</button>
				<button type="submit" className="button primary" aria-disabled={held} aria-describedby={blocked === null ? undefined : noteId}>{saving ? "Saving" : "Save"}</button>
			</div>
		</form>
	);
}

/** Whether the form for a new workflow is open in a repository. */
export function useNewWorkflowOpen(repository: string | null): boolean {
	const all = useSyncExternalStore(subscribe, readDrafts, readDrafts);
	return repository !== null && all[repository]?.state === "form";
}

/** Add a workflow, or the form it opened in its place. `focusTarget`: it takes the keyboard when the view is shown by its key. */
export function AddWorkflow({ store, repository, focusTarget = false }: { store: AppStore; repository: string; focusTarget?: boolean }) {
	const draft = useSyncExternalStore(subscribe, readDrafts, readDrafts)[repository];
	useFocusAfterForm(repository, draft?.state === "form");
	return draft?.state === "form"
		? <NewWorkflowForm key={repository} store={store} repository={repository} draft={draft} />
		: <AddWorkflowButton store={store} repository={repository} draft={draft} focusTarget={focusTarget} />;
}

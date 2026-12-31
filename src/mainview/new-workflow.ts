import type { TimberFailure } from "../shared/model";
import type { TimberSettingsReadResult, TimberSettingsSnapshot } from "../shared/timber-config";
import type { AppStore } from "./store/store";
import { type GroupOutcome, IDLE_OUTCOME, outcomeOfSave, typingPutsAway } from "./timber-settings-format";
import { type WorkflowFields, newWorkflowFields } from "./workflow-settings-format";
import { newWorkflowSave, ownWorkflows } from "./workflows-panel-format";

/*
 * The new workflow's form of the side panel's Workflows view (issue 831), as
 * data: opened, changed, saved through Timber, and closed. It knows nothing
 * of the page, so it is tested without a window; drawn by
 * ./components/NewWorkflowForm.tsx.
 */

type SettingsStore = Pick<AppStore, "readTimberSettings" | "saveTimberSettings" | "readWorkflowList">;

/** The form as open: the repository's settings it was read from, and what was typed. */
export interface WorkflowFormDraft {
	state: "form";
	settings: TimberSettingsSnapshot;
	fields: WorkflowFields;
	editTracked: boolean;
	outcome: GroupOutcome;
	/** Whether the name takes the keyboard as the form is drawn: only the first time, not as the view shows again. */
	takesKeyboard: boolean;
}

/** What Add a workflow came to in one repository: its settings are read, they could not be, every workflow is hidden there, or the form. */
export type NewWorkflowDraft = { state: "opening" } | { state: "failed"; failure: TimberFailure } | { state: "hidden" } | WorkflowFormDraft;

/*
 * Kept here by repository, as the chops panel keeps its form, because the
 * view is not drawn while the panel is hidden or shows another view: a form
 * half typed is still there when its repository shows again, and a save
 * that answers meanwhile still closes it.
 */
let drafts: Readonly<Record<string, NewWorkflowDraft>> = {};
/** The repository whose form closed, and the workflow it added, or null when it was canceled: where the keyboard goes next. */
let closed: { repository: string; added: string | null } | null = null;
const listeners = new Set<() => void>();

export function setNewWorkflowDraft(repository: string, draft: NewWorkflowDraft | null): void {
	const { [repository]: _last, ...rest } = drafts;
	drafts = draft === null ? rest : { ...rest, [repository]: draft };
	for (const listener of [...listeners]) listener();
}

function formOf(repository: string): WorkflowFormDraft | null {
	const draft = drafts[repository];
	return draft?.state === "form" ? draft : null;
}

export function changeNewWorkflow(repository: string, change: Partial<WorkflowFormDraft>): void {
	const form = formOf(repository);
	if (form !== null) setNewWorkflowDraft(repository, { ...form, ...change });
}

/** What was typed. It puts a past failure away, but not what Timber said of the fields, and changes nothing while a save runs. */
export function typeInNewWorkflow(repository: string, change: Pick<Partial<WorkflowFormDraft>, "fields" | "editTracked">): void {
	const outcome = formOf(repository)?.outcome;
	if (outcome === undefined || outcome.state === "saving") return;
	changeNewWorkflow(repository, { ...change, ...(typingPutsAway(outcome) ? { outcome: IDLE_OUTCOME } : {}) });
}

export function subscribeNewWorkflows(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export const readNewWorkflowDrafts = () => drafts;

function draftOfRead(read: TimberSettingsReadResult, takesKeyboard: boolean): NewWorkflowDraft {
	if (read.outcome === "failed") return { state: "failed", failure: read.failure };
	if (ownWorkflows(read.settings) === false) return { state: "hidden" };
	return { state: "form", settings: read.settings, fields: newWorkflowFields(), editTracked: false, outcome: IDLE_OUTCOME, takesKeyboard };
}

/** Open the form, from a read of the repository's own settings, which a save is made on top of. Its name takes the keyboard unless the person took it elsewhere meanwhile. */
export async function openNewWorkflow(store: SettingsStore, repository: string, keyboardElsewhere: () => boolean): Promise<void> {
	const { state } = drafts[repository] ?? {};
	if (state === "opening" || state === "form") return;
	setNewWorkflowDraft(repository, { state: "opening" });
	const read = await store.readTimberSettings({ scope: "repository", repository });
	setNewWorkflowDraft(repository, draftOfRead(read, !keyboardElsewhere()));
}

export function cancelNewWorkflow(repository: string): void {
	if (formOf(repository)?.outcome.state === "saving") return;
	closed = { repository, added: null };
	setNewWorkflowDraft(repository, null);
}

/** After a conflict: the settings as they are now under what was typed, which stays. */
export async function readNewWorkflowAgain(store: SettingsStore, repository: string): Promise<void> {
	const read = await store.readTimberSettings({ scope: "repository", repository });
	// A save started meanwhile says itself what came of it.
	if (formOf(repository)?.outcome.state === "saving") return;
	changeNewWorkflow(repository, read.outcome === "read" ? { settings: read.settings, outcome: IDLE_OUTCOME } : { outcome: { state: "failed", failure: read.failure } });
}

export async function saveNewWorkflow(store: SettingsStore, repository: string): Promise<void> {
	const form = formOf(repository);
	if (form === null || form.outcome.state === "saving") return;
	const request = newWorkflowSave(repository, form.settings, form.fields, form.editTracked);
	if (request === null) return;
	changeNewWorkflow(repository, { outcome: { state: "saving" } });
	const answer = await store.saveTimberSettings(request);
	if (answer.outcome !== "saved") {
		changeNewWorkflow(repository, { outcome: outcomeOfSave(answer, "repository") });
		return;
	}
	// Listed before the form closes, so the new row is there to take the keyboard.
	await store.readWorkflowList(repository);
	closed = { repository, added: form.fields.name };
	setNewWorkflowDraft(repository, null);
}

/** The workflow the form that closed in this repository added, null when it was canceled, or undefined when none closed since it was last asked. */
export function takeClosedNewWorkflow(repository: string): string | null | undefined {
	if (closed === null || closed.repository !== repository) return undefined;
	const { added } = closed;
	closed = null;
	return added;
}

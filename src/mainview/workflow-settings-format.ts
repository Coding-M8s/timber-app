import { describeCommandLine } from "../shared/command-line";
import { type TimberConfigScope, type TimberValues, invalidFieldPath, invalidFieldsAt } from "../shared/timber-config";
import { isWorkflowName } from "../shared/workflows";
import { type LauncherDraft, sameValue } from "./timber-settings-format";

/**
 * The Workflows group of Settings as data: the named workflows a scope sets
 * (`[workflows]` in Timber's files), the ones a repository takes from the
 * machine, and how an edit becomes the `workflows` value saved. Pure, so it
 * can be tested without a window.
 *
 * The group's draft is the `workflows` value itself, as it will be saved:
 * absent, `false` (a repository that hides every machine workflow), or a
 * table of workflows by name, each a workflow table or `false` (hidden, or
 * switched off). Saving it replaces only the `workflows` key in the settings
 * as last read, and Timber replaces the scope's workflows whole with it.
 * Every key of a workflow that the form does not draw stays as read, and so
 * do the keys of its editor or agent while that stays set.
 */

/** The `workflows` value of a scope, as read and as drafted. */
export type WorkflowsDraft = false | Record<string, unknown> | undefined;

/** One workflow's fields in the form. A workflow's editor and agent have no "start by itself": `enabled` is unused. */
export interface WorkflowFields {
	name: string;
	description: string;
	setup: string[];
	editor: LauncherDraft;
	agent: LauncherDraft;
}

/**
 * One row of the list. `own` is set here; `inherited` comes from the
 * machine; `hidden` is a repository's `<name> = false` over a machine
 * workflow; `off` is a `<name> = false` with nothing under it to hide. An
 * own row Timber read in a shape this app does not know is not editable and
 * goes back as it was.
 */
export type WorkflowRow =
	| { kind: "own"; name: string; editable: boolean; description: string | null; details: string[] }
	| { kind: "inherited"; name: string; description: string | null; details: string[] }
	| { kind: "hidden" | "off"; name: string };

type Table = Record<string, unknown>;
const isTable = (value: unknown): value is Table => typeof value === "object" && value !== null && !Array.isArray(value);
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

function isLauncherTable(value: unknown): boolean {
	return value === undefined || value === false || (isTable(value) && typeof value.command === "string" && (value.args === undefined || isTextList(value.args)));
}

/** Whether the form can draw a workflow table as Timber gave it. */
export function isEditableWorkflow(value: unknown): value is Table {
	return isTable(value)
		&& (value.description === undefined || typeof value.description === "string")
		&& (value.post_create === undefined || isTextList(value.post_create))
		&& isLauncherTable(value.editor) && isLauncherTable(value.agent);
}

/** A workflow's editor or agent in words, such as "Agent: claude --permission-mode plan" or "Editor: off". */
function launcherDetail(label: string, value: unknown): string | null {
	if (value === undefined) return null;
	if (value === false) return `${label}: off`;
	if (!isTable(value) || typeof value.command !== "string") return null;
	return `${label}: ${describeCommandLine([value.command, ...(isTextList(value.args) ? value.args : [])])}`;
}

/** What a workflow does, in a few short parts, for its row. */
export function describeWorkflow(value: unknown): string[] {
	if (!isTable(value)) return [];
	const steps = isTextList(value.post_create) ? value.post_create.length : 0;
	return [
		steps === 0 ? "No setup commands" : `${steps} setup command${steps === 1 ? "" : "s"}`,
		launcherDetail("Editor", value.editor),
		launcherDetail("Agent", value.agent),
	].filter((part): part is string => part !== null);
}

const descriptionOf = (value: unknown): string | null => isTable(value) && typeof value.description === "string" && value.description.trim() !== "" ? value.description.trim() : null;

/**
 * The workflows a repository takes from the machine: the machine's own
 * table, which the machine read holds. Without that read, those that apply
 * (`effective`) and are not set here.
 */
export function machineWorkflows(machine: TimberValues | null, effective: TimberValues, own: WorkflowsDraft): Table {
	if (machine !== null) {
		const table = isTable(machine.workflows) ? machine.workflows : {};
		return Object.fromEntries(Object.entries(table).filter(([, value]) => value !== false));
	}
	const applied = isTable(effective.workflows) ? effective.workflows : {};
	const ownNames = isTable(own) ? Object.keys(own) : [];
	return Object.fromEntries(Object.entries(applied).filter(([name]) => !ownNames.includes(name)));
}

/**
 * The rows of the list: the scope's own workflows in Timber's order, then,
 * in a repository, the machine's it does not set. A repository whose
 * `workflows` is `false` has no rows; `allHidden` says so.
 */
export function workflowRows(scope: TimberConfigScope, draft: WorkflowsDraft, inherited: Table): { rows: WorkflowRow[]; allHidden: boolean } {
	if (scope === "repository" && draft === false) return { rows: [], allHidden: true };
	const own = isTable(draft) ? draft : {};
	const rows: WorkflowRow[] = Object.entries(own).map(([name, value]): WorkflowRow => {
		// In a repository `<name> = false` is there to hide the machine's, which the machine read may not show.
		if (value === false) return { kind: scope === "repository" ? "hidden" : "off", name };
		return { kind: "own", name, editable: isEditableWorkflow(value), description: descriptionOf(value), details: describeWorkflow(value) };
	});
	if (scope === "repository") {
		for (const [name, value] of Object.entries(inherited)) {
			if (!Object.hasOwn(own, name)) rows.push({ kind: "inherited", name, description: descriptionOf(value), details: describeWorkflow(value) });
		}
	}
	return { rows, allHidden: false };
}

const inheritLauncher = (): LauncherDraft => ({ mode: "inherit", command: "", args: [], enabled: false, orca: false, waitForSetup: null });

function launcherFields(value: unknown): LauncherDraft {
	if (value === false) return { ...inheritLauncher(), mode: "off" };
	if (!isTable(value) || typeof value.command !== "string") return inheritLauncher();
	return {
		mode: "set",
		command: value.command,
		args: isTextList(value.args) ? [...value.args] : [],
		enabled: false,
		orca: value.integration === "orca",
		waitForSetup: typeof value.wait_for_setup === "boolean" ? value.wait_for_setup : null,
	};
}

/** The form for a new workflow: no name yet, and the editor and agent of the ordinary settings. */
export function newWorkflowFields(): WorkflowFields {
	return { name: "", description: "", setup: [], editor: inheritLauncher(), agent: inheritLauncher() };
}

/** The form for a workflow as read. */
export function workflowFieldsOf(name: string, value: unknown): WorkflowFields {
	const table = isTable(value) ? value : {};
	return {
		name,
		description: typeof table.description === "string" ? table.description : "",
		setup: isTextList(table.post_create) ? [...table.post_create] : [],
		editor: launcherFields(table.editor),
		agent: launcherFields(table.agent),
	};
}

/**
 * A workflow's editor or agent as saved: left out to use the ordinary
 * setting, `false` when off, and when set, the table as read with the
 * command, the arguments, and the one choice drawn in place. `enabled` is
 * never written: Timber refuses it in a workflow.
 */
function launcherValue(draft: LauncherDraft, kind: "editor" | "agent", read: unknown): unknown {
	if (draft.mode === "inherit") return undefined;
	if (draft.mode === "off") return false;
	const table: Table = isTable(read) ? { ...read } : {};
	delete table.enabled;
	table.command = draft.command;
	table.args = [...draft.args];
	if (kind === "editor") {
		// Another integration Timber knows, such as "vscode", stays while Orca is not ticked.
		if (draft.orca) table.integration = "orca";
		else if (table.integration === "orca") delete table.integration;
	} else if (draft.waitForSetup === null) delete table.wait_for_setup;
	else table.wait_for_setup = draft.waitForSetup;
	return table;
}

/**
 * A workflow table from the form, on top of the table as read so keys the
 * form does not draw stay. `post_create` is always written, as Timber reads
 * a workflow without it as an empty list; a blank description is left out.
 */
export function workflowTableOf(fields: WorkflowFields, read: unknown): Table {
	const table: Table = isTable(read) ? { ...read } : {};
	if (fields.description.trim() === "") delete table.description;
	else table.description = fields.description;
	table.post_create = [...fields.setup];
	for (const kind of ["editor", "agent"] as const) {
		const value = launcherValue(fields[kind], kind, table[kind]);
		if (value === undefined) delete table[kind];
		else table[kind] = value;
	}
	return table;
}

/** The scope's own table to change, from a draft that may be absent or `false`. */
const ownTable = (draft: WorkflowsDraft): Table => isTable(draft) ? draft : {};

/**
 * The draft with the form's workflow in place: a new one at the end, an
 * edited one where it was, under its new name when it was renamed.
 */
export function withWorkflow(draft: WorkflowsDraft, original: string | null, fields: WorkflowFields): Table {
	const own = ownTable(draft);
	if (original === null || !Object.hasOwn(own, original)) return { ...own, [fields.name]: workflowTableOf(fields, undefined) };
	return Object.fromEntries(Object.entries(own).map(([name, value]) => name === original ? [fields.name, workflowTableOf(fields, value)] : [name, value]));
}

/** The draft without a workflow of its own: removed, or, for a hidden one, shown again. */
export function withoutWorkflow(draft: WorkflowsDraft, name: string): Table {
	const { [name]: _gone, ...rest } = ownTable(draft);
	return rest;
}

/** The draft with a machine workflow hidden in this repository (`<name> = false`). */
export function withHidden(draft: WorkflowsDraft, name: string): Table {
	return { ...ownTable(draft), [name]: false };
}

/**
 * The draft as it is kept: an empty table where the file had no
 * `workflows` goes back to absent, so adding and then removing a workflow
 * leaves nothing to save.
 */
export function settledWorkflows(draft: WorkflowsDraft, read: WorkflowsDraft): WorkflowsDraft {
	return read === undefined && isTable(draft) && Object.keys(draft).length === 0 ? undefined : draft;
}

/**
 * The draft carried over onto a newer read, such as after a conflict and
 * Read again: the workflows as read now, with the person's own changes
 * against the read they started from put back by name. A workflow changed
 * outside the app and not here stays as it is now, so a save never undoes
 * it. A draft that is not a table (`false`, or nothing) is kept as it is.
 */
export function rebasedWorkflows(base: WorkflowsDraft, draft: WorkflowsDraft, now: WorkflowsDraft): WorkflowsDraft {
	if (!isTable(draft) || sameValue(base, now)) return draft;
	const before = ownTable(base);
	const next: Table = { ...ownTable(now) };
	for (const name of Object.keys(before)) if (!Object.hasOwn(draft, name)) delete next[name];
	for (const [name, value] of Object.entries(draft)) if (!Object.hasOwn(before, name) || !sameValue(before[name], value)) next[name] = value;
	return next;
}

/** The scope's settings with the drafted workflows in place of `workflows`, every other key as read. */
export function valuesWithWorkflows(draft: WorkflowsDraft, values: TimberValues): TimberValues {
	const next = structuredClone(values);
	if (draft === undefined) delete next.workflows;
	else next.workflows = structuredClone(draft);
	return next;
}

/**
 * Why the name typed cannot be saved, or null. Checked as it is typed, with
 * Timber's own rule (`isWorkflowName`), so a name Timber would refuse never
 * leaves the form. `original` is the name of the workflow being edited, null
 * for a new one.
 */
export function workflowNameProblem(name: string, original: string | null, draft: WorkflowsDraft): string | null {
	if (name === "") return "A workflow needs a name.";
	if (!isWorkflowName(name)) return "Start with a lowercase letter, then use only lowercase letters, digits, - and _.";
	if (name !== original && Object.hasOwn(ownTable(draft), name)) return `There is already a workflow named ${name} here.`;
	return null;
}

/** A word about a name that is fine to save: a repository's own workflow of a machine workflow's name takes its place. */
export function workflowNameNote(name: string, original: string | null, scope: TimberConfigScope, inherited: Table): string | null {
	return scope === "repository" && name !== original && Object.hasOwn(inherited, name) ? `Takes the place of the machine's ${name} workflow in this repository.` : null;
}

/** What a Timber that cannot save workflows answers, and the words for it. */
export const WORKFLOWS_REFUSED_MESSAGE = "workflows cannot be changed here";
export const WORKFLOWS_NEED_NEWER_TIMBER = "This Timber cannot save named workflows. It takes a Timber newer than 0.2.0. Nothing was saved.";

/** The path Timber names a workflow's fields under. */
export const workflowPath = (name: string): string => `workflows.${name}`;

/**
 * Timber's messages for the Workflows group: those about each workflow, by
 * name, to mark its row and its fields, and the rest for the whole group in
 * plain words. "workflows.<name> is invalid" names no workflow, so it is in
 * the rest.
 */
export function workflowMessages(messages: readonly string[], names: readonly string[]): { of: (name: string) => string[]; rest: string[] } {
	const of = (name: string) => invalidFieldsAt(messages, workflowPath(name));
	const rest = messages
		.filter(message => !names.some(name => of(name).includes(message)))
		.map(message => message === WORKFLOWS_REFUSED_MESSAGE ? WORKFLOWS_NEED_NEWER_TIMBER : message);
	return { of, rest };
}

/** The fields of a workflow the form draws, after `workflows.<name>.`. */
const DRAWN_WORKFLOW_FIELDS = ["description", "post_create", "editor.command", "editor.args", "editor.integration", "agent.command", "agent.args", "agent.wait_for_setup"];

/** A workflow's messages that no field of its form shows, such as one about its whole editor, to show at the top of the form. */
export function undrawnWorkflowMessages(messages: readonly string[], name: string): string[] {
	const prefix = workflowPath(name);
	return messages.filter(message => invalidFieldPath(message) !== prefix && !DRAWN_WORKFLOW_FIELDS.some(field => invalidFieldsAt([message], `${prefix}.${field}`).length > 0));
}

/**
 * The form Settings opens at once a scope is read, when it was opened at a
 * workflow, as from the Workflows view (issue 831): a new workflow's, or
 * the one of a workflow of the scope's own that the form can edit. Null
 * for any other, such as one the scope takes from the machine, and in a
 * scope whose `workflows = false` hides them all.
 */
export function askedWorkflowForm(draft: WorkflowsDraft, target: { kind: "new" } | { kind: "edit"; name: string }): { original: string | null; fields: WorkflowFields } | null {
	// `workflows = false` hides them all, and the group says so: its New workflow is off until they show again.
	if (draft === false) return null;
	if (target.kind === "new") return { original: null, fields: newWorkflowFields() };
	if (!isTable(draft) || !Object.hasOwn(draft, target.name) || !isEditableWorkflow(draft[target.name])) return null;
	return { original: target.name, fields: workflowFieldsOf(target.name, draft[target.name]) };
}

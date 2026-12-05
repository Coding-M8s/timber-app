import type { TimberConfigScope, TimberSettingsReadResult, TimberSettingsSnapshot, TimberValues } from "../../../shared/timber-config";
import { type GroupOutcome, type SettingsGroup, type TimberGroup, type TrackingDraft, DRAWN_PATHS, credentialsToSave, groupMessages } from "../../timber-settings-format";
import { type WorkflowsDraft, machineWorkflows, rebasedWorkflows, settledWorkflows } from "../../workflow-settings-format";

/** How a text field draws: whether it is marked invalid, what describes it, and its input's class, type, and autocomplete. */
export function textFieldLook(
	{ hint, problem, messages, mono, kind }: { hint: string | undefined; problem: string | null; messages: readonly string[]; mono: boolean; kind: "text" | "email" | "secret" },
	hintId: string,
	errorId: string,
) {
	const invalid = problem !== null || messages.length > 0;
	return {
		invalid,
		described: [hint ? hintId : null, invalid ? errorId : null].filter(Boolean).join(" ") || undefined,
		className: mono ? "field-input mono" : "field-input",
		type: kind === "secret" ? "password" : kind,
		autoComplete: kind === "secret" ? "new-password" : "off",
	};
}

/** Timber's messages no field of the group shows, after a save it refused. A group that works them out itself gives them as `given`. */
export function groupRest(group: SettingsGroup, outcome: GroupOutcome, given: readonly string[] | undefined): readonly string[] {
	if (outcome.state !== "invalid") return [];
	if (given !== undefined) return given;
	if (group === "workflows" || group === "bitbucket") return outcome.fields;
	return groupMessages(outcome.fields, DRAWN_PATHS[group]).rest;
}

/** What holds a changed group's Save back besides its own fields: the tracked file's say-so, or another group's save. */
export interface SaveWaits {
	/** The repository file is tracked, and the person has not agreed to change it. */
	needsTracked: boolean;
	anySaving: boolean;
	/** This group is the one saving. */
	saving: boolean;
}

function waitingNote({ needsTracked, anySaving, saving }: SaveWaits): string | null {
	if (needsTracked) return "Tick \"Change the tracked file\" above to save.";
	return anySaving && !saving ? "Another group is saving." : null;
}

/** Why the Workflows group's Save is held back, or null. The workflow form must be closed first. */
export function workflowsBlocked(formOpen: boolean, changed: boolean, waits: SaveWaits): string | null {
	if (formOpen) return "Add or cancel the workflow above to save.";
	return changed ? waitingNote(waits) : null;
}

/** Why a group's Save is held back, or null. Nothing holds back a group with no changes. */
export function groupBlocked(changed: boolean, jiraTokenWrong: boolean, waits: SaveWaits): string | null {
	if (!changed) return null;
	if (jiraTokenWrong) return "Correct the Jira API token above to save.";
	return waitingNote(waits);
}

/** The logins a save of the group sends: only the tracking group has any, or a refusal that keeps the save from starting. */
export function loginsToSave(group: TimberGroup, draft: unknown, machine: TimberValues | null): ReturnType<typeof credentialsToSave> {
	return group === "tracking" ? credentialsToSave(draft as TrackingDraft, machine) : {};
}

/** The named workflows of a scope: as read, as edited on top of that read, and what a repository takes from the machine. */
export function scopeWorkflows(
	scope: TimberConfigScope,
	settings: TimberSettingsSnapshot,
	machineRead: TimberSettingsReadResult | null,
	edited: { value: WorkflowsDraft; base: WorkflowsDraft } | null,
) {
	const machine = scope === "repository" && machineRead?.outcome === "read" ? machineRead.settings.values : null;
	const readWorkflows = settings.values.workflows as WorkflowsDraft;
	const workflowsDraft = edited === null ? readWorkflows : settledWorkflows(rebasedWorkflows(edited.base, edited.value, readWorkflows), readWorkflows);
	const inheritedWorkflows = scope === "repository" ? machineWorkflows(machine, settings.effective, workflowsDraft) : {};
	return { machine, readWorkflows, workflowsDraft, inheritedWorkflows };
}
